import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { ProcessingJob } from '../models/ProcessingJob.js';
import { VisitingCard } from '../models/VisitingCard.js';
import { processCardExtraction } from './cardService.js';

class ProcessingQueueManager {
  constructor() {
    this.isRunning = false;
    this.activeCount = 0;
    this.timer = null;
    this.lastRequestTimestamps = [];
    this.redisConnection = null;
    this.bullQueue = null;
    this.bullWorker = null;
  }

  async start() {
    if (this.isRunning) return;
    this.isRunning = true;

    // Recover jobs interrupted by previous server shutdown/crash
    await ProcessingJob.updateMany(
      { jobStatus: 'Processing' },
      { $set: { jobStatus: 'Pending', lockedAt: null } }
    );

    await VisitingCard.updateMany(
      { processingStatus: 'Processing', isDeleted: false },
      { $set: { processingStatus: 'Pending' } }
    );

    if (env.redisUrl) {
      try {
        this.redisConnection = new IORedis(env.redisUrl, { maxRetriesPerRequest: null });
        this.bullQueue = new Queue('visiting-card-extraction', {
          connection: this.redisConnection,
        });
        this.bullWorker = new Worker(
          'visiting-card-extraction',
          async (job) => {
            await this.executeJob(job.data.jobId);
          },
          {
            connection: this.redisConnection,
            concurrency: env.queueConcurrency,
            limiter: {
              max: env.geminiRpmLimit,
              duration: 60000,
            },
          }
        );
        logger.info('BullMQ Redis queue initialized');
        return;
      } catch (err) {
        logger.warn('Redis/BullMQ unavailable, falling back to MongoDB worker queue', {
          error: err.message,
        });
      }
    }

    this.timer = setInterval(() => {
      this.drainPendingJobs().catch((err) => {
        logger.error('Queue drain error', { error: err.message });
      });
    }, 1000);
    this.timer.unref?.();
    logger.info('MongoDB persistent ProcessingJob worker started');
  }

  async stop() {
    this.isRunning = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.bullWorker) {
      await this.bullWorker.close();
      this.bullWorker = null;
    }
    if (this.bullQueue) {
      await this.bullQueue.close();
      this.bullQueue = null;
    }
    if (this.redisConnection) {
      await this.redisConnection.quit();
      this.redisConnection = null;
    }
  }

  canAcquireRateToken() {
    const now = Date.now();
    const oneMinuteAgo = now - 60000;
    this.lastRequestTimestamps = this.lastRequestTimestamps.filter((ts) => ts > oneMinuteAgo);
    if (this.lastRequestTimestamps.length >= env.geminiRpmLimit) {
      return false;
    }
    this.lastRequestTimestamps.push(now);
    return true;
  }

  async enqueueCard({ cardId, userId }) {
    // Prevent duplicate pending or active processing jobs for the same card
    const existingActive = await ProcessingJob.findOne({
      cardId,
      jobStatus: { $in: ['Pending', 'Processing'] },
    });

    if (existingActive) {
      return existingActive;
    }

    await VisitingCard.findByIdAndUpdate(cardId, {
      $set: { processingStatus: 'Pending', errorMessage: '' },
    });

    const job = await ProcessingJob.create({
      cardId,
      jobStatus: 'Pending',
      createdBy: userId,
    });

    if (this.bullQueue) {
      await this.bullQueue.add(
        'extract-card',
        { jobId: job._id.toString(), cardId: cardId.toString() },
        { jobId: `card-${cardId}-${job._id}` }
      );
    } else if (this.isRunning) {
      setImmediate(() => {
        this.drainPendingJobs().catch(() => {});
      });
    }

    return job;
  }

  async drainPendingJobs() {
    if (!this.isRunning) return;

    while (this.activeCount < env.queueConcurrency) {
      if (!this.canAcquireRateToken()) {
        break;
      }

      const now = new Date();
      const job = await ProcessingJob.findOneAndUpdate(
        {
          jobStatus: 'Pending',
          $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }],
        },
        {
          $set: {
            jobStatus: 'Processing',
            startedAt: now,
            lockedAt: now,
            nextRetryAt: null,
          },
        },
        { sort: { createdAt: 1 }, new: true }
      );

      if (!job) {
        break;
      }

      this.activeCount += 1;
      this.executeJob(job._id)
        .catch(() => {})
        .finally(() => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          if (this.isRunning) {
            setImmediate(() => {
              this.drainPendingJobs().catch(() => {});
            });
          }
        });
    }
  }

  async executeJob(jobId) {
    const job = await ProcessingJob.findById(jobId);
    if (!job) return null;

    if (job.jobStatus === 'Pending') {
      job.jobStatus = 'Processing';
      job.startedAt = new Date();
      job.lockedAt = new Date();
      await job.save();
    }

    try {
      await processCardExtraction(job.cardId, { userId: job.createdBy });
      job.jobStatus = 'Completed';
      job.completedAt = new Date();
      job.errorMessage = '';
      job.lockedAt = null;
      await job.save();
      return job;
    } catch (err) {
      job.retryCount += 1;
      job.errorMessage = err.message || 'Processing failed';
      job.lockedAt = null;

      const isTransient =
        err.code === 'GEMINI_RATE_LIMIT' ||
        err.code === 'GEMINI_SERVICE_UNAVAILABLE' ||
        err.code === 'GEMINI_TIMEOUT' ||
        err.code === 'GEMINI_NETWORK_ERROR';

      if (isTransient && job.retryCount < job.maxRetries) {
        job.jobStatus = 'Pending';
        job.nextRetryAt = new Date(Date.now() + job.retryCount * 4000);
        await VisitingCard.findByIdAndUpdate(job.cardId, {
          $set: {
            processingStatus: 'Pending',
            errorMessage: `Retrying (${job.retryCount}/${job.maxRetries}): ${job.errorMessage}`,
          },
        });
      } else {
        job.jobStatus = 'Failed';
        job.nextRetryAt = null;
        job.completedAt = new Date();
      }
      await job.save();
      return job;
    }
  }

  async getBatchSummary(batchId = '') {
    const match = batchId ? { batchId, isDeleted: false } : { isDeleted: false };
    const counts = await VisitingCard.aggregate([
      { $match: match },
      { $group: { _id: '$processingStatus', count: { $sum: 1 } } },
    ]);

    const summary = {
      total: 0,
      uploaded: 0,
      pending: 0,
      processing: 0,
      completed: 0,
      needsReview: 0,
      approved: 0,
      failed: 0,
    };

    for (const row of counts) {
      summary.total += row.count;
      if (row._id === 'Uploaded') summary.uploaded = row.count;
      if (row._id === 'Pending') summary.pending = row.count;
      if (row._id === 'Processing') summary.processing = row.count;
      if (row._id === 'Extraction Completed') summary.completed = row.count;
      if (row._id === 'Needs Review') summary.needsReview = row.count;
      if (row._id === 'Approved') summary.approved = row.count;
      if (row._id === 'Failed') summary.failed = row.count;
    }

    return summary;
  }
}

export const processingQueue = new ProcessingQueueManager();
