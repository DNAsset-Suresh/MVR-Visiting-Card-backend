import express from 'express';
import {
  exportSelectedSchema,
  getExportCsv,
  getExportExcel,
  getExportVcfById,
  postExportSelected,
} from '../controllers/exportController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const router = express.Router();

router.use(requireAuth);

router.get('/excel', getExportExcel);
router.get('/csv', getExportCsv);
router.get('/vcf/:id', getExportVcfById);
router.post('/selected', validateBody(exportSelectedSchema), postExportSelected);

export default router;
