import { verifyToken, getUserForToken } from '../services/auth.service.js';

// Requires a valid login token. The user is loaded from the database on every request,
// so deactivated accounts lose access immediately.
export function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const data = token && verifyToken(token);
  if (!data) return res.status(401).json({ error: 'Authentication required' });
  const user = getUserForToken(req.app.locals.db, data.id);
  if (!user || !user.active) return res.status(401).json({ error: 'Account is not active' });
  req.user = { id: user.id, storeId: user.store_id, name: user.name, email: user.email, role: user.role };
  next();
}
