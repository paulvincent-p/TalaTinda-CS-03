import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import * as c from '../controllers/payment.controller.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();
// Public: called by the payment provider / the simulated checkout page (protected by a secret token or an unguessable reference)
router.post('/payments/webhook/xendit', c.webhook);
router.get('/payments/simulated/:ref', c.simulatedInfo);
router.post('/payments/simulated/:ref/pay', c.simulatedPay);
// Logged-in users
router.get('/payments/mode', auth, c.mode);
router.post('/payments', auth, asyncHandler(c.create));
router.post('/payments/sales', auth, asyncHandler(c.createSale));
export default router;
