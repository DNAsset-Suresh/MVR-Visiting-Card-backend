import multer from 'multer';
import { env } from '../config/env.js';
import { ALLOWED_MIME_TYPES, validateUploadedFile } from '../utils/fileValidator.js';
import { ApiError } from '../utils/ApiError.js';

const storage = multer.memoryStorage();

export const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: env.maxFileSizeMb * 1024 * 1024,
    files: 100,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return cb(
        new ApiError(
          400,
          `Unsupported file type "${file.mimetype}". Allowed: JPG, JPEG, PNG, WEBP, PDF.`
        )
      );
    }
    return cb(null, true);
  },
});

export function validateFilesContent(req, _res, next) {
  const collected = [];
  if (req.file) {
    collected.push(req.file);
  }
  if (Array.isArray(req.files)) {
    collected.push(...req.files);
  } else if (req.files && typeof req.files === 'object') {
    for (const arr of Object.values(req.files)) {
      if (Array.isArray(arr)) {
        collected.push(...arr);
      }
    }
  }

  for (const file of collected) {
    const check = validateUploadedFile(file);
    if (!check.valid) {
      return next(new ApiError(400, check.reason));
    }
    file.detectedMimeType = check.detectedMimeType;
    file.detectedExtension = check.detectedExtension;
  }

  return next();
}
