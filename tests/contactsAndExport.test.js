import request from 'supertest';
import * as XLSX from 'xlsx';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { seedInitialAdmin } from '../src/services/authService.js';
import { env } from '../src/config/env.js';
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from './setup.js';

describe('Contacts CRUD, Duplicate Detection, Search & Export', () => {
  const app = createApp();
  let agent;

  beforeAll(async () => {
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    await seedInitialAdmin();
    agent = request.agent(app);
    await agent.post('/api/auth/login').send({
      email: env.adminEmail,
      password: env.adminPassword,
    });
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it('requires at least one identifier and allows partial contacts', async () => {
    const emptyRes = await agent.post('/api/contacts').send({ notes: 'Only notes' });
    expect(emptyRes.status).toBe(400);

    const partialRes = await agent.post('/api/contacts').send({
      fullName: 'Anita Desai',
      phoneNumbers: [{ number: '+91 98111 22334', type: 'mobile' }],
    });
    expect(partialRes.status).toBe(201);
    expect(partialRes.body.data.contact.fullName).toBe('Anita Desai');
  });

  it('detects duplicates by phone, email, or name+company and supports forceCreate', async () => {
    const first = await agent.post('/api/contacts').send({
      fullName: 'Vikram Patel',
      companyName: 'Apex Logistics',
      phoneNumbers: [{ number: '+91 98765 43210', type: 'mobile' }],
      emails: ['vikram@apex.com'],
    });
    expect(first.status).toBe(201);

    const duplicateAttempt = await agent.post('/api/contacts').send({
      fullName: 'Vikram P.',
      companyName: 'Apex Logistics',
      phoneNumbers: [{ number: '+91-98765-43210', type: 'office' }],
    });
    expect(duplicateAttempt.status).toBe(409);
    expect(duplicateAttempt.body.code).toBe('DUPLICATE_CONTACT_DETECTED');
    expect(duplicateAttempt.body.details.duplicates).toHaveLength(1);

    const forced = await agent.post('/api/contacts').send({
      fullName: 'Vikram Patel',
      companyName: 'Apex Logistics',
      phoneNumbers: [{ number: '+91 98765 43210', type: 'mobile' }],
      forceCreate: true,
    });
    expect(forced.status).toBe(201);
  });

  it('supports search, city/company/industry filters, pagination, and soft delete', async () => {
    await agent.post('/api/contacts').send({
      fullName: 'Kiran Rao',
      companyName: 'FinTech Labs',
      industry: 'Finance',
      address: { city: 'Bengaluru' },
      emails: ['kiran@fintechlabs.io'],
      forceCreate: true,
    });
    const second = await agent.post('/api/contacts').send({
      fullName: 'Meera Kapoor',
      companyName: 'MediCare Plus',
      industry: 'Healthcare',
      address: { city: 'Delhi' },
      phoneNumbers: [{ number: '+91 91234 56789', type: 'mobile' }],
      forceCreate: true,
    });

    const searchRes = await agent.get('/api/contacts').query({ search: 'kiran' });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.items).toHaveLength(1);
    expect(searchRes.body.data.items[0].fullName).toBe('Kiran Rao');

    const filterRes = await agent.get('/api/contacts').query({ city: 'Delhi', industry: 'Healthcare' });
    expect(filterRes.status).toBe(200);
    expect(filterRes.body.data.items).toHaveLength(1);
    expect(filterRes.body.data.items[0].fullName).toBe('Meera Kapoor');

    const idToDelete = second.body.data.contact._id;
    const delRes = await agent.delete(`/api/contacts/${idToDelete}`);
    expect(delRes.status).toBe(200);

    const afterDelete = await agent.get('/api/contacts');
    expect(afterDelete.body.data.items).toHaveLength(1);
  });

  it('exports contacts accurately to Excel (.xlsx), CSV (.csv), and VCF (.vcf)', async () => {
    const created = await agent.post('/api/contacts').send({
      fullName: 'Suresh Iyer',
      designation: 'Managing Director',
      companyName: 'Iyer Exports',
      industry: 'Manufacturing',
      phoneNumbers: [
        { number: '+91 98400 12345', type: 'mobile' },
        { number: '+91 44 2800 1122', type: 'office' },
      ],
      emails: ['suresh@iyerexports.com'],
      website: 'https://iyerexports.com',
      address: { city: 'Chennai', state: 'Tamil Nadu', country: 'India', pinCode: '600001' },
    });
    const contactId = created.body.data.contact._id;

    // Excel export
    const excelRes = await agent
      .get('/api/export/excel')
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(excelRes.status).toBe(200);
    const wb = XLSX.read(excelRes.body, { type: 'buffer' });
    const sheetRows = XLSX.utils.sheet_to_json(wb.Sheets.Contacts);
    expect(sheetRows).toHaveLength(1);
    expect(sheetRows[0]['Full Name']).toBe('Suresh Iyer');
    expect(sheetRows[0]['Company Name']).toBe('Iyer Exports');

    // CSV export
    const csvRes = await agent.get('/api/export/csv');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('Suresh Iyer');
    expect(csvRes.text).toContain('suresh@iyerexports.com');

    // Individual VCF export
    const vcfRes = await agent.get(`/api/export/vcf/${contactId}`);
    expect(vcfRes.status).toBe(200);
    expect(vcfRes.text).toContain('BEGIN:VCARD');
    expect(vcfRes.text).toContain('FN:Suresh Iyer');
    expect(vcfRes.text).toContain('ORG:Iyer Exports');
    expect(vcfRes.text).toContain('END:VCARD');

    // Selected export
    const selectedRes = await agent.post('/api/export/selected').send({
      format: 'vcf',
      contactIds: [contactId],
    });
    expect(selectedRes.status).toBe(200);
    expect(selectedRes.text).toContain('Suresh Iyer');
  });
});
