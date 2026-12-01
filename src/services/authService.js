import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { signAuthToken } from '../middleware/auth.js';
import { recordActivity } from './activityService.js';

const SALT_ROUNDS = 12;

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
