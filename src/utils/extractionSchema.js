import { z } from 'zod';

const cleanString = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => (typeof val === 'string' ? val.trim() : ''));

const phoneNumberSchema = z.object({
  number: cleanString,
  type: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((val) => {
      const normalized = typeof val === 'string' ? val.trim().toLowerCase() : 'unknown';
      if (['mobile', 'office', 'alternative', 'fax', 'unknown'].includes(normalized)) {
        return normalized;
      }
      if (normalized === 'work' || normalized === 'landline' || normalized === 'tel') {
        return 'office';
      }
      if (normalized === 'cell' || normalized === 'whatsapp') {
        return 'mobile';
      }
      if (normalized === 'alt' || normalized === 'other') {
        return 'alternative';
      }
      return 'unknown';
    }),
});

export const extractionResultSchema = z.object({
  fullName: cleanString,
  designation: cleanString,
  companyName: cleanString,
  industry: cleanString,
  phoneNumbers: z
    .array(phoneNumberSchema)
    .default([])
    .transform((items) => items.filter((item) => item.number.length > 0)),
  emails: z
    .array(cleanString)
    .default([])
    .transform((items) => items.filter((item) => item.length > 0)),
  website: cleanString,
  address: z
    .object({
      street: cleanString,
      area: cleanString,
      city: cleanString,
      district: cleanString,
      state: cleanString,
      country: cleanString,
      pinCode: cleanString,
    })
    .default({}),
  socialLinks: z
    .object({
      linkedin: cleanString,
      facebook: cleanString,
      instagram: cleanString,
      other: z
        .array(cleanString)
        .default([])
        .transform((items) => items.filter((item) => item.length > 0)),
    })
    .default({}),
  qrCodeData: cleanString,
  uncertainFields: z
    .array(cleanString)
    .default([])
    .transform((items) => items.filter((item) => item.length > 0)),
  notes: cleanString,
});

export function isExtractionEmpty(data) {
  if (!data) return true;
  const hasScalar = Boolean(
    data.fullName ||
      data.designation ||
      data.companyName ||
      data.industry ||
      data.website ||
      data.qrCodeData ||
      data.notes
  );
  const hasArrays =
    (data.phoneNumbers && data.phoneNumbers.length > 0) ||
    (data.emails && data.emails.length > 0) ||
    (data.socialLinks?.other && data.socialLinks.other.length > 0);
  const hasSocial = Boolean(
    data.socialLinks?.linkedin || data.socialLinks?.facebook || data.socialLinks?.instagram
  );
  const addr = data.address || {};
  const hasAddress = Boolean(
    addr.street ||
      addr.area ||
      addr.city ||
      addr.district ||
      addr.state ||
      addr.country ||
      addr.pinCode
  );
  return !(hasScalar || hasArrays || hasSocial || hasAddress);
}

export function createEmptyExtraction() {
  return extractionResultSchema.parse({});
}
