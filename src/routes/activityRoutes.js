import express from 'express';
import { getActivityHistory } from '../controllers/activityController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.use(requireAuth);
router.get('/', getActivityHistory);

export default router;
