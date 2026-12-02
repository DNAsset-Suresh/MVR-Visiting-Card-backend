import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/ApiError.js';
import { signAuthToken } from '../middleware/auth.js';
import { recordActivity } from './activityService.js';
import * as emailService from './emailService.js';

const SALT_ROUNDS = 12;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

function hashResetToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export async function seedInitialAdmin() {
  const count = await User.countDocuments();
  if (count > 0) {
    return null;
  }

  const passwordHash = await bcrypt.hash(env.adminPassword, SALT_ROUNDS);
  const admin = await User.create({
    name: env.adminName,
    email: env.adminEmail.toLowerCase(),
    passwordHash,
    role: 'admin',
    isActive: true,
  });

  return admin;
}

export async function syncAdminFromEnv() {
  const normalizedEmail = env.adminEmail.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(env.adminPassword, SALT_ROUNDS);

  let admin = await User.findOne({ email: normalizedEmail });
  if (!admin) {
    admin = await User.findOne({ role: 'admin' }).sort({ createdAt: 1 });
  }

  if (admin) {
    admin.name = env.adminName;
    admin.email = normalizedEmail;
    admin.passwordHash = passwordHash;
    admin.role = 'admin';
    admin.isActive = true;
    await admin.save();
    return { admin, action: 'updated' };
  }

  admin = await User.create({
    name: env.adminName,
    email: normalizedEmail,
    passwordHash,
    role: 'admin',
    isActive: true,
  });
  return { admin, action: 'created' };
}

export async function loginUser({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!user || !user.isActive) {
    throw new ApiError(401, 'Invalid email or password');
  }

  if (user.role !== 'admin') {
    throw new ApiError(403, 'Access restricted to administrator account only');
  }

  if (!user.passwordHash) {
    throw new ApiError(401, 'Invalid email or password');
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    throw new ApiError(401, 'Invalid email or password');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const token = signAuthToken(user);

  await recordActivity({
    userId: user._id,
    action: 'AUTH_LOGIN',
    entityType: 'User',
    entityId: user._id,
    description: `User ${user.email} signed in`,
    status: 'success',
  });

  return {
    token,
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      lastLoginAt: user.lastLoginAt,
    },
  };
}

export async function changeUserPassword({ userId, currentPassword, newPassword }) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  const matches = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!matches) {
    throw new ApiError(400, 'Current password is incorrect');
  }

  user.passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
  await user.save();
  return { updated: true };
}

/**
 * Generates a single-use 15-minute password reset token for the admin account.
 * Uses SMTP when configured, or provides a local-dev preview link outside production.
 */
export async function requestPasswordReset({ email, frontendBaseUrl }) {
  const emailConfigured = emailService.isEmailConfigured();
  if (!emailConfigured && (env.isProd || env.isVercel)) {
    throw new ApiError(
      503,
      'Email delivery is not configured on this server. Add SMTP_HOST (or SMTP_SERVICE), SMTP_PORT, SMTP_USER, and SMTP_PASS to your backend environment variables and redeploy.',
      null,
      'EMAIL_NOT_CONFIGURED'
    );
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });

  const genericResponse = {
    sent: true,
    deliveryMode: 'email',
    message:
      'If an administrator account matches that email, a password reset link has been sent.',
  };

  if (!user || !user.isActive || user.role !== 'admin') {
    return genericResponse;
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  user.resetPasswordTokenHash = hashResetToken(rawToken);
  user.resetPasswordExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
  await user.save();

  const base = (frontendBaseUrl || env.frontendUrl || 'http://localhost:5175').replace(/\/+$/, '');
  const resetPath = `/reset-password?token=${rawToken}`;
  const resetUrl = `${base}${resetPath}`;

  if (emailConfigured) {
    try {
      await emailService.sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        resetUrl,
      });
    } catch (err) {
      logger.error('Failed to deliver password reset email', {
        error: err.message,
      });
      throw new ApiError(
        502,
        'Unable to send password reset email. Please verify your SMTP credentials in your backend environment variables.',
        null,
        'EMAIL_DELIVERY_FAILED'
      );
    }
  }

  await recordActivity({
    userId: user._id,
    action: 'AUTH_PASSWORD_RESET_REQUESTED',
    entityType: 'User',
    entityId: user._id,
    description: `Password reset requested for ${user.email}`,
    status: 'info',
  });

  if (!emailConfigured && !env.isProd && !env.isVercel) {
    return {
      sent: true,
      deliveryMode: 'local-preview',
      resetToken: rawToken,
      resetPath,
      resetUrl,
      expiresInMinutes: 15,
      message:
        'SMTP email is not configured locally. Use the generated reset link below (valid for 15 minutes).',
    };
  }

  return genericResponse;
}

/**
 * Validates a password reset token and updates the administrator password.
 */
export async function resetUserPassword({ token, newPassword }) {
  const tokenHash = hashResetToken(token.trim());
  const user = await User.findOne({
    resetPasswordTokenHash: tokenHash,
    resetPasswordExpiresAt: { $gt: new Date() },
    isActive: true,
    role: 'admin',
  }).select('+passwordHash +resetPasswordTokenHash +resetPasswordExpiresAt');

  if (!user) {
    throw new ApiError(400, 'Password reset link is invalid or has expired.');
  }

  user.passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
  user.resetPasswordTokenHash = null;
  user.resetPasswordExpiresAt = null;
  await user.save();

  await recordActivity({
    userId: user._id,
    action: 'AUTH_PASSWORD_RESET_COMPLETED',
    entityType: 'User',
    entityId: user._id,
    description: `Password reset completed for ${user.email}`,
    status: 'success',
  });

  return { reset: true };
}
