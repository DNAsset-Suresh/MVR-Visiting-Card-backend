import { GoogleGenAI, Type } from '@google/genai';
import { env } from './env.js';

export const VISITING_CARD_SYSTEM_INSTRUCTION = `You are a professional business card information extraction assistant.

Analyze the provided visiting card image carefully.

Read all visible text and identify the contact information.

Extract the following information:

1. Full name
2. Designation
3. Company name
4. Industry
5. Mobile numbers
6. Office numbers
7. Alternative phone numbers
8. Email addresses
9. Website
10. Street address
11. Area
12. City
13. District
14. State
15. Country
16. PIN code
17. LinkedIn
18. Facebook
19. Instagram
20. Other social media links
21. QR code information, where readable

Rules:

- Never invent missing information.
- Never guess phone numbers or email addresses.
- Preserve all readable phone numbers.
- Preserve country codes.
- Preserve multiple email addresses.
- Do not confuse personal names with company names.
- Do not assume a phone number is a mobile number unless the card identifies it.
- Do not infer missing address details.
- Preserve the original spelling of names and companies as much as possible.
- Use empty strings for missing single-value fields.
- Use empty arrays for missing multiple-value fields.
- Identify unclear or uncertain information.
- If a field is unreadable, leave it blank and mark it for manual review.
- Return only valid structured JSON matching the requested schema.`;

export const VISITING_CARD_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    fullName: { type: Type.STRING },
    designation: { type: Type.STRING },
    companyName: { type: Type.STRING },
    industry: { type: Type.STRING },
    phoneNumbers: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          number: { type: Type.STRING },
          type: {
            type: Type.STRING,
            enum: ['mobile', 'office', 'alternative', 'fax', 'unknown'],
          },
        },
        required: ['number', 'type'],
      },
    },
    emails: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    website: { type: Type.STRING },
    address: {
      type: Type.OBJECT,
      properties: {
        street: { type: Type.STRING },
        area: { type: Type.STRING },
        city: { type: Type.STRING },
        district: { type: Type.STRING },
        state: { type: Type.STRING },
        country: { type: Type.STRING },
        pinCode: { type: Type.STRING },
      },
      required: ['street', 'area', 'city', 'district', 'state', 'country', 'pinCode'],
    },
    socialLinks: {
      type: Type.OBJECT,
      properties: {
        linkedin: { type: Type.STRING },
        facebook: { type: Type.STRING },
        instagram: { type: Type.STRING },
        other: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['linkedin', 'facebook', 'instagram', 'other'],
    },
    qrCodeData: { type: Type.STRING },
    uncertainFields: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    notes: { type: Type.STRING },
  },
  required: [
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
    'uncertainFields',
    'notes',
  ],
};

let runtimeGeminiConfig = {
  model: env.geminiModel,
};

export function getGeminiConfig() {
  return {
    apiKeyConfigured: Boolean(env.geminiApiKey && env.geminiApiKey.trim().length > 0),
    model: runtimeGeminiConfig.model || env.geminiModel,
    fallbackModels: env.geminiFallbackModels || [],
  };
}

export function setGeminiRuntimeModel(model) {
  if (model && typeof model === 'string' && model.trim()) {
    runtimeGeminiConfig.model = model.trim();
  }
}

export function createGeminiClient(apiKey = env.geminiApiKey) {
  if (!apiKey || !apiKey.trim()) {
    return null;
  }
  return new GoogleGenAI({ apiKey: apiKey.trim() });
}
