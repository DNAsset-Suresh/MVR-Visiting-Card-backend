import { z } from 'zod';
import { env } from '../config/env.js';
import { AUTH_COOKIE_NAME } from '../middleware/auth.js';
import {
  changeUserPassword,
  loginUser,
  requestPasswordReset,
  resetUserPassword,
} from '../services/authService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const loginSchema = z.object({
  email: z.string().email('Valid email address is required'),
  password: z.string().min(1, 'Password is required'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email('Valid email address is required'),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10, 'Valid reset token is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

export const login = asyncHandler(async (req, res) => {
  const { token, user } = await loginUser(req.body);

  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });

  return sendSuccess(res, {
    message: 'Login successful',
    data: { user },
  });
});

export const logout = asyncHandler(async (_req, res) => {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/',
  });

  return sendSuccess(res, {
    message: 'Logged out successfully',
  });
});

export const getMe = asyncHandler(async (req, res) => {
  return sendSuccess(res, {
    data: {
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        role: req.user.role,
        lastLoginAt: req.user.lastLoginAt,
      },
    },
  });
});

export const updatePassword = asyncHandler(async (req, res) => {
  const result = await changeUserPassword({
    userId: req.user._id,
    ...req.body,
  });

  return sendSuccess(res, {
    message: 'Password updated successfully',
    data: result,
  });
});

function resolveAllowedFrontendOrigin(req) {
  const origin = (req.get('origin') || '').trim().replace(/\/+$/, '');
  const configured = (env.frontendUrl || '').trim().replace(/\/+$/, '');
  if (origin && (origin === configured || /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin))) {
    return origin;
  }
  return configured || 'http://localhost:5175';
}

export const forgotPassword = asyncHandler(async (req, res) => {
  const result = await requestPasswordReset({
    email: req.body.email,
    frontendBaseUrl: resolveAllowedFrontendOrigin(req),
  });

  return sendSuccess(res, {
    message: result.message,
    data: result,
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const result = await resetUserPassword(req.body);

  return sendSuccess(res, {
    message: 'Password reset successful. You can now sign in with your new password.',
    data: result,
  });
});
