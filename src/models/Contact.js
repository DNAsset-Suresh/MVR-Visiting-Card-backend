import mongoose from 'mongoose';

export function normalizePhoneNumber(num) {
  if (!num || typeof num !== 'string') return '';
  return num.replace(/[^\d+]/g, '');
}

const imageRefSchema = new mongoose.Schema(
  {
    storageKey: { type: String, default: '' },
    provider: { type: String, default: 'local' },
    mimeType: { type: String, default: '' },
    originalName: { type: String, default: '' },
    size: { type: Number, default: 0 },
  },
  { _id: false }
);

const phoneEntrySchema = new mongoose.Schema(
  {
    number: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ['mobile', 'office', 'alternative', 'fax', 'unknown'],
      default: 'unknown',
    },
    normalizedNumber: { type: String, default: '' },
  },
  { _id: false }
);

const contactSchema = new mongoose.Schema(
  {
    fullName: { type: String, trim: true, default: '' },
    designation: { type: String, trim: true, default: '' },
    companyName: { type: String, trim: true, default: '' },
    industry: { type: String, trim: true, default: '' },
    phoneNumbers: {
      type: [phoneEntrySchema],
      default: [],
    },
    emails: {
      type: [{ type: String, trim: true, lowercase: true }],
      default: [],
    },
    website: { type: String, trim: true, default: '' },
    address: {
      street: { type: String, trim: true, default: '' },
      area: { type: String, trim: true, default: '' },
      city: { type: String, trim: true, default: '' },
      district: { type: String, trim: true, default: '' },
      state: { type: String, trim: true, default: '' },
      country: { type: String, trim: true, default: '' },
      pinCode: { type: String, trim: true, default: '' },
    },
    socialLinks: {
      linkedin: { type: String, trim: true, default: '' },
      facebook: { type: String, trim: true, default: '' },
      instagram: { type: String, trim: true, default: '' },
      other: { type: [{ type: String, trim: true }], default: [] },
    },
    qrCodeData: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, default: '' },
    uncertainFields: { type: [String], default: [] },
    cardId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'VisitingCard',
      default: null,
    },
    cardImages: {
      front: { type: imageRefSchema, default: null },
      back: { type: imageRefSchema, default: null },
    },
    extractionStatus: {
      type: String,
      enum: ['pending', 'completed', 'needs_review', 'failed', 'manual'],
      default: 'completed',
    },
    verificationStatus: {
      type: String,
      enum: ['draft', 'approved'],
      default: 'approved',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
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

contactSchema.pre('save', function (next) {
  if (Array.isArray(this.phoneNumbers)) {
    this.phoneNumbers = this.phoneNumbers
      .filter((p) => p && p.number && p.number.trim().length > 0)
      .map((p) => ({
        number: p.number.trim(),
        type: p.type || 'unknown',
        normalizedNumber: normalizePhoneNumber(p.number),
      }));
  }
  if (Array.isArray(this.emails)) {
    this.emails = [
      ...new Set(
        this.emails
          .map((e) => (typeof e === 'string' ? e.trim().toLowerCase() : ''))
          .filter(Boolean)
      ),
    ];
  }
  next();
});

// Validation: allow partial records, but require at least one useful identifier
contactSchema.pre('validate', function (next) {
  const hasName = Boolean(this.fullName && this.fullName.trim());
  const hasCompany = Boolean(this.companyName && this.companyName.trim());
  const hasPhone =
    Array.isArray(this.phoneNumbers) &&
    this.phoneNumbers.some((p) => p && p.number && p.number.trim());
  const hasEmail =
    Array.isArray(this.emails) &&
    this.emails.some((e) => typeof e === 'string' && e.trim());

  if (!hasName && !hasCompany && !hasPhone && !hasEmail) {
    this.invalidate(
      'fullName',
      'At least one identifier (full name, phone number, email, or company name) is required.'
    );
  }
  next();
});

// Non-unique indexes for fast search, filtering, and duplicate detection
contactSchema.index({ isDeleted: 1, verificationStatus: 1, createdAt: -1 });
contactSchema.index({ fullName: 1 });
contactSchema.index({ companyName: 1 });
contactSchema.index({ industry: 1 });
contactSchema.index({ 'address.city': 1 });
contactSchema.index({ emails: 1 });
contactSchema.index({ 'phoneNumbers.normalizedNumber': 1 });
contactSchema.index({ createdBy: 1 });

export const Contact = mongoose.model('Contact', contactSchema);
