import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { seedInitialAdmin } from '../src/services/authService.js';
import { processCardExtraction } from '../src/services/cardService.js';
import { env } from '../src/config/env.js';
import {
  clearTestDatabase,
  createSampleJpegBuffer,
  createSamplePngBuffer,
  setupTestDatabase,
  teardownTestDatabase,
} from './setup.js';

describe('End-to-End Visiting Card Digitization Workflow', () => {
  const app = createApp();

  beforeAll(async () => {
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    await seedInitialAdmin();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it('completes full flow: login -> upload -> Gemini extract -> edit phone -> approve -> search -> view -> export xlsx/csv/vcf', async () => {
    const agent = request.agent(app);

    // 1. Admin login
    const loginRes = await agent.post('/api/auth/login').send({
      email: env.adminEmail,
      password: env.adminPassword,
    });
    expect(loginRes.status).toBe(200);

    // 2. Upload visiting card (front + back)
    const uploadRes = await agent
      .post('/api/cards/upload')
      .field('autoProcess', 'false')
      .field('mode', 'paired')
      .attach('front', createSamplePngBuffer(), {
        filename: 'card-front.png',
        contentType: 'image/png',
      })
      .attach('back', createSampleJpegBuffer(), {
        filename: 'card-back.jpg',
        contentType: 'image/jpeg',
      });
    expect(uploadRes.status).toBe(201);
    const cardId = uploadRes.body.data.cards[0]._id;

    // 3 & 4. Send images directly to Gemini (mocked @google/genai client for offline test)
    const mockGeminiClient = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: JSON.stringify({
            fullName: 'Neha Kulkarni',
            designation: 'VP Marketing',
            companyName: 'Horizon Digital',
            industry: 'Marketing',
            phoneNumbers: [{ number: '+91 98220 00001', type: 'mobile' }],
            emails: ['neha@horizondigital.in'],
            website: 'https://horizondigital.in',
            address: {
              street: '10 MG Road',
              area: 'Camp',
              city: 'Pune',
              district: 'Pune',
              state: 'Maharashtra',
              country: 'India',
              pinCode: '411001',
            },
            socialLinks: {
              linkedin: 'https://linkedin.com/in/nehakulkarni',
              facebook: '',
              instagram: '',
              other: [],
            },
            qrCodeData: '',
            uncertainFields: ['phoneNumbers'],
            notes: '',
          }),
        }),
      },
    };

    const processedCard = await processCardExtraction(cardId, {
      geminiClient: mockGeminiClient,
    });
    expect(processedCard.processingStatus).toBe('Needs Review');

    // 5. Display/fetch extracted details
    const cardRes = await agent.get(`/api/cards/${cardId}`);
    expect(cardRes.status).toBe(200);
    expect(cardRes.body.data.card.extractionResult.fullName).toBe('Neha Kulkarni');

    // 6 & 7 & 8. Edit phone number, approve contact, and save to MongoDB
    const approveRes = await agent.post('/api/contacts').send({
      ...cardRes.body.data.card.extractionResult,
      phoneNumbers: [{ number: '+91 98220 99999', type: 'mobile' }],
      cardId,
      verificationStatus: 'approved',
    });
    expect(approveRes.status).toBe(201);
    const contactId = approveRes.body.data.contact._id;
    expect(approveRes.body.data.contact.phoneNumbers[0].number).toBe('+91 98220 99999');

    // Dashboard stats reflect real DB counts
    const statsRes = await agent.get('/api/dashboard/stats');
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data.summary.totalVisitingCards).toBe(1);
    expect(statsRes.body.data.summary.totalContacts).toBe(1);
    expect(statsRes.body.data.summary.totalCompanies).toBe(1);

    // 9. Search the contact
    const searchRes = await agent.get('/api/contacts').query({ search: '98220 99999' });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.items).toHaveLength(1);

    // 10. View contact details
    const detailRes = await agent.get(`/api/contacts/${contactId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.contact.address.city).toBe('Pune');

    // 11, 12, 13. Export as Excel, CSV, and VCF
    const xlsxRes = await agent.get('/api/export/excel');
    expect(xlsxRes.status).toBe(200);
    const csvRes = await agent.get('/api/export/csv');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('+91 98220 99999');
    const vcfRes = await agent.get(`/api/export/vcf/${contactId}`);
    expect(vcfRes.status).toBe(200);
    expect(vcfRes.text).toContain('Neha Kulkarni');

    // Activity history recorded upload, extraction, approval, and exports
    const historyRes = await agent.get('/api/activity');
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.items.length).toBeGreaterThanOrEqual(4);
  });
});
