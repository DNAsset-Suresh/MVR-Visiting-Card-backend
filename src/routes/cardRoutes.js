import express from 'express';
import {
  extractCard,
  getCard,
  getCardImage,
  getCards,
  removeCard,
  replaceCardImage,
  reprocessCard,
  uploadCards,
} from '../controllers/cardController.js';
import { requireAuth } from '../middleware/auth.js';
import { extractRateLimiter } from '../middleware/rateLimiter.js';
import { uploadMiddleware, validateFilesContent } from '../middleware/upload.js';

const router = express.Router();

router.use(requireAuth);

router.post(
  '/upload',
  uploadMiddleware.fields([
    { name: 'front', maxCount: 50 },
    { name: 'back', maxCount: 50 },
    { name: 'cards', maxCount: 100 },
  ]),
  validateFilesContent,
  uploadCards
);

router.get('/', getCards);
router.get('/:id', getCard);
router.get('/:id/image/:side', getCardImage);
router.put(
  '/:id/image/:side',
  uploadMiddleware.single('image'),
  validateFilesContent,
  replaceCardImage
);
router.post('/:id/extract', extractRateLimiter, extractCard);
router.post('/:id/reprocess', extractRateLimiter, reprocessCard);
router.delete('/:id', removeCard);

export default router;
