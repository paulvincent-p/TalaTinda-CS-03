import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import { requireRole } from '../middleware/role.js';
import * as c from '../controllers/product.controller.js';

const router = Router();
router.use(auth);
router.get('/categories', c.listCategories);
router.post('/categories', requireRole('owner'), c.createCategory);
router.get('/lookup/barcode/:code', c.lookup);
router.get('/products', c.list);
router.get('/products/:id', c.get);
router.post('/products', requireRole('owner'), c.create);
router.put('/products/:id', requireRole('owner'), c.update);
router.delete('/products/:id', requireRole('owner'), c.remove);
router.post('/products/:id/stock', requireRole('owner'), c.adjust);
router.get('/stock-movements', requireRole('owner'), c.movements);
export default router;
