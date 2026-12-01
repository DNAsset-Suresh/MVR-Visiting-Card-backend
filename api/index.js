import { createApp } from '../src/app.js';
import { connectDatabase } from '../src/config/database.js';
import { seedInitialAdmin } from '../src/services/authService.js';

const app = createApp();
let initialized = false;

async function ensureInitialized() {
  await connectDatabase();
  if (!initialized) {
    await seedInitialAdmin();
    initialized = true;
  }
}

export default async function handler(req, res) {
  const urlPath = (req.url || '').split('?')[0];
  if (urlPath === '/' || urlPath === '/api/health') {
    try {
      await ensureInitialized();
    } catch (err) {
      if (urlPath === '/') {
        return res.status(200).json({
          success: true,
          service: 'Smart Visiting Card Manager API',
          database: 'disconnected',
          message: err?.message || 'Database not connected',
          health: '/api/health',
        });
      }
      return res.status(503).json({
        success: false,
        status: 'degraded',
        database: 'disconnected',
        message: err?.message || 'Database connection failed',
      });
    }
    return app(req, res);
  }

  try {
    await ensureInitialized();
    return app(req, res);
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Server initialization failed',
    });
  }
}
