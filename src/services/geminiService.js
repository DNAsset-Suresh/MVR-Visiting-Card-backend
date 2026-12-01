import {
  createGeminiClient,
  getGeminiConfig,
  VISITING_CARD_RESPONSE_SCHEMA,
  VISITING_CARD_SYSTEM_INSTRUCTION,
} from '../config/gemini.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/ApiError.js';
import { extractionResultSchema, isExtractionEmpty } from '../utils/extractionSchema.js';

const GEMINI_TIMEOUT_MS = 45000;

export function classifyGeminiError(err) {
  const msg = String(err?.message || err || 'Unknown Gemini error');
  const status = err?.status || err?.statusCode || err?.code;

  if (err instanceof ApiError) {
    return err;
  }

  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|invalid api key|PERMISSION_DENIED/i.test(msg)
  ) {
    return new ApiError(
      502,
      'Invalid or unauthorized Gemini API key. Check GEMINI_API_KEY in server configuration.',
      null,
      'GEMINI_INVALID_API_KEY'
    );
  }

  if (
    status === 429 ||
    /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)
  ) {
    return new ApiError(
      429,
      'Gemini API rate limit or quota exceeded. Please wait and retry.',
      null,
      'GEMINI_RATE_LIMIT'
    );
  }

  if (/timeout|ETIMEDOUT|ABORT_ERR|timed out/i.test(msg)) {
    return new ApiError(
      504,
      'Gemini extraction timed out. You can retry processing or enter details manually.',
      null,
      'GEMINI_TIMEOUT'
    );
  }

  if (/ECONNRESET|ENOTFOUND|ECONNREFUSED|fetch failed|network/i.test(msg)) {
    return new ApiError(
      503,
      'Network error communicating with Gemini API. Check internet connectivity and retry.',
      null,
      'GEMINI_NETWORK_ERROR'
    );
  }

  if (/JSON|SyntaxError|Unexpected token/i.test(msg)) {
    return new ApiError(
      502,
      'Gemini returned an invalid JSON response. Please retry extraction.',
      null,
      'GEMINI_INVALID_JSON'
    );
  }

  if (/Unable to process input image|INVALID_ARGUMENT|unsupported/i.test(msg)) {
    return new ApiError(
      422,
      'Gemini could not process the uploaded image. Verify image quality/format or enter manually.',
      null,
      'GEMINI_UNSUPPORTED_OR_CORRUPT_IMAGE'
    );
  }

  if (
    status === 503 ||
    /UNAVAILABLE|high demand|overloaded/i.test(msg)
  ) {
    return new ApiError(
      503,
      'Gemini model is temporarily experiencing high demand (503). Please retry shortly.',
      null,
      'GEMINI_SERVICE_UNAVAILABLE'
    );
  }

  if (status === 404 || /NOT_FOUND|no longer available/i.test(msg)) {
    return new ApiError(
      502,
      `Configured Gemini model is unavailable or not found (${msg}). Update GEMINI_MODEL in .env or Settings.`,
      null,
      'GEMINI_MODEL_NOT_FOUND'
    );
  }

  return new ApiError(
    502,
    `Gemini extraction error: ${msg}`,
    null,
    'GEMINI_MODEL_ERROR'
  );
}

function parseJsonSafely(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new ApiError(502, 'Gemini returned an empty response.', null, 'GEMINI_EMPTY_RESPONSE');
  }
  const trimmed = rawText.trim();
  const withoutFences = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  return JSON.parse(withoutFences);
}

/**
 * Sends visiting card image(s) directly to Gemini using @google/genai.
 * No separate OCR engine is used.
 */
export async function extractCardWithGemini({
  frontImage,
  backImage = null,
  clientOverride = null,
  modelOverride = null,
  fallbackModelsOverride = null,
}) {
  const { apiKeyConfigured, model: configuredModel, fallbackModels: configuredFallbacks } =
    getGeminiConfig();
  const primaryModel = modelOverride || configuredModel || env.geminiModel;
  const fallbackList = Array.isArray(fallbackModelsOverride)
    ? fallbackModelsOverride
    : env.isTest && !fallbackModelsOverride
    ? []
    : configuredFallbacks || [];
  const candidateModels = [...new Set([primaryModel, ...fallbackList].filter(Boolean))];

  const client = clientOverride || createGeminiClient();
  if (!client || (!clientOverride && !apiKeyConfigured)) {
    throw new ApiError(
      503,
      'GEMINI_API_KEY is not configured on the server. Add a valid Google AI Studio key in .env to enable automatic extraction, or enter contact details manually.',
      null,
      'GEMINI_KEY_MISSING'
    );
  }

  if (!frontImage || !frontImage.buffer) {
    throw new ApiError(400, 'Front visiting card image is required for extraction.');
  }

  const parts = [];
  if (backImage && backImage.buffer) {
    parts.push({
      text: 'Analyze both the FRONT and BACK images of this single visiting card together. Combine all readable details into one unified JSON contact record without inventing missing information.',
    });
    parts.push({ text: 'FRONT SIDE IMAGE:' });
    parts.push({
      inlineData: {
        data: frontImage.buffer.toString('base64'),
        mimeType: frontImage.mimeType,
      },
    });
    parts.push({ text: 'BACK SIDE IMAGE:' });
    parts.push({
      inlineData: {
        data: backImage.buffer.toString('base64'),
        mimeType: backImage.mimeType,
      },
    });
  } else {
    parts.push({
      text: 'Analyze this visiting card image carefully and extract all visible contact information into the required JSON structure.',
    });
    parts.push({
      inlineData: {
        data: frontImage.buffer.toString('base64'),
        mimeType: frontImage.mimeType,
      },
    });
  }

  let lastError;

  for (let idx = 0; idx < candidateModels.length; idx += 1) {
    const model = candidateModels[idx];
    const hasFallbackNext = idx < candidateModels.length - 1;
    const maxAttempts = env.isTest || hasFallbackNext ? 1 : 2;
    const perAttemptTimeoutMs = hasFallbackNext ? 20000 : GEMINI_TIMEOUT_MS;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(new Error('Gemini request timed out')),
        perAttemptTimeoutMs
      );

      try {
        const response = await Promise.race([
          client.models.generateContent({
            model,
            contents: [{ role: 'user', parts }],
            config: {
              systemInstruction: VISITING_CARD_SYSTEM_INSTRUCTION,
              responseMimeType: 'application/json',
              responseSchema: VISITING_CARD_RESPONSE_SCHEMA,
              temperature: 0.1,
              abortSignal: controller.signal,
            },
          }),
          new Promise((_, reject) => {
            controller.signal.addEventListener('abort', () => {
              reject(new Error('Gemini extraction request timed out'));
            });
          }),
        ]);

        const rawText =
          typeof response?.text === 'string'
            ? response.text
            : response?.candidates?.[0]?.content?.parts?.[0]?.text || '';

        const parsedJson = parseJsonSafely(rawText);
        const validated = extractionResultSchema.safeParse(parsedJson);

        if (!validated.success) {
          throw new ApiError(
            502,
            'Gemini returned incomplete or schema-invalid JSON data. Please retry or edit manually.',
            validated.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
            'GEMINI_SCHEMA_INVALID'
          );
        }

        if (isExtractionEmpty(validated.data)) {
          throw new ApiError(
            422,
            'No readable contact information was detected on this visiting card. Please check image clarity, retry, or enter details manually.',
            null,
            'GEMINI_EMPTY_EXTRACTION'
          );
        }

        return {
          extraction: validated.data,
          modelUsed: model,
        };
      } catch (err) {
        const classified = classifyGeminiError(err);
        lastError = classified;

        if (
          classified.code === 'GEMINI_SERVICE_UNAVAILABLE' &&
          attempt < maxAttempts
        ) {
          logger.warn('Gemini temporary 503 high demand, retrying briefly', { model, attempt });
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }

        if (
          hasFallbackNext &&
          [
            'GEMINI_SERVICE_UNAVAILABLE',
            'GEMINI_MODEL_NOT_FOUND',
            'GEMINI_RATE_LIMIT',
            'GEMINI_TIMEOUT',
          ].includes(classified.code)
        ) {
          logger.warn('Gemini primary model unavailable/congested, trying fallback model', {
            failedModel: model,
            nextModel: candidateModels[idx + 1],
            code: classified.code,
          });
          break;
        }

        logger.warn('Gemini extraction failed', {
          model,
          code: classified.code,
          message: classified.message,
        });
        throw classified;
      } finally {
        clearTimeout(timeoutId);
      }
    }
  }

  throw lastError;
}
