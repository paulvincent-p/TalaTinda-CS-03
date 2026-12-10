import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import * as c from '../controllers/sales.controller.js';

const router = Router();
router.use(auth);
router.post('/sales', c.create);
router.get('/sales', c.list);
router.get('/sales/:id', c.get);
export default router;
