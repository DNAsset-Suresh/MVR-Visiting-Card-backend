import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const AUTH_COOKIE_NAME = 'vcm_token';

export function signAuthToken(user) {
  if (!env.jwtSecret) {
    throw new ApiError(
      500,
      'Server configuration error: JWT_SECRET must be set in environment variables.',
      null,
      'JWT_SECRET_MISSING'
    );
  }
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

export function extractTokenFromRequest(req) {
  if (req.cookies && req.cookies[AUTH_COOKIE_NAME]) {
    return req.cookies[AUTH_COOKIE_NAME];
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const token = extractTokenFromRequest(req);
  if (!token) {
    throw new ApiError(401, 'Authentication required');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new ApiError(401, 'Invalid or expired authentication session');
  }

  const user = await User.findById(decoded.sub).select('-passwordHash');
  if (!user || !user.isActive) {
    throw new ApiError(401, 'Account not found or inactive');
  }
  if (user.role !== 'admin') {
    throw new ApiError(403, 'Administrator access required');
  }

  req.user = user;
  next();
});

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new ApiError(403, 'Insufficient permissions for this action'));
    }
    return next();
  };
}
