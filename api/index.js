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
  try {
    await ensureInitialized();
    return app(req, res);
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err?.message || 'Server initialization failed',
    });
  }
}
