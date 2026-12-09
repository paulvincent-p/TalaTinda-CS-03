import * as auth from '../services/auth.service.js';
import { id } from '../utils/validate.js';

// very small in-memory brute-force guard for login (20 failures per 15 minutes per IP)
const failures = new Map();
const recent = (ip) => (failures.get(ip) || []).filter((t) => Date.now() - t < 15 * 60000);

export function login(req, res) {
  const ip = req.ip;
  if (recent(ip).length >= 20) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  try {
    res.json(auth.login(req.app.locals.db, req.body.email, req.body.password));
  } catch (err) {
    if (err.status === 401) failures.set(ip, [...recent(ip), Date.now()]);
    throw err;
  }
}

export const register = (req, res) => res.status(201).json(auth.register(req.app.locals.db, req.body));

export function me(req, res) {
  const row = req.app.locals.db.prepare('SELECT name FROM stores WHERE id = ?').get(req.user.storeId);
  res.json({ user: { ...req.user, store_name: row?.name } });
}

export const listUsers = (req, res) => res.json(auth.listUsers(req.app.locals.db, req.user.storeId));
export const createHelper = (req, res) =>
  res.status(201).json(auth.createUser(req.app.locals.db, req.user.storeId, { ...req.body, role: 'helper' }));
export const updateUser = (req, res) =>
  res.json(auth.updateUser(req.app.locals.db, req.user.storeId, id(req.params.id), req.body, req.user.id));
