import { VisitingCard } from '../models/VisitingCard.js';
import { Contact } from '../models/Contact.js';
import { ActivityLog } from '../models/ActivityLog.js';

export async function getPublicStats() {
  const [distinctCompanies, totalCardsProcessed, totalContacts, completedOrApproved] =
    await Promise.all([
      Contact.distinct('companyName', {
        isDeleted: false,
        companyName: { $nin: ['', null] },
      }),
      VisitingCard.countDocuments({ isDeleted: false }),
      Contact.countDocuments({ isDeleted: false }),
      VisitingCard.countDocuments({
        isDeleted: false,
        processingStatus: { $in: ['Extraction Completed', 'Needs Review', 'Approved'] },
      }),
    ]);

  const extractionSuccessRate =
    totalCardsProcessed > 0
      ? Number(((completedOrApproved / totalCardsProcessed) * 100).toFixed(1))
      : null;

  return {
    totalCompanies: distinctCompanies.filter(Boolean).length,
    totalCardsProcessed,
    totalContacts,
    extractionSuccessRate,
  };
}

export async function getDashboardStats() {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [
    totalVisitingCards,
    totalContacts,
    distinctCompanies,
    cardsAddedToday,
    statusBreakdown,
    recentCards,
    recentActivity,
  ] = await Promise.all([
    VisitingCard.countDocuments({ isDeleted: false }),
    Contact.countDocuments({ isDeleted: false }),
    Contact.distinct('companyName', {
      isDeleted: false,
      companyName: { $nin: ['', null] },
    }),
    VisitingCard.countDocuments({
      isDeleted: false,
      createdAt: { $gte: startOfToday },
    }),
    VisitingCard.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: '$processingStatus', count: { $sum: 1 } } },
    ]),
    VisitingCard.find({ isDeleted: false })
      .sort({ createdAt: -1 })
      .limit(6)
      .select('frontImage backImage processingStatus modelUsed createdAt contactId errorMessage')
      .populate('contactId', 'fullName companyName')
      .lean(),
    ActivityLog.find({
      action: {
        $nin: [
          'AUTH_LOGIN',
          'AUTH_PASSWORD_RESET_REQUESTED',
          'AUTH_PASSWORD_RESET_COMPLETED',
          'GEMINI_PROCESSING_STARTED',
        ],
      },
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .populate('userId', 'name email')
      .lean(),
  ]);

  const statusCounts = {};
  for (const row of statusBreakdown) {
    statusCounts[row._id] = row.count;
  }

  return {
    summary: {
      totalVisitingCards,
      totalContacts,
      totalCompanies: distinctCompanies.filter(Boolean).length,
      cardsAddedToday,
    },
    statusCounts,
    recentCards,
    recentActivity,
  };
}

export async function getRecentContacts(limit = 8) {
  const safeLimit = Math.min(25, Math.max(1, Number(limit) || 8));
  return Contact.find({ isDeleted: false })
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .select('fullName designation companyName phoneNumbers emails address.city verificationStatus createdAt')
    .lean();
}
