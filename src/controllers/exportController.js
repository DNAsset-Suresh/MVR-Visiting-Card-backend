import { z } from 'zod';
import {
  exportContactsCsv,
  exportContactsExcel,
  exportContactsVcf,
  exportSingleContactVcf,
} from '../services/exportService.js';
import { recordActivity } from '../services/activityService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

export const exportSelectedSchema = z.object({
  format: z.enum(['xlsx', 'csv', 'vcf']),
  contactIds: z.array(z.string()).optional().default([]),
  filters: z
    .object({
      search: z.string().optional(),
      city: z.string().optional(),
      company: z.string().optional(),
      industry: z.string().optional(),
      verificationStatus: z.string().optional(),
    })
    .optional()
    .default({}),
});

export const getExportExcel = asyncHandler(async (req, res) => {
  const { buffer, count } = await exportContactsExcel({ filters: req.query });
  await recordActivity({
    userId: req.user._id,
    action: 'EXPORT_GENERATED',
    entityType: 'Export',
    description: `Exported ${count} contact(s) to Excel (.xlsx)`,
    status: 'success',
  });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="visiting-card-contacts.xlsx"');
  return res.send(buffer);
});

export const getExportCsv = asyncHandler(async (req, res) => {
  const { csv, count } = await exportContactsCsv({ filters: req.query });
  await recordActivity({
    userId: req.user._id,
    action: 'EXPORT_GENERATED',
    entityType: 'Export',
    description: `Exported ${count} contact(s) to CSV (.csv)`,
    status: 'success',
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="visiting-card-contacts.csv"');
  return res.send(csv);
});

export const getExportVcfById = asyncHandler(async (req, res) => {
  const { vcf, filename } = await exportSingleContactVcf(req.params.id);
  await recordActivity({
    userId: req.user._id,
    action: 'EXPORT_GENERATED',
    entityType: 'Contact',
    entityId: req.params.id,
    description: `Exported contact VCF (${filename})`,
    status: 'success',
  });

  res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  return res.send(vcf);
});

export const postExportSelected = asyncHandler(async (req, res) => {
  const { format, contactIds, filters } = req.body;

  if (format === 'xlsx') {
    const { buffer, count } = await exportContactsExcel({ contactIds, filters });
    await recordActivity({
      userId: req.user._id,
      action: 'EXPORT_GENERATED',
      entityType: 'Export',
      description: `Exported ${count} selected/filtered contact(s) to Excel (.xlsx)`,
      status: 'success',
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="selected-contacts.xlsx"');
    return res.send(buffer);
  }

  if (format === 'csv') {
    const { csv, count } = await exportContactsCsv({ contactIds, filters });
    await recordActivity({
      userId: req.user._id,
      action: 'EXPORT_GENERATED',
      entityType: 'Export',
      description: `Exported ${count} selected/filtered contact(s) to CSV (.csv)`,
      status: 'success',
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="selected-contacts.csv"');
    return res.send(csv);
  }

  if (format === 'vcf') {
    const { vcf, count } = await exportContactsVcf({ contactIds, filters });
    await recordActivity({
      userId: req.user._id,
      action: 'EXPORT_GENERATED',
      entityType: 'Export',
      description: `Exported ${count} selected/filtered contact(s) to VCF (.vcf)`,
      status: 'success',
    });
    res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="selected-contacts.vcf"');
    return res.send(vcf);
  }

  throw new ApiError(400, 'Unsupported export format');
});
