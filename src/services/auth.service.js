import crypto from 'node:crypto';
import { HttpError } from '../utils/errors.js';
import { str, email as checkEmail, password as checkPassword } from '../utils/validate.js';
import { now } from '../utils/time.js';
import { transaction } from '../db/database.js';
import { config } from '../config/index.js';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const [alg, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

const sign = (payload) => crypto.createHmac('sha256', config.authSecret).update(payload).digest('base64url');

export function signToken(user, ttlHours = 12) {
  const payload = Buffer.from(JSON.stringify({ id: user.id, exp: Date.now() + ttlHours * 3600000 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifyToken(token) {
  const [payload, sig] = String(token).split('.');
  if (!payload || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

export const publicUser = (u) => ({
  id: u.id, store_id: u.store_id, store_name: u.store_name, name: u.name, email: u.email, role: u.role, active: !!u.active,
});

const withStore = (db, id) => db.prepare(`SELECT u.*, s.name AS store_name FROM users u JOIN stores s ON s.id = u.store_id WHERE u.id = ?`).get(id);

export function login(db, emailInput, passwordInput) {
  const user = db.prepare(`SELECT u.*, s.name AS store_name FROM users u JOIN stores s ON s.id = u.store_id
                           WHERE lower(u.email) = lower(?)`).get(String(emailInput || '').trim());
  if (!user || !user.active || !verifyPassword(String(passwordInput || ''), user.password_hash)) {
    throw new HttpError(401, 'Invalid email or password');
  }
  return { token: signToken(user), user: publicUser(user) };
}

const DEFAULT_CATEGORIES = ['Canned Goods', 'Noodles', 'Drinks', 'Snacks', 'Toiletries', 'Condiments', 'Rice & Grains'];

// Creates a store, its first owner account and a few starter categories in one transaction.
export function register(db, { storeName, name, email, password }) {
  const store = str(storeName, 'Store name', { max: 80 });
  const ownerName = str(name, 'Your name');
  const mail = checkEmail(email);
  checkPassword(password);
  if (db.prepare('SELECT 1 FROM users WHERE lower(email) = ?').get(mail)) throw new HttpError(409, 'Email is already used');
  const user = transaction(db, () => {
    const s = db.prepare('INSERT INTO stores (name, created_at) VALUES (?, ?)').run(store, now());
    const storeId = Number(s.lastInsertRowid);
    const u = db.prepare('INSERT INTO users (store_id, name, email, password_hash, role, active, created_at) VALUES (?,?,?,?,?,1,?)')
      .run(storeId, ownerName, mail, hashPassword(password), 'owner', now());
    for (const c of DEFAULT_CATEGORIES) db.prepare('INSERT INTO categories (store_id, name) VALUES (?, ?)').run(storeId, c);
    return withStore(db, Number(u.lastInsertRowid));
  });
  return { token: signToken(user), user: publicUser(user) };
}

export function createUser(db, storeId, { name, email, password, role }) {
  const cleanName = str(name, 'Name');
  const mail = checkEmail(email);
  if (!['owner', 'helper'].includes(role)) throw new HttpError(400, 'Role must be owner or helper');
  checkPassword(password);
  if (db.prepare('SELECT 1 FROM users WHERE lower(email) = ?').get(mail)) throw new HttpError(409, 'Email is already used');
  const info = db.prepare('INSERT INTO users (store_id, name, email, password_hash, role, active, created_at) VALUES (?,?,?,?,?,1,?)')
    .run(storeId, cleanName, mail, hashPassword(password), role, now());
  return publicUser(withStore(db, Number(info.lastInsertRowid)));
}

export function listUsers(db, storeId) {
  return db.prepare('SELECT id, name, email, role, active, created_at FROM users WHERE store_id = ? ORDER BY role, name').all(storeId)
    .map((u) => ({ ...u, active: !!u.active }));
}

export function updateUser(db, storeId, id, body, actingUserId) {
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND store_id = ?').get(id, storeId);
  if (!user) throw new HttpError(404, 'User not found');
  const name = body.name !== undefined ? str(body.name, 'Name') : user.name;
  let active = user.active;
  if (body.active !== undefined) {
    active = body.active ? 1 : 0;
    if (!active && id === actingUserId) throw new HttpError(400, 'You cannot deactivate your own account');
  }
  let hash = user.password_hash;
  if (body.password) { checkPassword(body.password); hash = hashPassword(body.password); }
  db.prepare('UPDATE users SET name = ?, active = ?, password_hash = ? WHERE id = ?').run(name, active, hash, id);
  return publicUser(withStore(db, id));
}

export function getUserForToken(db, id) {
  return db.prepare('SELECT id, store_id, name, email, role, active FROM users WHERE id = ?').get(id);
}
