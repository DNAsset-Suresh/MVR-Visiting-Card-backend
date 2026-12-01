import express from 'express';
import {
  checkDuplicateContacts,
  checkDuplicatesSchema,
  createContactSchema,
  deleteContact,
  getContact,
  getContacts,
  getFilterOptions,
  postContact,
  postRestoreContact,
  putContact,
  updateContactSchema,
} from '../controllers/contactController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = express.Router();

router.use(requireAuth);

router.get('/', getContacts);
router.get('/filters', getFilterOptions);
router.post('/check-duplicates', validateBody(checkDuplicatesSchema), checkDuplicateContacts);
router.get('/:id', getContact);
router.post('/', validateBody(createContactSchema), postContact);
router.put('/:id', validateBody(updateContactSchema), putContact);
router.post('/:id/restore', postRestoreContact);
router.delete('/:id', deleteContact);

export default router;
