import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { seedInitialAdmin } from '../src/services/authService.js';
import { User } from '../src/models/User.js';
import { sanitizeMeta } from '../src/config/logger.js';
import { env } from '../src/config/env.js';
import {
  clearTestDatabase,
  createSamplePngBuffer,
  setupTestDatabase,
  teardownTestDatabase,
} from './setup.js';

describe('Authentication, Authorization & File Security', () => {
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

  it('blocks unauthenticated access to private APIs', async () => {
    const res = await request(app).get('/api/contacts');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('authenticates admin with HttpOnly cookie and returns profile via /api/auth/me', async () => {
    const agent = request.agent(app);

    const loginRes = await agent.post('/api/auth/login').send({
      email: env.adminEmail,
      password: env.adminPassword,
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.email).toBe(env.adminEmail.toLowerCase());
    expect(loginRes.headers['set-cookie']?.[0]).toMatch(/HttpOnly/i);

    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.role).toBe('admin');
  });

  it('rejects invalid login credentials', async () => {
    const res = await request(app).post('/api/auth/login').send({
      email: env.adminEmail,
      password: 'WrongPassword999',
    });
    expect(res.status).toBe(401);
  });

  it('disables multi-user registration, blocks non-admin users, and exposes public stats', async () => {
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Maya Lin',
      email: 'maya@example.com',
      password: 'StrongPassword123!',
    });
    expect(regRes.status).toBe(404);

    // Even if a non-admin user exists in DB, login is rejected
    await User.create({
      name: 'Regular User',
      email: 'regular@example.com',
      passwordHash: '$2a$12$invalidhashplaceholderonlyforrolecheck000000000000000',
      role: 'user',
      isActive: true,
    });
    const userLoginRes = await request(app).post('/api/auth/login').send({
      email: 'regular@example.com',
      password: 'AnyPassword123!',
    });
    expect(userLoginRes.status).toBe(403);

    const statsRes = await request(app).get('/api/public/stats');
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data).toHaveProperty('totalCompanies');
    expect(statsRes.body.data).toHaveProperty('totalCardsProcessed');
  });

  it('rejects spoofed image files whose magic bytes do not match allowed formats', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({
      email: env.adminEmail,
      password: env.adminPassword,
    });

    const fakeJpg = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');
    const res = await agent
      .post('/api/cards/upload')
      .field('autoProcess', 'false')
      .attach('cards', fakeJpg, { filename: 'malicious.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/does not match a valid/i);
  });

  it('accepts valid PNG image upload and prevents unauthorized image access', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({
      email: env.adminEmail,
      password: env.adminPassword,
    });

    const uploadRes = await agent
      .post('/api/cards/upload')
      .field('autoProcess', 'false')
      .attach('cards', createSamplePngBuffer(), {
        filename: 'card.png',
        contentType: 'image/png',
      });

    expect(uploadRes.status).toBe(201);
    const cardId = uploadRes.body.data.cards[0]._id;

    // Unauthenticated request to image endpoint must fail
    const unauthImg = await request(app).get(`/api/cards/${cardId}/image/front`);
    expect(unauthImg.status).toBe(401);

    // Authenticated request succeeds
    const authImg = await agent.get(`/api/cards/${cardId}/image/front`);
    expect(authImg.status).toBe(200);
    expect(authImg.headers['content-type']).toMatch(/image\/png/);
  });

  it('redacts sensitive fields from logs and metadata', () => {
    const sanitized = sanitizeMeta({
      apiKey: 'AIzaSyFakeSecretKey',
      password: 'secret-password',
      nested: { token: 'jwt-value', safe: 'ok' },
    });
    expect(sanitized.apiKey).toBe('[REDACTED]');
    expect(sanitized.password).toBe('[REDACTED]');
    expect(sanitized.nested.token).toBe('[REDACTED]');
    expect(sanitized.nested.safe).toBe('ok');
  });
});
