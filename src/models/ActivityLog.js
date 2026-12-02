import mongoose from 'mongoose';

export const ACTIVITY_ACTIONS = [
  'AUTH_LOGIN',
  'AUTH_PASSWORD_RESET_REQUESTED',
  'AUTH_PASSWORD_RESET_COMPLETED',
  'IMAGE_UPLOADED',
  'GEMINI_PROCESSING_STARTED',
  'GEMINI_EXTRACTION_COMPLETED',
  'EXTRACTION_FAILED',
  'CONTACT_DRAFT_SAVED',
  'CONTACT_APPROVED',
  'CONTACT_UPDATED',
  'CONTACT_DELETED',
  'CONTACT_RESTORED',
  'CARD_DELETED',
  'EXPORT_GENERATED',
];

const activityLogSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    action: {
      type: String,
      enum: ACTIVITY_ACTIONS,
      required: true,
    },
    entityType: {
      type: String,
      enum: ['VisitingCard', 'Contact', 'ProcessingJob', 'User', 'Export'],
      required: true,
    },
    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    description: {
      type: String,
      required: true,
      maxlength: 1000,
    },
    status: {
      type: String,
      enum: ['info', 'success', 'warning', 'error'],
      default: 'info',
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ action: 1, createdAt: -1 });
activityLogSchema.index({ entityType: 1, entityId: 1 });

export const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);
