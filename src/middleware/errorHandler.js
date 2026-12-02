import mongoose from 'mongoose';
import multer from 'multer';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/ApiError.js';

export function notFoundHandler(req, _res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, req, res, _next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let details = err.details || null;

  if (err instanceof multer.MulterError) {
    statusCode = 400;
    if (err.code === 'LIMIT_FILE_SIZE') {
      message = `File exceeds maximum allowed size of ${env.maxFileSizeMb} MB.`;
    } else if (err.code === 'LIMIT_FILE_COUNT') {
      message = 'Too many files uploaded in a single request.';
    } else {
      message = err.message;
    }
  } else if (err instanceof mongoose.Error.ValidationError) {
    statusCode = 400;
    message = 'Validation failed';
    details = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
  } else if (err instanceof mongoose.Error.CastError) {
    statusCode = 400;
    message = `Invalid identifier format for "${err.path}".`;
  } else if (err?.code === 11000) {
    statusCode = 409;
    message = 'Duplicate record conflict.';
  }

  if (statusCode >= 500) {
    logger.error('Unhandled server error', {
      path: req.originalUrl,
      method: req.method,
      statusCode,
      error: err.message,
    });
  }

  const safeToExposeInProd = err instanceof ApiError || err.code === 'JWT_SECRET_MISSING';
  const responsePayload = {
    success: false,
    message:
      env.isProd && statusCode >= 500 && !safeToExposeInProd
        ? `Internal server error (${err.code || err.name || 'ERR_SERVER'})`
        : message,
  };

  if (details) {
    responsePayload.details = details;
  }
  if (err.code && typeof err.code === 'string') {
    responsePayload.code = err.code;
  }
  if (!env.isProd && statusCode >= 500 && err.stack) {
    responsePayload.stack = err.stack;
  }

  res.status(statusCode).json(responsePayload);
}
