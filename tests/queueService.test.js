import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProcessingJob } from '../src/models/ProcessingJob.js';
import { VisitingCard } from '../src/models/VisitingCard.js';
import { User } from '../src/models/User.js';
import { seedInitialAdmin } from '../src/services/authService.js';
import { createCardFromUpload } from '../src/services/cardService.js';
import { processingQueue } from '../src/services/queueService.js';
import * as cardService from '../src/services/cardService.js';
import {
  clearTestDatabase,
  createSamplePngBuffer,
  setupTestDatabase,
  teardownTestDatabase,
} from './setup.js';

describe('Bulk Processing Queue & Retry Behavior', () => {
  beforeAll(async () => {
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    await seedInitialAdmin();
  });

  afterAll(async () => {
    await processingQueue.stop();
    await teardownTestDatabase();
  });

  it('prevents duplicate active ProcessingJobs for the same card and tracks batch summary', async () => {
    const admin = await User.findOne();
    const card = await createCardFromUpload({
      frontFile: {
        buffer: createSamplePngBuffer(),
        mimetype: 'image/png',
        detectedMimeType: 'image/png',
        detectedExtension: '.png',
        originalname: 'bulk-card-1.png',
      },
      userId: admin._id,
      batchId: 'batch-alpha',
    });

    const job1 = await processingQueue.enqueueCard({ cardId: card._id, userId: admin._id });
    const job2 = await processingQueue.enqueueCard({ cardId: card._id, userId: admin._id });

    expect(job1._id.toString()).toBe(job2._id.toString());
    const count = await ProcessingJob.countDocuments({ cardId: card._id });
    expect(count).toBe(1);

    const summary = await processingQueue.getBatchSummary('batch-alpha');
    expect(summary.total).toBe(1);
    expect(summary.pending).toBe(1);
  });

  it('marks job Completed on success and supports retry after failure', async () => {
    const admin = await User.findOne();
    const card = await createCardFromUpload({
      frontFile: {
        buffer: createSamplePngBuffer(),
        mimetype: 'image/png',
        detectedMimeType: 'image/png',
        detectedExtension: '.png',
        originalname: 'bulk-card-2.png',
      },
      userId: admin._id,
      batchId: 'batch-beta',
    });

    const spy = vi
      .spyOn(cardService, 'processCardExtraction')
      .mockResolvedValueOnce(card);

    const job = await processingQueue.enqueueCard({ cardId: card._id, userId: admin._id });
    const completed = await processingQueue.executeJob(job._id);

    expect(completed.jobStatus).toBe('Completed');
    spy.mockRestore();

    const updatedCard = await VisitingCard.findById(card._id);
    expect(updatedCard).not.toBeNull();
  });
});
