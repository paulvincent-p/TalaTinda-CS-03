import { HttpError } from '../utils/errors.js';
import { int } from '../utils/validate.js';
import { now } from '../utils/time.js';
import { transaction } from '../db/database.js';
import { recordMovement } from './inventory.service.js';
import { recordCharge } from './credit.service.js';
import { lineTotal, saleTotal, isLowStock } from './calc.js';
import { appEvents } from '../events/appEvents.js';

function saleLines(db, storeId, items, priceSnapshot = null) {
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Add at least one item');
  const wanted = new Map();
  const prices = new Map((priceSnapshot || []).map((item) => [item.product_id, item]));
  for (const it of items) {
    const pid = int(it.product_id, 'Product', { min: 1 });
    const qty = int(it.quantity, 'Quantity', { min: 1 });
    wanted.set(pid, (wanted.get(pid) || 0) + qty);
  }
  const lines = [];
  for (const [pid, qty] of wanted) {
    const p = db.prepare('SELECT * FROM products WHERE id = ? AND store_id = ?').get(pid, storeId);
    if (!p || p.archived) throw new HttpError(400, `Product #${pid} is not available`);
    if (qty > p.stock) throw new HttpError(409, `Not enough stock for ${p.name} (available: ${p.stock}, requested: ${qty})`);
    const snapshot = prices.get(pid);
    const price = snapshot ? Number(snapshot.unit_price) : p.selling_price;
    const cost = snapshot ? Number(snapshot.unit_cost) : p.cost_price;
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(cost) || cost < 0) throw new HttpError(409, 'Checkout product prices are no longer valid');
    lines.push({ p, qty, price, cost, subtotal: lineTotal(price, qty) });
  }
  return lines;
}

export function previewSale(db, storeId, items) {
  const lines = saleLines(db, storeId, items);
  return {
    total: saleTotal(lines.map((l) => ({ price: l.price, quantity: l.qty }))),
    items: lines.map(({ p, qty, price, cost }) => ({ product_id: p.id, quantity: qty, unit_price: price, unit_cost: cost })),
  };
}

// Records the sale, its items, the stock deductions, stock history and (for credit sales) the credit
// charge in ONE transaction. Prices come from the database, never from the client.
export function createSale(db, storeId, { userId, paymentType, customerId, items }) {
  const result = transaction(db, () => createSaleInTransaction(db, storeId, { userId, paymentType, customerId, items }));
  appEvents.emit('sale:created', result.sale); // listeners run after the sale is safely saved
  result.lowNow.forEach((p) => appEvents.emit('stock:low', p));
  return result.sale;
}

// Called by the online-sale payment transaction so sale and payment status commit together.
export function createSaleInTransaction(db, storeId, { userId, paymentType, customerId, items, priceSnapshot }) {
  if (!['cash', 'credit'].includes(paymentType)) throw new HttpError(400, 'Payment type must be cash or credit');
  let custId = null;
  if (customerId !== undefined && customerId !== null && customerId !== '') {
    custId = int(customerId, 'Customer', { min: 1 });
    const c = db.prepare('SELECT archived FROM customers WHERE id = ? AND store_id = ?').get(custId, storeId);
    if (!c || c.archived) throw new HttpError(400, 'Customer not found');
  }
  if (paymentType === 'credit' && !custId) throw new HttpError(400, 'Choose a customer for a credit (utang) sale');

  const lines = saleLines(db, storeId, items, priceSnapshot);
  const total = saleTotal(lines.map((l) => ({ price: l.price, quantity: l.qty })));
  const info = db.prepare('INSERT INTO sales (store_id, user_id, customer_id, payment_type, total, created_at) VALUES (?,?,?,?,?,?)')
    .run(storeId, userId, custId, paymentType, total, now());
  const saleId = Number(info.lastInsertRowid);
  const lowNow = [];

  for (const { p, qty, price, cost, subtotal } of lines) {
    db.prepare(`INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, unit_cost, subtotal) VALUES (?,?,?,?,?,?)`)
      .run(saleId, p.id, qty, price, cost, subtotal);
    const upd = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?').run(qty, p.id, qty);
    if (upd.changes !== 1) throw new HttpError(409, `Not enough stock for ${p.name}`);
    const after = p.stock - qty;
    recordMovement(db, { storeId, productId: p.id, type: 'sale', change: -qty, stockAfter: after, note: `Sale #${saleId}`, userId });
    if (isLowStock(after, p.low_stock_threshold)) lowNow.push({ ...p, stock: after });
  }
  if (paymentType === 'credit') recordCharge(db, { storeId, customerId: custId, saleId, amount: total, userId, note: `Sale #${saleId}` });
  return { sale: getSale(db, storeId, saleId), lowNow };
}

export function getSale(db, storeId, id) {
  const sale = db.prepare(`SELECT s.*, u.name AS cashier, c.name AS customer_name,
                           CASE WHEN EXISTS (SELECT 1 FROM sale_payment_checkouts p WHERE p.sale_id = s.id) THEN 'gcash' ELSE s.payment_type END AS payment_method
                           FROM sales s
                           JOIN users u ON u.id = s.user_id LEFT JOIN customers c ON c.id = s.customer_id
                           WHERE s.id = ? AND s.store_id = ?`).get(id, storeId);
  if (!sale) throw new HttpError(404, 'Sale not found');
  const items = db.prepare(`SELECT si.*, p.name AS product_name FROM sale_items si
                            JOIN products p ON p.id = si.product_id WHERE si.sale_id = ? ORDER BY si.id`).all(id);
  return { ...sale, items };
}

export function listSales(db, storeId, { date, from, to, limit = 100 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 1000);
  let sql = `SELECT s.*, u.name AS cashier, c.name AS customer_name,
               CASE WHEN EXISTS (SELECT 1 FROM sale_payment_checkouts p WHERE p.sale_id = s.id) THEN 'gcash' ELSE s.payment_type END AS payment_method,
               (SELECT group_concat(p.name || ' x' || si.quantity, ', ') FROM sale_items si
                JOIN products p ON p.id = si.product_id WHERE si.sale_id = s.id) AS items_summary
             FROM sales s JOIN users u ON u.id = s.user_id LEFT JOIN customers c ON c.id = s.customer_id WHERE s.store_id = ?`;
  const params = [storeId];
  if (date) { sql += ' AND date(s.created_at) = ?'; params.push(date); }
  if (from) { sql += ' AND date(s.created_at) >= ?'; params.push(from); }
  if (to) { sql += ' AND date(s.created_at) <= ?'; params.push(to); }
  sql += ' ORDER BY s.id DESC LIMIT ?';
  params.push(lim);
  return db.prepare(sql).all(...params);
}
