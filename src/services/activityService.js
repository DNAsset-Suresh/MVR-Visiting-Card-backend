import { ActivityLog } from '../models/ActivityLog.js';
import { logger, sanitizeMeta } from '../config/logger.js';

export async function recordActivity({
  userId = null,
  action,
  entityType,
  entityId = null,
  description,
  status = 'info',
  metadata = null,
}) {
  try {
    const safeMetadata = metadata ? sanitizeMeta(metadata) : null;
    await ActivityLog.create({
      userId,
      action,
      entityType,
      entityId,
      description,
      status,
      metadata: safeMetadata,
    });
  } catch (err) {
    logger.error('Failed to persist activity log', { error: err.message, action });
  }
}

export async function listActivities({
  page = 1,
  limit = 20,
  action = '',
  status = '',
  entityType = '',
} = {}) {
  const query = {};
  if (action) query.action = action;
  if (status) query.status = status;
  if (entityType) query.entityType = entityType;

  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const skip = (safePage - 1) * safeLimit;

  const [items, total] = await Promise.all([
    ActivityLog.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .populate('userId', 'name email')
      .lean(),
    ActivityLog.countDocuments(query),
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
