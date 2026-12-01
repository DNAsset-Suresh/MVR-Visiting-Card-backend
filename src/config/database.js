import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

let cachedPromise = null;

export async function connectDatabase(uri = env.mongodbUri) {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (env.isVercel && (!process.env.MONGODB_URI || /127\.0\.0\.1|localhost/i.test(uri))) {
    throw new Error(
      'MONGODB_URI is not configured for Vercel. Set a cloud MongoDB Atlas URI in Vercel Project Settings -> Environment Variables and redeploy.'
    );
  }

  if (!cachedPromise) {
    mongoose.set('strictQuery', true);
    cachedPromise = mongoose
      .connect(uri, {
        serverSelectionTimeoutMS: 10000,
      })
      .then((m) => {
        logger.info('MongoDB connected', {
          host: m.connection.host,
          name: m.connection.name,
        });
        return m.connection;
      })
      .catch((err) => {
        cachedPromise = null;
        throw err;
      });
  }

  return cachedPromise;
}

export async function disconnectDatabase() {
  cachedPromise = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('MongoDB disconnected');
  }
}
