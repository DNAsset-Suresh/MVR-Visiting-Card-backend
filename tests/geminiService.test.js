import { describe, expect, it, vi } from 'vitest';
import { extractCardWithGemini } from '../src/services/geminiService.js';
import { extractionResultSchema } from '../src/utils/extractionSchema.js';
import { createSamplePngBuffer } from './setup.js';

describe('Gemini Service & JSON Validation', () => {
  it('sends front and back images directly to @google/genai and validates structured JSON', async () => {
    const validExtraction = {
      fullName: 'Priya Nair',
      designation: 'Director of Engineering',
      companyName: 'CloudScale India Pvt Ltd',
      industry: 'Cloud Computing',
      phoneNumbers: [
        { number: '+91 98201 11223', type: 'mobile' },
        { number: '+91 22 4000 5000', type: 'office' },
      ],
      emails: ['priya@cloudscale.in'],
      website: 'https://cloudscale.in',
      address: {
        street: '42 Tech Park Road',
        area: 'Powai',
        city: 'Mumbai',
        district: 'Mumbai Suburban',
        state: 'Maharashtra',
        country: 'India',
        pinCode: '400076',
      },
      socialLinks: {
        linkedin: 'https://linkedin.com/in/priyanair',
        facebook: '',
        instagram: '',
        other: [],
      },
      qrCodeData: 'https://cloudscale.in/priya',
      uncertainFields: ['address.district'],
      notes: 'ISO 27001 certified',
    };

    const generateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify(validExtraction),
    });

    const mockClient = { models: { generateContent } };

    const result = await extractCardWithGemini({
      frontImage: { buffer: createSamplePngBuffer(), mimeType: 'image/png' },
      backImage: { buffer: createSamplePngBuffer(), mimeType: 'image/png' },
      clientOverride: mockClient,
      modelOverride: 'gemini-2.5-flash',
    });

    expect(generateContent).toHaveBeenCalledTimes(1);
    const callArg = generateContent.mock.calls[0][0];
    expect(callArg.model).toBe('gemini-2.5-flash');
    expect(callArg.config.responseMimeType).toBe('application/json');
    expect(callArg.contents[0].parts.some((p) => p.inlineData?.mimeType === 'image/png')).toBe(
      true
    );
    expect(result.extraction.fullName).toBe('Priya Nair');
    expect(result.extraction.phoneNumbers).toHaveLength(2);
    expect(result.extraction.uncertainFields).toContain('address.district');
  });

  it('normalizes phone types and strips empty entries via Zod schema', () => {
    const parsed = extractionResultSchema.parse({
      fullName: '  Rohan Mehta ',
      phoneNumbers: [
        { number: ' +91 99999 00000 ', type: 'cell' },
        { number: '', type: 'mobile' },
      ],
      emails: ['rohan@example.com', ''],
    });
    expect(parsed.fullName).toBe('Rohan Mehta');
    expect(parsed.phoneNumbers).toEqual([{ number: '+91 99999 00000', type: 'mobile' }]);
    expect(parsed.emails).toEqual(['rohan@example.com']);
  });

  it('rejects malformed JSON safely with GEMINI_INVALID_JSON', async () => {
    const mockClient = {
      models: {
        generateContent: vi.fn().mockResolvedValue({ text: '{ not valid json' }),
      },
    };

    await expect(
      extractCardWithGemini({
        frontImage: { buffer: createSamplePngBuffer(), mimeType: 'image/png' },
        clientOverride: mockClient,
      })
    ).rejects.toMatchObject({
      code: 'GEMINI_INVALID_JSON',
      statusCode: 502,
    });
  });

  it('rejects empty extractions with GEMINI_EMPTY_EXTRACTION', async () => {
    const emptyJson = {
      fullName: '',
      designation: '',
      companyName: '',
      industry: '',
      phoneNumbers: [],
      emails: [],
      website: '',
      address: { street: '', area: '', city: '', district: '', state: '', country: '', pinCode: '' },
      socialLinks: { linkedin: '', facebook: '', instagram: '', other: [] },
      qrCodeData: '',
      uncertainFields: [],
      notes: '',
    };

    const mockClient = {
      models: {
        generateContent: vi.fn().mockResolvedValue({ text: JSON.stringify(emptyJson) }),
      },
    };

    await expect(
      extractCardWithGemini({
        frontImage: { buffer: createSamplePngBuffer(), mimeType: 'image/png' },
        clientOverride: mockClient,
      })
    ).rejects.toMatchObject({
      code: 'GEMINI_EMPTY_EXTRACTION',
      statusCode: 422,
    });
  });

  it('classifies rate limit (429) and invalid API key (401) errors properly', async () => {
    const rateLimitedClient = {
      models: {
        generateContent: vi.fn().mockRejectedValue({ status: 429, message: 'RESOURCE_EXHAUSTED' }),
      },
    };
    await expect(
      extractCardWithGemini({
        frontImage: { buffer: createSamplePngBuffer(), mimeType: 'image/png' },
        clientOverride: rateLimitedClient,
      })
    ).rejects.toMatchObject({ code: 'GEMINI_RATE_LIMIT', statusCode: 429 });

    const invalidKeyClient = {
      models: {
        generateContent: vi.fn().mockRejectedValue({ status: 401, message: 'API_KEY_INVALID' }),
      },
    };
    await expect(
      extractCardWithGemini({
        frontImage: { buffer: createSamplePngBuffer(), mimeType: 'image/png' },
        clientOverride: invalidKeyClient,
      })
    ).rejects.toMatchObject({ code: 'GEMINI_INVALID_API_KEY', statusCode: 502 });

    const unavailableClient = {
      models: {
        generateContent: vi.fn().mockRejectedValue({ status: 503, message: 'UNAVAILABLE high demand' }),
      },
    };
    await expect(
      extractCardWithGemini({
        frontImage: { buffer: createSamplePngBuffer(), mimeType: 'image/png' },
        clientOverride: unavailableClient,
      })
    ).rejects.toMatchObject({ code: 'GEMINI_SERVICE_UNAVAILABLE', statusCode: 503 });
  });

  it('falls back to secondary Gemini model when primary model returns 503 UNAVAILABLE', async () => {
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce({ status: 503, message: 'UNAVAILABLE' })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          fullName: 'Sabarigirinathan VR',
          designation: 'Sales Head',
          companyName: 'NexProp',
          industry: '',
          phoneNumbers: [{ number: '+91 95911 18983', type: 'mobile' }],
          emails: ['sabari@nexvista.com'],
          website: 'www.nexprop.ai',
          address: {
            street: '',
            area: '',
            city: 'Chennai',
            district: '',
            state: '',
            country: '',
            pinCode: '',
          },
          socialLinks: { linkedin: '', facebook: '', instagram: '', other: [] },
          qrCodeData: '',
          uncertainFields: [],
          notes: '',
        }),
      });

    const result = await extractCardWithGemini({
      frontImage: { buffer: createSamplePngBuffer(), mimeType: 'image/png' },
      clientOverride: { models: { generateContent } },
      modelOverride: 'gemini-3.8-flash',
      fallbackModelsOverride: ['gemini-3.7-flash'],
    });

    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(result.modelUsed).toBe('gemini-3.7-flash');
    expect(result.extraction.fullName).toBe('Sabarigirinathan VR');
  });
});
