import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../../..');
const serverDir = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(rootDir, '.env') });
dotenv.config({ path: path.join(serverDir, '.env'), override: true });

const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
const cookieSecure =
  process.env.COOKIE_SECURE === 'true' || (isVercel && process.env.COOKIE_SECURE !== 'false');

const rawSameSite = (process.env.COOKIE_SAME_SITE || '').trim().toLowerCase();
const normalizedSameSite = ['lax', 'strict', 'none'].includes(rawSameSite)
  ? rawSameSite
  : cookieSecure
  ? 'none'
  : 'lax';

export const env = {
  rootDir,
  serverDir,
  isVercel,
  port: Number(process.env.PORT || 5050),
  nodeEnv: process.env.VITEST ? 'test' : process.env.NODE_ENV || 'development',
  isProd: !process.env.VITEST && process.env.NODE_ENV === 'production',
  isTest: Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test',
  mongodbUri:
    process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/smart-visiting-card-manager',
  backendUrl:
    process.env.BACKEND_URL || `http://localhost:${Number(process.env.PORT || 5050)}`,
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5175',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-flash-lite-latest',
  geminiFallbackModels: (process.env.GEMINI_FALLBACK_MODELS || 'gemini-3.5-flash-lite,gemini-3.7-flash,gemini-3-flash-preview')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean),
  jwtSecret:
    (process.env.JWT_SECRET || '').trim() ||
    (process.env.NODE_ENV === 'production' ? '' : 'dev-only-jwt-secret-change-in-prod'),
  jwtExpiresIn: (process.env.JWT_EXPIRES_IN || '').trim() || '7d',
  cookieSecure,
  cookieSameSite: normalizedSameSite,
  adminName: process.env.ADMIN_NAME || 'Administrator',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@visitingcards.local',
  adminPassword: process.env.ADMIN_PASSWORD || 'ChangeMe123!',
  storageProvider: (process.env.STORAGE_PROVIDER || 'local').toLowerCase(),
  storageBucket: process.env.STORAGE_BUCKET || '',
  localStoragePath: isVercel
    ? process.env.LOCAL_STORAGE_PATH || '/tmp/vcm-uploads'
    : path.resolve(serverDir, process.env.LOCAL_STORAGE_PATH || './uploads'),
  maxFileSizeMb: Number(process.env.MAX_FILE_SIZE_MB || 10),
  imageRetentionDays: Number(process.env.IMAGE_RETENTION_DAYS || 365),
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },
  aws: {
    region: process.env.AWS_REGION || '',
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
  redisUrl: process.env.REDIS_URL || '',
  queueConcurrency: Math.max(1, Number(process.env.QUEUE_CONCURRENCY || 2)),
  geminiRpmLimit: Math.max(1, Number(process.env.GEMINI_RPM_LIMIT || 15)),
  smtp: {
    service: (process.env.SMTP_SERVICE || '').trim(),
    host: (process.env.SMTP_HOST || '').trim(),
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: (process.env.SMTP_USER || '').trim(),
    pass: process.env.SMTP_PASS || '',
    from: (process.env.SMTP_FROM || process.env.SMTP_USER || '').trim(),
  },
};
