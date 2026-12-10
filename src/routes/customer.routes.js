import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import { requireRole } from '../middleware/role.js';
import * as c from '../controllers/customer.controller.js';

const router = Router();
router.use(auth);
router.get('/customers', c.list);
router.post('/customers', c.create);
router.get('/customers/:id', c.get);
router.put('/customers/:id', requireRole('owner'), c.update);
router.delete('/customers/:id', requireRole('owner'), c.remove);
router.get('/customers/:id/ledger', c.ledger);
router.post('/credits/payment', c.pay);
export default router;
