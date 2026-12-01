import mongoose from 'mongoose';

export const CARD_PROCESSING_STATUSES = [
  'Uploaded',
  'Pending',
  'Processing',
  'Extraction Completed',
  'Needs Review',
  'Approved',
  'Failed',
];

const storedImageSchema = new mongoose.Schema(
  {
    side: { type: String, enum: ['front', 'back'], default: 'front' },
    storageKey: { type: String, required: true },
    provider: { type: String, default: 'local' },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    originalName: { type: String, default: '' },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const visitingCardSchema = new mongoose.Schema(
  {
    originalImages: {
      type: [storedImageSchema],
      default: [],
    },
    frontImage: {
      type: storedImageSchema,
      default: null,
    },
    backImage: {
      type: storedImageSchema,
      default: null,
    },
    contactId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Contact',
      default: null,
    },
    extractionResult: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    modelUsed: {
      type: String,
      default: '',
    },
    processingStatus: {
      type: String,
      enum: CARD_PROCESSING_STATUSES,
      default: 'Uploaded',
    },
    errorMessage: {
      type: String,
      default: '',
    },
    batchId: {
      type: String,
      default: '',
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    retentionExpiresAt: {
      type: Date,
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

visitingCardSchema.index({ isDeleted: 1, processingStatus: 1, createdAt: -1 });
visitingCardSchema.index({ uploadedBy: 1, createdAt: -1 });
visitingCardSchema.index({ batchId: 1 });
visitingCardSchema.index({ contactId: 1 });

export const VisitingCard = mongoose.model('VisitingCard', visitingCardSchema);
