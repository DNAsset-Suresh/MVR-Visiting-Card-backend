import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { logger } from './config/logger.js';
import { seedInitialAdmin } from './services/authService.js';
import { processingQueue } from './services/queueService.js';

let server;

async function bootstrap() {
  await connectDatabase();
  const seeded = await seedInitialAdmin();
  if (seeded) {
    logger.info('Seeded initial administrator account', { email: seeded.email });
  }

  await processingQueue.start();

  const app = createApp();
  server = app.listen(env.port, () => {
    logger.info(`Smart Visiting Card Manager API listening on port ${env.port}`, {
      env: env.nodeEnv,
      storageProvider: env.storageProvider,
    });
  });
}

async function shutdown(signal) {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  try {
    await processingQueue.stop();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
    process.exit(0);
  } catch (err) {
    logger.error('Error during shutdown', { error: err.message });
    process.exit(1);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

bootstrap().catch((err) => {
  logger.error('Failed to start server', { error: err.message });
  process.exit(1);
});
