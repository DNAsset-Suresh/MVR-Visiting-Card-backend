import { z } from 'zod';
import {
  createContact,
  findPotentialDuplicates,
  getContactById,
  getContactFilterOptions,
  listContacts,
  restoreContact,
  softDeleteContact,
  updateContact,
} from '../services/contactService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';

const contactInputSchema = z.object({
  fullName: z.string().trim().optional().default(''),
  designation: z.string().trim().optional().default(''),
  companyName: z.string().trim().optional().default(''),
  industry: z.string().trim().optional().default(''),
  phoneNumbers: z
    .array(
      z.object({
        number: z.string().trim(),
        type: z
          .enum(['mobile', 'office', 'alternative', 'fax', 'unknown'])
          .optional()
          .default('unknown'),
      })
    )
    .optional()
    .default([]),
  emails: z.array(z.string().trim()).optional().default([]),
  website: z.string().trim().optional().default(''),
  address: z
    .object({
      street: z.string().trim().optional().default(''),
      area: z.string().trim().optional().default(''),
      city: z.string().trim().optional().default(''),
      district: z.string().trim().optional().default(''),
      state: z.string().trim().optional().default(''),
      country: z.string().trim().optional().default(''),
      pinCode: z.string().trim().optional().default(''),
    })
    .optional()
    .default({}),
  socialLinks: z
    .object({
      linkedin: z.string().trim().optional().default(''),
      facebook: z.string().trim().optional().default(''),
      instagram: z.string().trim().optional().default(''),
      other: z.array(z.string().trim()).optional().default([]),
    })
    .optional()
    .default({}),
  qrCodeData: z.string().trim().optional().default(''),
  notes: z.string().trim().optional().default(''),
  uncertainFields: z.array(z.string().trim()).optional().default([]),
  cardId: z.string().nullable().optional().default(null),
  verificationStatus: z.enum(['draft', 'approved']).optional().default('approved'),
  checkDuplicates: z.boolean().optional().default(true),
  forceCreate: z.boolean().optional().default(false),
  forceUpdate: z.boolean().optional().default(true),
});

export const createContactSchema = contactInputSchema;
export const updateContactSchema = contactInputSchema.partial();

export const checkDuplicatesSchema = z.object({
  fullName: z.string().optional().default(''),
  companyName: z.string().optional().default(''),
  phoneNumbers: z.array(z.any()).optional().default([]),
  emails: z.array(z.string()).optional().default([]),
  excludeContactId: z.string().nullable().optional().default(null),
});

export const getContacts = asyncHandler(async (req, res) => {
  const result = await listContacts({
    page: req.query.page,
    limit: req.query.limit,
    search: req.query.search,
    city: req.query.city,
    company: req.query.company,
    industry: req.query.industry,
    verificationStatus: req.query.verificationStatus,
    sort: req.query.sort,
  });
  return sendSuccess(res, { data: result });
});

export const getFilterOptions = asyncHandler(async (_req, res) => {
  const options = await getContactFilterOptions();
  return sendSuccess(res, { data: options });
});

export const getContact = asyncHandler(async (req, res) => {
  const contact = await getContactById(req.params.id);
  return sendSuccess(res, { data: { contact } });
});

export const postContact = asyncHandler(async (req, res) => {
  const contact = await createContact(req.body, req.user._id);
  return sendSuccess(res, {
    statusCode: 201,
    message:
      contact.verificationStatus === 'approved'
        ? 'Contact approved and saved'
        : 'Contact saved as draft',
    data: { contact },
  });
});

export const putContact = asyncHandler(async (req, res) => {
  const contact = await updateContact(req.params.id, req.body, req.user._id);
  return sendSuccess(res, {
    message: 'Contact updated successfully',
    data: { contact },
  });
});

export const deleteContact = asyncHandler(async (req, res) => {
  const contact = await softDeleteContact(req.params.id, req.user._id);
  return sendSuccess(res, {
    message: 'Contact deleted successfully',
    data: { contact },
  });
});

export const postRestoreContact = asyncHandler(async (req, res) => {
  const contact = await restoreContact(req.params.id, req.user._id);
  return sendSuccess(res, {
    message: 'Contact restored successfully',
    data: { contact },
  });
});

export const checkDuplicateContacts = asyncHandler(async (req, res) => {
  const duplicates = await findPotentialDuplicates(req.body, {
    excludeContactId: req.body.excludeContactId,
  });
  return sendSuccess(res, {
    data: {
      hasDuplicates: duplicates.length > 0,
      duplicates,
    },
  });
});
