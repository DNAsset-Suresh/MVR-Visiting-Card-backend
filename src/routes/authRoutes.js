import express from 'express';
import {
  getMe,
  login,
  loginSchema,
  logout,
  updatePassword,
  changePasswordSchema,
  forgotPassword,
  forgotPasswordSchema,
  resetPassword,
  resetPasswordSchema,
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimiter.js';
import { validateBody } from '../middleware/validate.js';

const router = express.Router();

router.post('/login', authRateLimiter, validateBody(loginSchema), login);
router.post('/forgot-password', authRateLimiter, validateBody(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', authRateLimiter, validateBody(resetPasswordSchema), resetPassword);
router.post('/logout', logout);
router.get('/me', requireAuth, getMe);
router.put('/password', requireAuth, validateBody(changePasswordSchema), updatePassword);

export default router;
