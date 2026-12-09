import { Router } from 'express';
import authRoutes from './auth.routes.js';
import productRoutes from './product.routes.js';
import customerRoutes from './customer.routes.js';
import salesRoutes from './sales.routes.js';
import reportRoutes from './report.routes.js';
import paymentRoutes from './payment.routes.js';
import { notFound } from '../middleware/errorHandler.js';

const router = Router();
router.get('/health', (req, res) => res.json({ status: 'ok' }));
router.use(authRoutes);
router.use(paymentRoutes);
router.use(productRoutes);
router.use(customerRoutes);
router.use(salesRoutes);
router.use(reportRoutes);
router.use(notFound);
export default router;
