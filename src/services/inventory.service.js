import { HttpError } from '../utils/errors.js';
import { str, num, int, barcode as checkBarcode } from '../utils/validate.js';
import { now } from '../utils/time.js';
import { transaction } from '../db/database.js';
import * as images from '../utils/imageStore.js';
import { isLowStock } from './calc.js';
import { appEvents } from '../events/appEvents.js';

export function listCategories(db, storeId) {
  return db.prepare('SELECT * FROM categories WHERE store_id = ? ORDER BY name COLLATE NOCASE').all(storeId);
}

export function createCategory(db, storeId, name) {
  const clean = str(name, 'Category name', { max: 60 });
  if (db.prepare('SELECT 1 FROM categories WHERE store_id = ? AND lower(name) = lower(?)').get(storeId, clean)) {
    throw new HttpError(409, 'Category already exists');
  }
  const info = db.prepare('INSERT INTO categories (store_id, name) VALUES (?, ?)').run(storeId, clean);
  return { id: Number(info.lastInsertRowid), name: clean };
}

const decorate = (p) => ({
  ...p,
  archived: !!p.archived,
  low_stock: isLowStock(p.stock, p.low_stock_threshold),
  image_url: p.image ? `/uploads/${p.image}` : null,
});

export function listProducts(db, storeId, { search, categoryId, includeArchived = false, lowOnly = false } = {}) {
  let sql = `SELECT p.*, c.name AS category_name FROM products p
             LEFT JOIN categories c ON c.id = p.category_id WHERE p.store_id = ?`;
  const params = [storeId];
  if (!includeArchived) sql += ' AND p.archived = 0';
  if (search) { sql += ' AND (p.name LIKE ? OR p.barcode = ?)'; params.push(`%${search}%`, search); }
  if (categoryId) { sql += ' AND p.category_id = ?'; params.push(categoryId); }
  if (lowOnly) sql += ' AND p.stock <= p.low_stock_threshold';
  sql += ' ORDER BY p.name COLLATE NOCASE';
  return db.prepare(sql).all(...params).map(decorate);
}

export function getProduct(db, storeId, id) {
  const p = db.prepare(`SELECT p.*, c.name AS category_name FROM products p
                        LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ? AND p.store_id = ?`).get(id, storeId);
  if (!p) throw new HttpError(404, 'Product not found');
  return decorate(p);
}

function checkCategory(db, storeId, categoryId) {
  if (categoryId === null || categoryId === undefined || categoryId === '') return null;
  const id = int(categoryId, 'Category');
  if (!db.prepare('SELECT 1 FROM categories WHERE id = ? AND store_id = ?').get(id, storeId)) throw new HttpError(400, 'Category does not exist');
  return id;
}

function checkBarcodeFree(db, storeId, code, exceptId = 0) {
  if (code && db.prepare('SELECT 1 FROM products WHERE store_id = ? AND barcode = ? AND id != ?').get(storeId, code, exceptId)) {
    throw new HttpError(409, 'Another product already uses this barcode');
  }
}

export function recordMovement(db, { storeId, productId, type, change, stockAfter, note, userId }) {
  db.prepare(`INSERT INTO stock_movements (store_id, product_id, type, quantity_change, stock_after, note, user_id, created_at)
              VALUES (?,?,?,?,?,?,?,?)`).run(storeId, productId, type, change, stockAfter, note || null, userId || null, now());
}

export function createProduct(db, storeId, body, userId) {
  const name = str(body.name, 'Product name');
  const cost = num(body.cost_price ?? 0, 'Cost price');
  const price = num(body.selling_price, 'Selling price');
  const threshold = int(body.low_stock_threshold ?? 5, 'Low-stock threshold');
  const initial = int(body.initial_stock ?? 0, 'Initial stock');
  const categoryId = checkCategory(db, storeId, body.category_id);
  const code = checkBarcode(body.barcode);
  checkBarcodeFree(db, storeId, code);
  const photo = body.image ? images.parseDataUrl(body.image) : null; // validate before saving anything
  const created = transaction(db, () => {
    const info = db.prepare(`INSERT INTO products (store_id, name, barcode, category_id, cost_price, selling_price, stock, low_stock_threshold, created_at)
                             VALUES (?,?,?,?,?,?,?,?,?)`).run(storeId, name, code, categoryId, cost, price, initial, threshold, now());
    const id = Number(info.lastInsertRowid);
    if (initial > 0) recordMovement(db, { storeId, productId: id, type: 'stock_in', change: initial, stockAfter: initial, note: 'Initial stock', userId });
    return getProduct(db, storeId, id);
  });
  if (!photo) return created;
  const file = images.saveImage(created.id, photo);
  db.prepare('UPDATE products SET image = ? WHERE id = ?').run(file, created.id);
  return getProduct(db, storeId, created.id);
}

export function updateProduct(db, storeId, id, body) {
  const cur = getProduct(db, storeId, id);
  const name = body.name !== undefined ? str(body.name, 'Product name') : cur.name;
  const cost = body.cost_price !== undefined ? num(body.cost_price, 'Cost price') : cur.cost_price;
  const price = body.selling_price !== undefined ? num(body.selling_price, 'Selling price') : cur.selling_price;
  const threshold = body.low_stock_threshold !== undefined ? int(body.low_stock_threshold, 'Low-stock threshold') : cur.low_stock_threshold;
  const categoryId = body.category_id !== undefined ? checkCategory(db, storeId, body.category_id) : cur.category_id;
  const archived = body.archived !== undefined ? (body.archived ? 1 : 0) : (cur.archived ? 1 : 0);
  const code = body.barcode !== undefined ? checkBarcode(body.barcode) : cur.barcode;
  checkBarcodeFree(db, storeId, code, id);
  let image = cur.image;
  if (body.image) image = images.saveImage(id, images.parseDataUrl(body.image));
  else if (body.remove_image) image = null;
  db.prepare(`UPDATE products SET name=?, barcode=?, category_id=?, cost_price=?, selling_price=?, low_stock_threshold=?, archived=?, image=? WHERE id=?`)
    .run(name, code, categoryId, cost, price, threshold, archived, image, id);
  if (cur.image && cur.image !== image) images.deleteImage(cur.image);
  return getProduct(db, storeId, id);
}

// Products with history are archived (kept for reports); unused ones are removed.
export function removeProduct(db, storeId, id) {
  const cur = getProduct(db, storeId, id);
  const used = db.prepare('SELECT 1 FROM sale_items WHERE product_id = ? LIMIT 1').get(id)
    || db.prepare('SELECT 1 FROM stock_movements WHERE product_id = ? LIMIT 1').get(id);
  if (used) {
    db.prepare('UPDATE products SET archived = 1 WHERE id = ?').run(id);
    return { archived: true, deleted: false };
  }
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  images.deleteImage(cur.image);
  return { archived: false, deleted: true };
}

// type: 'stock_in' (quantity > 0) or 'adjustment' (signed change, e.g. -2 for damaged goods)
export function adjustStock(db, storeId, { productId, type, quantity, note, userId }) {
  if (!['stock_in', 'adjustment'].includes(type)) throw new HttpError(400, 'Type must be stock_in or adjustment');
  const qty = int(quantity, 'Quantity', { min: Number.MIN_SAFE_INTEGER });
  if (qty === 0) throw new HttpError(400, 'Quantity cannot be zero');
  if (type === 'stock_in' && qty < 0) throw new HttpError(400, 'Stock-in quantity must be positive');
  if (type === 'adjustment' && !String(note || '').trim()) throw new HttpError(400, 'A note is required for adjustments');
  const updated = transaction(db, () => {
    const p = getProduct(db, storeId, productId);
    const after = p.stock + qty;
    if (after < 0) throw new HttpError(409, `Stock cannot go below zero (current stock: ${p.stock})`);
    db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(after, productId);
    recordMovement(db, { storeId, productId, type, change: qty, stockAfter: after, note, userId });
    return getProduct(db, storeId, productId);
  });
  if (updated.low_stock) appEvents.emit('stock:low', updated);
  return updated;
}

export function listMovements(db, storeId, { productId, limit = 200 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 200, 1), 1000);
  const base = `SELECT m.*, p.name AS product_name, u.name AS user_name FROM stock_movements m
                JOIN products p ON p.id = m.product_id LEFT JOIN users u ON u.id = m.user_id WHERE m.store_id = ?`;
  if (productId) return db.prepare(`${base} AND m.product_id = ? ORDER BY m.id DESC LIMIT ?`).all(storeId, productId, lim);
  return db.prepare(`${base} ORDER BY m.id DESC LIMIT ?`).all(storeId, lim);
}
