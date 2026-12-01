import mongoose from 'mongoose';
import { Contact, normalizePhoneNumber } from '../models/Contact.js';
import { VisitingCard } from '../models/VisitingCard.js';
import { ApiError } from '../utils/ApiError.js';
import { recordActivity } from './activityService.js';

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function findPotentialDuplicates(
  { fullName = '', companyName = '', phoneNumbers = [], emails = [] },
  { excludeContactId = null } = {}
) {
  const orConditions = [];

  const normalizedPhones = (phoneNumbers || [])
    .map((p) => normalizePhoneNumber(typeof p === 'string' ? p : p?.number))
    .filter((num) => num.length >= 6);

  if (normalizedPhones.length > 0) {
    orConditions.push({
      'phoneNumbers.normalizedNumber': { $in: normalizedPhones },
    });
  }

  const cleanEmails = (emails || [])
    .map((e) => (typeof e === 'string' ? e.trim().toLowerCase() : ''))
    .filter(Boolean);

  if (cleanEmails.length > 0) {
    orConditions.push({
      emails: { $in: cleanEmails },
    });
  }

  if (fullName && fullName.trim() && companyName && companyName.trim()) {
    orConditions.push({
      fullName: { $regex: `^${escapeRegex(fullName.trim())}$`, $options: 'i' },
      companyName: { $regex: `^${escapeRegex(companyName.trim())}$`, $options: 'i' },
    });
  }

  if (orConditions.length === 0) {
    return [];
  }

  const query = {
    isDeleted: false,
    $or: orConditions,
  };

  if (excludeContactId && mongoose.isValidObjectId(excludeContactId)) {
    query._id = { $ne: excludeContactId };
  }

  const candidates = await Contact.find(query)
    .limit(10)
    .select('fullName designation companyName phoneNumbers emails address.city verificationStatus createdAt')
    .lean();

  return candidates.map((candidate) => {
    const reasons = [];
    const candidatePhones = (candidate.phoneNumbers || []).map((p) => p.normalizedNumber);
    if (normalizedPhones.some((num) => candidatePhones.includes(num))) {
      reasons.push('Matching phone number');
    }
    if (cleanEmails.some((e) => (candidate.emails || []).includes(e))) {
      reasons.push('Matching email address');
    }
    if (
      fullName &&
      companyName &&
      candidate.fullName?.toLowerCase() === fullName.trim().toLowerCase() &&
      candidate.companyName?.toLowerCase() === companyName.trim().toLowerCase()
    ) {
      reasons.push('Matching name & company');
    }
    return {
      ...candidate,
      matchReasons: reasons,
    };
  });
}

export function buildContactQuery({
  search = '',
  city = '',
  company = '',
  industry = '',
  verificationStatus = '',
} = {}) {
  const query = { isDeleted: false };

  if (search && search.trim()) {
    const regex = new RegExp(escapeRegex(search.trim()), 'i');
    const digitsOnly = search.replace(/[^\d+]/g, '');
    const orList = [
      { fullName: regex },
      { companyName: regex },
      { designation: regex },
      { emails: regex },
      { 'phoneNumbers.number': regex },
      { 'address.city': regex },
    ];
    if (digitsOnly.length >= 3) {
      orList.push({ 'phoneNumbers.normalizedNumber': new RegExp(escapeRegex(digitsOnly), 'i') });
    }
    query.$or = orList;
  }

  if (city && city.trim()) {
    query['address.city'] = new RegExp(`^${escapeRegex(city.trim())}$`, 'i');
  }
  if (company && company.trim()) {
    query.companyName = new RegExp(`^${escapeRegex(company.trim())}$`, 'i');
  }
  if (industry && industry.trim()) {
    query.industry = new RegExp(`^${escapeRegex(industry.trim())}$`, 'i');
  }
  if (verificationStatus && ['draft', 'approved'].includes(verificationStatus)) {
    query.verificationStatus = verificationStatus;
  }

  return query;
}

export async function listContacts({
  page = 1,
  limit = 20,
  search = '',
  city = '',
  company = '',
  industry = '',
  verificationStatus = '',
  sort = 'recent',
} = {}) {
  const query = buildContactQuery({ search, city, company, industry, verificationStatus });
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);
  const skip = (safePage - 1) * safeLimit;

  let sortObj = { createdAt: -1 };
  if (sort === 'name_asc') sortObj = { fullName: 1, createdAt: -1 };
  if (sort === 'name_desc') sortObj = { fullName: -1, createdAt: -1 };
  if (sort === 'oldest') sortObj = { createdAt: 1 };

  const [items, total] = await Promise.all([
    Contact.find(query).sort(sortObj).skip(skip).limit(safeLimit).lean(),
    Contact.countDocuments(query),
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

export async function getContactFilterOptions() {
  const baseMatch = { isDeleted: false };
  const [cities, companies, industries] = await Promise.all([
    Contact.distinct('address.city', { ...baseMatch, 'address.city': { $ne: '' } }),
    Contact.distinct('companyName', { ...baseMatch, companyName: { $ne: '' } }),
    Contact.distinct('industry', { ...baseMatch, industry: { $ne: '' } }),
  ]);

  return {
    cities: cities.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    companies: companies.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    industries: industries.filter(Boolean).sort((a, b) => a.localeCompare(b)),
  };
}

export async function getContactById(contactId) {
  const contact = await Contact.findOne({ _id: contactId, isDeleted: false })
    .populate('cardId', 'processingStatus modelUsed createdAt frontImage backImage')
    .lean();

  if (!contact) {
    throw new ApiError(404, 'Contact not found');
  }
  return contact;
}

export async function createContact(payload, userId) {
  const {
    cardId = null,
    verificationStatus = 'approved',
    checkDuplicates = true,
    forceCreate = false,
    ...fields
  } = payload;

  if (checkDuplicates && !forceCreate) {
    const duplicates = await findPotentialDuplicates(fields);
    if (duplicates.length > 0) {
      throw new ApiError(409, 'Potential duplicate contacts detected', {
        duplicates,
      }, 'DUPLICATE_CONTACT_DETECTED');
    }
  }

  let card = null;
  let cardImages = { front: null, back: null };
  let extractionStatus = 'manual';

  if (cardId) {
    card = await VisitingCard.findOne({ _id: cardId, isDeleted: false });
    if (!card) {
      throw new ApiError(404, 'Referenced visiting card not found');
    }
    if (card.frontImage) {
      cardImages.front = {
        storageKey: card.frontImage.storageKey,
        provider: card.frontImage.provider,
        mimeType: card.frontImage.mimeType,
        originalName: card.frontImage.originalName,
        size: card.frontImage.size,
      };
    }
    if (card.backImage) {
      cardImages.back = {
        storageKey: card.backImage.storageKey,
        provider: card.backImage.provider,
        mimeType: card.backImage.mimeType,
        originalName: card.backImage.originalName,
        size: card.backImage.size,
      };
    }
    extractionStatus =
      card.processingStatus === 'Failed'
        ? 'failed'
        : card.processingStatus === 'Needs Review'
        ? 'needs_review'
        : 'completed';
  }

  const contact = await Contact.create({
    ...fields,
    cardId: card ? card._id : null,
    cardImages,
    extractionStatus,
    verificationStatus: verificationStatus === 'draft' ? 'draft' : 'approved',
    createdBy: userId,
  });

  if (card) {
    card.contactId = contact._id;
    card.processingStatus =
      contact.verificationStatus === 'approved' ? 'Approved' : 'Needs Review';
    await card.save();
  }

  await recordActivity({
    userId,
    action: contact.verificationStatus === 'approved' ? 'CONTACT_APPROVED' : 'CONTACT_DRAFT_SAVED',
    entityType: 'Contact',
    entityId: contact._id,
    description: `${
      contact.verificationStatus === 'approved' ? 'Approved and saved' : 'Saved draft'
    } contact "${contact.fullName || contact.companyName || contact._id}"`,
    status: 'success',
    metadata: { cardId: card ? card._id : null },
  });

  return contact;
}

export async function updateContact(contactId, payload, userId) {
  const contact = await Contact.findOne({ _id: contactId, isDeleted: false });
  if (!contact) {
    throw new ApiError(404, 'Contact not found');
  }

  const {
    cardId = null,
    checkDuplicates = false,
    forceUpdate = true,
    ...fields
  } = payload;

  if (checkDuplicates && !forceUpdate) {
    const duplicates = await findPotentialDuplicates(fields, { excludeContactId: contactId });
    if (duplicates.length > 0) {
      throw new ApiError(409, 'Potential duplicate contacts detected', {
        duplicates,
      }, 'DUPLICATE_CONTACT_DETECTED');
    }
  }

  const updatable = [
    'fullName',
    'designation',
    'companyName',
    'industry',
    'phoneNumbers',
    'emails',
    'website',
    'address',
    'socialLinks',
    'qrCodeData',
    'notes',
    'uncertainFields',
    'verificationStatus',
  ];

  for (const key of updatable) {
    if (fields[key] !== undefined) {
      contact[key] = fields[key];
    }
  }

  let linkedCard = null;
  if (cardId) {
    linkedCard = await VisitingCard.findOne({ _id: cardId, isDeleted: false });
    if (linkedCard) {
      contact.cardId = linkedCard._id;
      if (linkedCard.frontImage) {
        contact.cardImages.front = {
          storageKey: linkedCard.frontImage.storageKey,
          provider: linkedCard.frontImage.provider,
          mimeType: linkedCard.frontImage.mimeType,
          originalName: linkedCard.frontImage.originalName,
          size: linkedCard.frontImage.size,
        };
      }
      if (linkedCard.backImage) {
        contact.cardImages.back = {
          storageKey: linkedCard.backImage.storageKey,
          provider: linkedCard.backImage.provider,
          mimeType: linkedCard.backImage.mimeType,
          originalName: linkedCard.backImage.originalName,
          size: linkedCard.backImage.size,
        };
      }
    }
  } else if (contact.cardId) {
    linkedCard = await VisitingCard.findById(contact.cardId);
  }

  await contact.save();

  if (linkedCard) {
    linkedCard.contactId = contact._id;
    linkedCard.processingStatus =
      contact.verificationStatus === 'approved' ? 'Approved' : 'Needs Review';
    await linkedCard.save();
  }

  await recordActivity({
    userId,
    action: 'CONTACT_UPDATED',
    entityType: 'Contact',
    entityId: contact._id,
    description: `Updated contact "${contact.fullName || contact.companyName || contact._id}"`,
    status: 'info',
  });

  return contact;
}

export async function softDeleteContact(contactId, userId) {
  const contact = await Contact.findOne({ _id: contactId, isDeleted: false });
  if (!contact) {
    throw new ApiError(404, 'Contact not found');
  }

  contact.isDeleted = true;
  contact.deletedAt = new Date();
  await contact.save();

  await recordActivity({
    userId,
    action: 'CONTACT_DELETED',
    entityType: 'Contact',
    entityId: contact._id,
    description: `Deleted contact "${contact.fullName || contact.companyName || contact._id}"`,
    status: 'warning',
  });

  return contact;
}

export async function restoreContact(contactId, userId) {
  const contact = await Contact.findOne({ _id: contactId, isDeleted: true });
  if (!contact) {
    throw new ApiError(404, 'Deleted contact not found');
  }

  contact.isDeleted = false;
  contact.deletedAt = null;
  await contact.save();

  await recordActivity({
    userId,
    action: 'CONTACT_RESTORED',
    entityType: 'Contact',
    entityId: contact._id,
    description: `Restored contact "${contact.fullName || contact.companyName || contact._id}"`,
    status: 'success',
  });

  return contact;
}
