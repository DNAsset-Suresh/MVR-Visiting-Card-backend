import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { apiRateLimiter } from './middleware/rateLimiter.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { ApiError } from './utils/ApiError.js';
import apiRoutes from './routes/index.js';

const VERCEL_FRONTEND_ORIGIN_RE =
  /^https:\/\/mvr-visiting-card-frontend(?:-[a-z0-9-]+)?\.vercel\.app$/i;

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const normalizedOrigin = origin.trim().replace(/\/+$/, '');
        const allowed = env.frontendUrl
          .split(',')
          .map((item) => item.trim().replace(/\/+$/, ''))
          .filter(Boolean);
        if (
          allowed.includes(normalizedOrigin) ||
          (env.isVercel && VERCEL_FRONTEND_ORIGIN_RE.test(normalizedOrigin)) ||
          !env.isProd
        ) {
          return callback(null, true);
        }
        return callback(new ApiError(403, `CORS origin not allowed: ${normalizedOrigin}`, null, 'CORS_FORBIDDEN'));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  if (!env.isTest) {
    app.use(
      morgan('combined', {
        stream: {
          write: (message) => logger.info(message.trim()),
        },
      })
    );
  }

  app.get('/', (_req, res) => {
    res.json({
      success: true,
      service: 'Smart Visiting Card Manager API',
      health: '/api/health',
    });
  });

  app.use('/api', apiRateLimiter, apiRoutes);

  // Serve React production build when present in production mode
  const clientDistPath = path.resolve(env.rootDir, 'Frontend/dist');
  if (env.isProd && fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      return res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
