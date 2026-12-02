import crypto from 'node:crypto';
import { VisitingCard } from '../models/VisitingCard.js';
import { Contact } from '../models/Contact.js';
import { ApiError } from '../utils/ApiError.js';
import { createEmptyExtraction } from '../utils/extractionSchema.js';
import { saveImageBuffer, readImageBuffer, deleteStoredImage } from './storageService.js';
import { extractCardWithGemini } from './geminiService.js';
import { recordActivity } from './activityService.js';

export async function createCardFromUpload({
  frontFile,
  backFile = null,
  userId,
  batchId = '',
}) {
  if (!frontFile) {
    throw new ApiError(400, 'At least one visiting card image is required');
  }

  const savedFront = await saveImageBuffer({
    buffer: frontFile.buffer,
    mimeType: frontFile.detectedMimeType || frontFile.mimetype,
    extension: frontFile.detectedExtension,
    side: 'front',
    originalName: frontFile.originalname,
  });

  let savedBack = null;
  if (backFile) {
    savedBack = await saveImageBuffer({
      buffer: backFile.buffer,
      mimeType: backFile.detectedMimeType || backFile.mimetype,
      extension: backFile.detectedExtension,
      side: 'back',
      originalName: backFile.originalname,
    });
  }

  const originalImages = [savedFront, ...(savedBack ? [savedBack] : [])];

  const card = await VisitingCard.create({
    originalImages,
    frontImage: savedFront,
    backImage: savedBack,
    processingStatus: 'Uploaded',
    uploadedBy: userId,
    batchId: batchId || crypto.randomUUID(),
    retentionExpiresAt: savedFront.retentionExpiresAt,
  });

  await recordActivity({
    userId,
    action: 'IMAGE_UPLOADED',
    entityType: 'VisitingCard',
    entityId: card._id,
    description: `Uploaded visiting card "${frontFile.originalname}"${backFile ? ' (front & back)' : ''}`,
    status: 'info',
    metadata: {
      batchId: card.batchId,
      hasBackImage: Boolean(savedBack),
    },
  });

  return card;
}

export async function replaceCardSideImage({ cardId, side, file, userId }) {
  if (!['front', 'back'].includes(side)) {
    throw new ApiError(400, 'Image side must be "front" or "back"');
  }
  const card = await VisitingCard.findOne({ _id: cardId, isDeleted: false });
  if (!card) {
    throw new ApiError(404, 'Visiting card not found');
  }

  const previousImage = side === 'front' ? card.frontImage : card.backImage;
  const saved = await saveImageBuffer({
    buffer: file.buffer,
    mimeType: file.detectedMimeType || file.mimetype,
    extension: file.detectedExtension,
    side,
    originalName: file.originalname,
  });

  if (side === 'front') {
    card.frontImage = saved;
  } else {
    card.backImage = saved;
  }

  card.originalImages = [card.frontImage, card.backImage].filter(Boolean);
  await card.save();

  if (card.contactId) {
    await Contact.findByIdAndUpdate(card.contactId, {
      [`cardImages.${side}`]: {
        storageKey: saved.storageKey,
        provider: saved.provider,
        mimeType: saved.mimeType,
        originalName: saved.originalName,
        size: saved.size,
      },
    });
  }

  if (previousImage?.storageKey) {
    await deleteStoredImage(previousImage);
  }

  await recordActivity({
    userId,
    action: 'IMAGE_UPLOADED',
    entityType: 'VisitingCard',
    entityId: card._id,
    description: `Replaced ${side} image for "${saved.originalName || 'visiting card'}"`,
    status: 'info',
  });

  return card;
}

export async function processCardExtraction(cardId, { userId = null, geminiClient = null } = {}) {
  const card = await VisitingCard.findOne({ _id: cardId, isDeleted: false });
  if (!card) {
    throw new ApiError(404, 'Visiting card not found');
  }

  if (!card.frontImage) {
    throw new ApiError(400, 'Visiting card does not have a front image');
  }

  card.processingStatus = 'Processing';
  card.errorMessage = '';
  await card.save();

  await recordActivity({
    userId: userId || card.uploadedBy,
    action: 'GEMINI_PROCESSING_STARTED',
    entityType: 'VisitingCard',
    entityId: card._id,
    description: `Started Gemini image extraction for card ${card._id}`,
    status: 'info',
  });

  try {
    const frontBuffer = await readImageBuffer(card.frontImage);
    const backBuffer = card.backImage ? await readImageBuffer(card.backImage) : null;

    const { extraction, modelUsed } = await extractCardWithGemini({
      frontImage: {
        buffer: frontBuffer,
        mimeType: card.frontImage.mimeType,
      },
      backImage: backBuffer
        ? {
            buffer: backBuffer,
            mimeType: card.backImage.mimeType,
          }
        : null,
      clientOverride: geminiClient,
    });

    const hasUncertain =
      Array.isArray(extraction.uncertainFields) && extraction.uncertainFields.length > 0;

    card.extractionResult = extraction;
    card.modelUsed = modelUsed;
    card.processingStatus = hasUncertain ? 'Needs Review' : 'Extraction Completed';
    card.errorMessage = '';
    await card.save();

    const targetLabel =
      extraction.fullName ||
      extraction.companyName ||
      card.frontImage?.originalName ||
      'visiting card';

    await recordActivity({
      userId: userId || card.uploadedBy,
      action: 'GEMINI_EXTRACTION_COMPLETED',
      entityType: 'VisitingCard',
      entityId: card._id,
      description: `Extracted contact details for "${targetLabel}"`,
      status: 'success',
      metadata: {
        modelUsed,
        uncertainCount: extraction.uncertainFields?.length || 0,
      },
    });

    return card;
  } catch (err) {
    card.processingStatus = 'Failed';
    card.errorMessage = err.message || 'Extraction failed';
    if (!card.extractionResult) {
      card.extractionResult = createEmptyExtraction();
    }
    await card.save();

    await recordActivity({
      userId: userId || card.uploadedBy,
      action: 'EXTRACTION_FAILED',
      entityType: 'VisitingCard',
      entityId: card._id,
      description: `Extraction failed for "${card.frontImage?.originalName || 'visiting card'}"`,
      status: 'error',
      metadata: {
        errorCode: err.code || 'EXTRACTION_FAILED',
      },
    });

    throw err;
  }
}

export async function listCards({
  page = 1,
  limit = 20,
  status = '',
  batchId = '',
  search = '',
} = {}) {
  const query = { isDeleted: false };
  if (status) query.processingStatus = status;
  if (batchId) query.batchId = batchId;
  if (search && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    query.$or = [
      { 'frontImage.originalName': regex },
      { 'extractionResult.fullName': regex },
      { 'extractionResult.companyName': regex },
      { 'extractionResult.designation': regex },
      { 'extractionResult.emails': regex },
      { 'extractionResult.phoneNumbers.number': regex },
      { 'extractionResult.address.city': regex },
    ];
  }

  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const skip = (safePage - 1) * safeLimit;

  const [items, total] = await Promise.all([
    VisitingCard.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate(
        'contactId',
        'fullName designation companyName phoneNumbers emails address.city verificationStatus'
      )
      .lean(),
    VisitingCard.countDocuments(query),
  ]);

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

export async function getCardById(cardId) {
  const card = await VisitingCard.findOne({ _id: cardId, isDeleted: false })
    .populate('contactId')
    .lean();
  if (!card) {
    throw new ApiError(404, 'Visiting card not found');
  }
  return card;
}

export async function softDeleteCard(cardId, userId) {
  const card = await VisitingCard.findOne({ _id: cardId, isDeleted: false });
  if (!card) {
    throw new ApiError(404, 'Visiting card not found');
  }
  card.isDeleted = true;
  card.deletedAt = new Date();
  await card.save();

  await recordActivity({
    userId,
    action: 'CARD_DELETED',
    entityType: 'VisitingCard',
    entityId: card._id,
    description: `Removed visiting card "${card.frontImage?.originalName || 'image'}"`,
    status: 'warning',
  });

  return card;
}
