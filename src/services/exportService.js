import mongoose from 'mongoose';
import * as XLSX from 'xlsx';
import { Parser } from 'json2csv';
import vCardsJS from 'vcards-js';
import { Contact } from '../models/Contact.js';
import { buildContactQuery } from './contactService.js';
import { ApiError } from '../utils/ApiError.js';

const EXPORT_COLUMNS = [
  { label: 'Full Name', value: 'fullName' },
  { label: 'Designation', value: 'designation' },
  { label: 'Company Name', value: 'companyName' },
  { label: 'Industry', value: 'industry' },
  { label: 'Phone Numbers', value: 'phoneNumbers' },
  { label: 'Emails', value: 'emails' },
  { label: 'Website', value: 'website' },
  { label: 'Street', value: 'street' },
  { label: 'Area', value: 'area' },
  { label: 'City', value: 'city' },
  { label: 'District', value: 'district' },
  { label: 'State', value: 'state' },
  { label: 'Country', value: 'country' },
  { label: 'PIN Code', value: 'pinCode' },
  { label: 'LinkedIn', value: 'linkedin' },
  { label: 'Facebook', value: 'facebook' },
  { label: 'Instagram', value: 'instagram' },
  { label: 'Other Social Links', value: 'otherSocial' },
  { label: 'QR Code Data', value: 'qrCodeData' },
  { label: 'Notes', value: 'notes' },
  { label: 'Verification Status', value: 'verificationStatus' },
  { label: 'Date Added', value: 'createdAt' },
];

async function fetchContactsForExport({ contactIds = [], filters = {} } = {}) {
  let query;
  if (Array.isArray(contactIds) && contactIds.length > 0) {
    const validIds = contactIds.filter((id) => mongoose.isValidObjectId(id));
    if (validIds.length === 0) {
      throw new ApiError(400, 'No valid contact IDs provided for export');
    }
    query = { _id: { $in: validIds }, isDeleted: false };
  } else {
    query = buildContactQuery(filters);
  }

  return Contact.find(query).sort({ createdAt: -1 }).lean();
}

function flattenContactRow(contact) {
  const phones = (contact.phoneNumbers || [])
    .map((p) => (p.type && p.type !== 'unknown' ? `${p.number} (${p.type})` : p.number))
    .join('; ');

  return {
    fullName: contact.fullName || '',
    designation: contact.designation || '',
    companyName: contact.companyName || '',
    industry: contact.industry || '',
    phoneNumbers: phones,
    emails: (contact.emails || []).join('; '),
    website: contact.website || '',
    street: contact.address?.street || '',
    area: contact.address?.area || '',
    city: contact.address?.city || '',
    district: contact.address?.district || '',
    state: contact.address?.state || '',
    country: contact.address?.country || '',
    pinCode: contact.address?.pinCode || '',
    linkedin: contact.socialLinks?.linkedin || '',
    facebook: contact.socialLinks?.facebook || '',
    instagram: contact.socialLinks?.instagram || '',
    otherSocial: (contact.socialLinks?.other || []).join('; '),
    qrCodeData: contact.qrCodeData || '',
    notes: contact.notes || '',
    verificationStatus: contact.verificationStatus || 'approved',
    createdAt: contact.createdAt ? new Date(contact.createdAt).toISOString() : '',
  };
}

export async function exportContactsExcel({ contactIds = [], filters = {} } = {}) {
  const contacts = await fetchContactsForExport({ contactIds, filters });
  const rows = contacts.map((c) => {
    const flat = flattenContactRow(c);
    const labeled = {};
    for (const col of EXPORT_COLUMNS) {
      labeled[col.label] = flat[col.value];
    }
    return labeled;
  });

  const worksheet =
    rows.length > 0
      ? XLSX.utils.json_to_sheet(rows)
      : XLSX.utils.aoa_to_sheet([EXPORT_COLUMNS.map((c) => c.label)]);

  worksheet['!cols'] = EXPORT_COLUMNS.map((col) => ({
    wch: Math.max(16, col.label.length + 4),
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Contacts');

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  return { buffer, count: contacts.length };
}

export async function exportContactsCsv({ contactIds = [], filters = {} } = {}) {
  const contacts = await fetchContactsForExport({ contactIds, filters });
  const rows = contacts.map(flattenContactRow);

  const parser = new Parser({
    fields: EXPORT_COLUMNS.map((c) => ({ label: c.label, value: c.value })),
  });
  const csv = parser.parse(rows);
  return { csv, count: contacts.length };
}

function splitFullName(fullName = '') {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', middleName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], middleName: '', lastName: '' };
  if (parts.length === 2) return { firstName: parts[0], middleName: '', lastName: parts[1] };
  return {
    firstName: parts[0],
    middleName: parts.slice(1, -1).join(' '),
    lastName: parts[parts.length - 1],
  };
}

export function buildVcfStringForContact(contact) {
  const vCard = vCardsJS();
  vCard.version = '3.0';
  vCard.uid = contact._id ? contact._id.toString() : '';

  const displayName = contact.fullName || contact.companyName || 'Contact';
  const nameParts = splitFullName(contact.fullName || '');
  vCard.firstName = nameParts.firstName || displayName;
  vCard.middleName = nameParts.middleName;
  vCard.lastName = nameParts.lastName;
  vCard.formattedName = displayName;

  if (contact.companyName) vCard.organization = contact.companyName;
  if (contact.designation) vCard.title = contact.designation;
  if (contact.industry) vCard.role = contact.industry;
  if (contact.website) vCard.workUrl = contact.website;

  const extraPhones = [];
  for (const phone of contact.phoneNumbers || []) {
    if (!phone?.number) continue;
    if (phone.type === 'mobile' && !vCard.cellPhone) {
      vCard.cellPhone = phone.number;
    } else if (phone.type === 'office' && !vCard.workPhone) {
      vCard.workPhone = phone.number;
    } else if (phone.type === 'fax' && !vCard.workFax) {
      vCard.workFax = phone.number;
    } else if (!vCard.homePhone && phone.type === 'unknown') {
      vCard.homePhone = phone.number;
    } else {
      extraPhones.push(phone);
    }
  }

  const emails = contact.emails || [];
  if (emails[0]) vCard.workEmail = emails[0];
  if (emails[1]) vCard.email = emails[1];

  const addr = contact.address || {};
  if (addr.street || addr.area || addr.city || addr.state || addr.country || addr.pinCode) {
    vCard.workAddress.street = [addr.street, addr.area].filter(Boolean).join(', ');
    vCard.workAddress.city = addr.city || '';
    vCard.workAddress.stateProvince = [addr.district, addr.state].filter(Boolean).join(', ');
    vCard.workAddress.postalCode = addr.pinCode || '';
    vCard.workAddress.countryRegion = addr.country || '';
  }

  if (contact.socialLinks?.linkedin) {
    vCard.socialUrls.linkedIn = contact.socialLinks.linkedin;
  }
  if (contact.socialLinks?.facebook) {
    vCard.socialUrls.facebook = contact.socialLinks.facebook;
  }

  const noteParts = [];
  if (contact.notes) noteParts.push(contact.notes);
  if (contact.qrCodeData) noteParts.push(`QR: ${contact.qrCodeData}`);
  if (contact.socialLinks?.instagram) {
    noteParts.push(`Instagram: ${contact.socialLinks.instagram}`);
  }
  if (contact.socialLinks?.other?.length) {
    noteParts.push(`Other Social: ${contact.socialLinks.other.join(', ')}`);
  }
  if (noteParts.length > 0) {
    vCard.note = noteParts.join(' | ');
  }

  let formatted = vCard.getFormattedString();

  // Inject any additional phones/emails beyond the primary slots before END:VCARD
  const extraLines = [];
  for (const p of extraPhones) {
    extraLines.push(`TEL;TYPE=VOICE:${p.number}`);
  }
  for (let i = 2; i < emails.length; i += 1) {
    extraLines.push(`EMAIL;TYPE=INTERNET:${emails[i]}`);
  }

  if (extraLines.length > 0) {
    formatted = formatted.replace(/END:VCARD\r?\n?$/, `${extraLines.join('\r\n')}\r\nEND:VCARD\r\n`);
  }

  return formatted;
}

export async function exportSingleContactVcf(contactId) {
  const contact = await Contact.findOne({ _id: contactId, isDeleted: false }).lean();
  if (!contact) {
    throw new ApiError(404, 'Contact not found');
  }
  const vcf = buildVcfStringForContact(contact);
  const safeSlug = (contact.fullName || contact.companyName || 'contact')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'contact';

  return { vcf, filename: `${safeSlug}.vcf` };
}

export async function exportContactsVcf({ contactIds = [], filters = {} } = {}) {
  const contacts = await fetchContactsForExport({ contactIds, filters });
  const vcf = contacts.map((c) => buildVcfStringForContact(c)).join('\r\n');
  return { vcf, count: contacts.length };
}
