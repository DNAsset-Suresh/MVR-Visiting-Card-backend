import express from 'express';
import {
  getSettings,
  updateSettings,
  updateSettingsSchema,
} from '../controllers/settingsController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = express.Router();

router.use(requireAuth);
router.get('/', getSettings);
router.put('/', requireRole('admin'), validateBody(updateSettingsSchema), updateSettings);

export default router;
