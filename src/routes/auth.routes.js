import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import { requireRole } from '../middleware/role.js';
import * as c from '../controllers/auth.controller.js';

const router = Router();
router.post('/auth/login', c.login);
router.post('/auth/register', c.register);
router.get('/auth/me', auth, c.me);
router.get('/users', auth, requireRole('owner'), c.listUsers);
router.post('/users', auth, requireRole('owner'), c.createHelper);
router.put('/users/:id', auth, requireRole('owner'), c.updateUser);
export default router;
