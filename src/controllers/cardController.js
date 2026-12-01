import crypto from 'node:crypto';
import {
  createCardFromUpload,
  getCardById,
  listCards,
  processCardExtraction,
  replaceCardSideImage,
  softDeleteCard,
} from '../services/cardService.js';
import { processingQueue } from '../services/queueService.js';
import { readImageBuffer } from '../services/storageService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { VisitingCard } from '../models/VisitingCard.js';

export const uploadCards = asyncHandler(async (req, res) => {
  const frontFiles = req.files?.front || [];
  const backFiles = req.files?.back || [];
  const genericFiles = req.files?.cards || [];

  const autoProcess = req.body?.autoProcess !== 'false' && req.body?.autoProcess !== false;
  const mode = req.body?.mode || 'single';
  const batchId = crypto.randomUUID();
  const createdCards = [];

  if (frontFiles.length > 0) {
    // Explicit front (+ optional back) upload pairs
    if (mode === 'paired' || (frontFiles.length === 1 && backFiles.length <= 1)) {
      const card = await createCardFromUpload({
        frontFile: frontFiles[0],
        backFile: backFiles[0] || null,
        userId: req.user._id,
        batchId,
      });
      createdCards.push(card);
    } else {
      for (let i = 0; i < frontFiles.length; i += 1) {
        const card = await createCardFromUpload({
          frontFile: frontFiles[i],
          backFile: backFiles[i] || null,
          userId: req.user._id,
          batchId,
        });
        createdCards.push(card);
      }
    }
  } else if (genericFiles.length > 0) {
    for (const file of genericFiles) {
      const card = await createCardFromUpload({
        frontFile: file,
        backFile: null,
        userId: req.user._id,
        batchId,
      });
      createdCards.push(card);
    }
  } else {
    throw new ApiError(400, 'Please upload at least one visiting card image.');
  }

  if (autoProcess) {
    for (const card of createdCards) {
      if (env.isVercel) {
        await processCardExtraction(card._id, { userId: req.user._id }).catch(() => {});
      } else {
        await processingQueue.enqueueCard({
          cardId: card._id,
          userId: req.user._id,
        });
      }
    }
  }

  const refreshed = await VisitingCard.find({
    _id: { $in: createdCards.map((c) => c._id) },
  }).lean();

  return sendSuccess(res, {
    statusCode: 201,
    message: `Uploaded ${refreshed.length} visiting card(s)${autoProcess ? ' and queued for Gemini extraction' : ''}.`,
    data: {
      batchId,
      cards: refreshed,
    },
  });
});

export const getCards = asyncHandler(async (req, res) => {
  const result = await listCards({
    page: req.query.page,
    limit: req.query.limit,
    status: req.query.status,
    batchId: req.query.batchId,
    search: req.query.search,
  });
  const summary = await processingQueue.getBatchSummary(req.query.batchId || '');
  return sendSuccess(res, {
    data: {
      ...result,
      summary,
    },
  });
});

export const getCard = asyncHandler(async (req, res) => {
  const card = await getCardById(req.params.id);
  return sendSuccess(res, { data: { card } });
});

export const extractCard = asyncHandler(async (req, res) => {
  const card = await processCardExtraction(req.params.id, {
    userId: req.user._id,
  });
  return sendSuccess(res, {
    message: 'Gemini extraction completed',
    data: { card },
  });
});

export const reprocessCard = asyncHandler(async (req, res) => {
  const asyncMode = req.body?.async === true;
  if (asyncMode) {
    const job = await processingQueue.enqueueCard({
      cardId: req.params.id,
      userId: req.user._id,
    });
    return sendSuccess(res, {
      statusCode: 202,
      message: 'Card queued for reprocessing',
      data: { job },
    });
  }

  const card = await processCardExtraction(req.params.id, {
    userId: req.user._id,
  });
  return sendSuccess(res, {
    message: 'Card reprocessed with Gemini',
    data: { card },
  });
});

export const replaceCardImage = asyncHandler(async (req, res) => {
  const side = req.params.side;
  if (!req.file) {
    throw new ApiError(400, 'Replacement image file is required');
  }
  const card = await replaceCardSideImage({
    cardId: req.params.id,
    side,
    file: req.file,
    userId: req.user._id,
  });
  return sendSuccess(res, {
    message: `Card ${side} image replaced`,
    data: { card },
  });
});

export const getCardImage = asyncHandler(async (req, res) => {
  const { id, side } = req.params;
  if (!['front', 'back'].includes(side)) {
    throw new ApiError(400, 'Image side must be "front" or "back"');
  }

  const card = await VisitingCard.findOne({ _id: id, isDeleted: false }).lean();
  if (!card) {
    throw new ApiError(404, 'Visiting card not found');
  }

  const imageRef = side === 'front' ? card.frontImage : card.backImage;
  if (!imageRef) {
    throw new ApiError(404, `No ${side} image available for this card`);
  }

  const buffer = await readImageBuffer(imageRef);
  res.setHeader('Content-Type', imageRef.mimeType || 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(buffer);
});

export const removeCard = asyncHandler(async (req, res) => {
  const card = await softDeleteCard(req.params.id, req.user._id);
  return sendSuccess(res, {
    message: 'Visiting card archived',
    data: { card },
  });
});
