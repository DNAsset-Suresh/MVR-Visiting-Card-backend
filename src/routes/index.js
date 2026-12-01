import express from 'express';
import mongoose from 'mongoose';
import authRoutes from './authRoutes.js';
import dashboardRoutes from './dashboardRoutes.js';
import cardRoutes from './cardRoutes.js';
import contactRoutes from './contactRoutes.js';
import exportRoutes from './exportRoutes.js';
import activityRoutes from './activityRoutes.js';
import settingsRoutes from './settingsRoutes.js';
import { env } from '../config/env.js';
import { getPublicStats } from '../services/dashboardService.js';

const router = express.Router();

router.get('/public/stats', async (_req, res, next) => {
  try {
    const stats = await getPublicStats();
    res.json({ success: true, data: stats });
  } catch (err) {
    next(err);
  }
});

router.get('/health', (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    success: dbReady,
    status: dbReady ? 'healthy' : 'degraded',
    database: dbReady ? 'connected' : 'disconnected',
    config: {
      jwtConfigured: Boolean(env.jwtSecret),
      geminiConfigured: Boolean(env.geminiApiKey),
    },
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

router.use('/auth', authRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/cards', cardRoutes);
router.use('/contacts', contactRoutes);
router.use('/export', exportRoutes);
router.use('/activity', activityRoutes);
router.use('/settings', settingsRoutes);

export default router;
