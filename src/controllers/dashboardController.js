import { getDashboardStats, getRecentContacts } from '../services/dashboardService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

export const dashboardStats = asyncHandler(async (_req, res) => {
  const stats = await getDashboardStats();
  return sendSuccess(res, { data: stats });
});

export const recentContacts = asyncHandler(async (req, res) => {
  const contacts = await getRecentContacts(req.query.limit);
  return sendSuccess(res, { data: { contacts } });
});
