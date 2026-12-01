import express from 'express';
import { dashboardStats, recentContacts } from '../controllers/dashboardController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.use(requireAuth);
router.get('/stats', dashboardStats);
router.get('/recent-contacts', recentContacts);

export default router;
