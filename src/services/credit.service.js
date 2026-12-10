import { HttpError } from '../utils/errors.js';
import { str, num } from '../utils/validate.js';
import { now } from '../utils/time.js';
import { transaction } from '../db/database.js';
import { round2 } from './calc.js';

const BALANCE_SQL = `COALESCE((SELECT SUM(CASE type WHEN 'charge' THEN amount ELSE -amount END)
                      FROM credit_transactions WHERE customer_id = c.id), 0)`;

// Outstanding balance = total credit charges - total payments (always derived, never stored)
export function getBalance(db, storeId, customerId) {
  const r = db.prepare(`SELECT COALESCE(SUM(CASE type WHEN 'charge' THEN amount ELSE -amount END), 0) AS b
                        FROM credit_transactions WHERE customer_id = ? AND store_id = ?`).get(customerId, storeId);
  return round2(r.b);
}

export function listCustomers(db, storeId, { search, includeArchived = false } = {}) {
  let sql = `SELECT c.*, ${BALANCE_SQL} AS balance FROM customers c WHERE c.store_id = ?`;
  const params = [storeId];
  if (!includeArchived) sql += ' AND c.archived = 0';
  if (search) { sql += ' AND (c.name LIKE ? OR c.phone LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }
  sql += ' ORDER BY c.name COLLATE NOCASE';
  return db.prepare(sql).all(...params).map((c) => ({ ...c, archived: !!c.archived, balance: round2(c.balance) }));
}

export function getCustomer(db, storeId, id) {
  const c = db.prepare(`SELECT c.*, ${BALANCE_SQL} AS balance FROM customers c WHERE c.id = ? AND c.store_id = ?`).get(id, storeId);
  if (!c) throw new HttpError(404, 'Customer not found');
  return { ...c, archived: !!c.archived, balance: round2(c.balance) };
}

export function createCustomer(db, storeId, body) {
  const name = str(body.name, 'Customer name');
  const phone = str(body.phone, 'Phone', { required: false, max: 30 });
  const address = str(body.address, 'Address', { required: false, max: 200 });
  const info = db.prepare('INSERT INTO customers (store_id, name, phone, address, created_at) VALUES (?,?,?,?,?)').run(storeId, name, phone, address, now());
  return getCustomer(db, storeId, Number(info.lastInsertRowid));
}

export function updateCustomer(db, storeId, id, body) {
  const cur = getCustomer(db, storeId, id);
  const name = body.name !== undefined ? str(body.name, 'Customer name') : cur.name;
  const phone = body.phone !== undefined ? str(body.phone, 'Phone', { required: false, max: 30 }) : cur.phone;
  const address = body.address !== undefined ? str(body.address, 'Address', { required: false, max: 200 }) : cur.address;
  const archived = body.archived !== undefined ? (body.archived ? 1 : 0) : (cur.archived ? 1 : 0);
  if (archived && getBalance(db, storeId, id) > 0) throw new HttpError(409, 'Customer still has an unpaid balance');
  db.prepare('UPDATE customers SET name=?, phone=?, address=?, archived=? WHERE id=?').run(name, phone, address, archived, id);
  return getCustomer(db, storeId, id);
}

export function getLedger(db, storeId, customerId) {
  const customer = getCustomer(db, storeId, customerId);
  const rows = db.prepare(`SELECT t.*, u.name AS user_name FROM credit_transactions t
                           LEFT JOIN users u ON u.id = t.user_id
                           WHERE t.customer_id = ? AND t.store_id = ? ORDER BY t.id`).all(customerId, storeId);
  let running = 0;
  const transactions = rows.map((t) => {
    running = round2(running + (t.type === 'charge' ? t.amount : -t.amount));
    return { ...t, balance_after: running };
  }).reverse();
  return { customer, balance: customer.balance, transactions };
}

export function recordCharge(db, { storeId, customerId, saleId, amount, userId, note }) {
  db.prepare(`INSERT INTO credit_transactions (store_id, customer_id, sale_id, type, amount, note, user_id, created_at)
              VALUES (?,?,?,?,?,?,?,?)`).run(storeId, customerId, saleId, 'charge', amount, note || null, userId, now());
}

// Inserts a payment row (no checks). Used by recordPayment and by the online-payment webhook.
export function insertPayment(db, { storeId, customerId, amount, note, userId }) {
  const info = db.prepare(`INSERT INTO credit_transactions (store_id, customer_id, sale_id, type, amount, note, user_id, created_at)
                           VALUES (?,?,?,?,?,?,?,?)`).run(storeId, customerId, null, 'payment', amount, note || null, userId || null, now());
  return Number(info.lastInsertRowid);
}

export function recordPayment(db, storeId, { customerId, amount, note, userId }) {
  const amt = num(amount, 'Payment amount', { min: 0.01 });
  return transaction(db, () => {
    getCustomer(db, storeId, customerId);
    const balance = getBalance(db, storeId, customerId);
    if (balance <= 0) throw new HttpError(409, 'This customer has no outstanding balance');
    if (amt > balance) throw new HttpError(409, `Payment exceeds the outstanding balance of ${balance.toFixed(2)}`);
    insertPayment(db, { storeId, customerId, amount: amt, note: str(note, 'Note', { required: false, max: 200 }), userId });
    return getLedger(db, storeId, customerId);
  });
}

// Customers with any history are archived (their ledger stays for reports); unused ones are deleted.
export function removeCustomer(db, storeId, id) {
  getCustomer(db, storeId, id);
  if (getBalance(db, storeId, id) > 0) throw new HttpError(409, 'Customer still has an unpaid balance');
  const used = db.prepare('SELECT 1 FROM credit_transactions WHERE customer_id = ? LIMIT 1').get(id)
    || db.prepare('SELECT 1 FROM sales WHERE customer_id = ? LIMIT 1').get(id)
    || db.prepare('SELECT 1 FROM payments WHERE customer_id = ? LIMIT 1').get(id);
  if (used) {
    db.prepare('UPDATE customers SET archived = 1 WHERE id = ?').run(id);
    return { archived: true, deleted: false };
  }
  db.prepare('DELETE FROM customers WHERE id = ?').run(id);
  return { archived: false, deleted: true };
}
