import { listActivities } from '../services/activityService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const getActivityHistory = asyncHandler(async (req, res) => {
  const result = await listActivities({
    page: req.query.page,
    limit: req.query.limit,
    action: req.query.action,
    status: req.query.status,
    entityType: req.query.entityType,
  });
  return sendSuccess(res, { data: result });
});
