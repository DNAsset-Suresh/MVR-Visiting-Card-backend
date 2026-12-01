import { z } from 'zod';
import { env } from '../config/env.js';
import { getGeminiConfig, setGeminiRuntimeModel } from '../config/gemini.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const updateSettingsSchema = z.object({
  geminiModel: z.string().trim().min(3).max(100),
});

export const getSettings = asyncHandler(async (_req, res) => {
  const gemini = getGeminiConfig();
  return sendSuccess(res, {
    data: {
      gemini,
      storage: {
        provider: env.storageProvider,
        maxFileSizeMb: env.maxFileSizeMb,
        imageRetentionDays: env.imageRetentionDays,
      },
      queue: {
        backend: env.redisUrl ? 'bullmq-redis' : 'mongodb-worker',
        concurrency: env.queueConcurrency,
        geminiRpmLimit: env.geminiRpmLimit,
      },
    },
  });
});

export const updateSettings = asyncHandler(async (req, res) => {
  setGeminiRuntimeModel(req.body.geminiModel);
  const gemini = getGeminiConfig();
  return sendSuccess(res, {
    message: 'Settings updated for current server session',
    data: { gemini },
  });
});
