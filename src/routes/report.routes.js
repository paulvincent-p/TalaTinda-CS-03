import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import { requireRole } from '../middleware/role.js';
import * as c from '../controllers/report.controller.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();
router.use(auth);
router.get('/dashboard', c.dashboard); // owners get full figures, helpers a reduced version
router.get('/reports/daily', requireRole('owner'), c.daily);
router.get('/reports/monthly', requireRole('owner'), c.monthly);
router.get('/reports/inventory', requireRole('owner'), c.inventory);
router.get('/reports/credit', requireRole('owner'), c.credit);
router.get('/reports/export', requireRole('owner'), asyncHandler(c.exportReport));
export default router;
