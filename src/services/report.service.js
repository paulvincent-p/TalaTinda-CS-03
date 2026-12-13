import { HttpError } from '../utils/errors.js';
import { round2, paymentBreakdown } from './calc.js';
import { today, addDays } from '../utils/time.js';
import { toCsv } from '../utils/csvExport.js';
import { listSales } from './sales.service.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function checkDate(d) {
  if (!DATE_RE.test(String(d)) || Number.isNaN(Date.parse(d))) throw new HttpError(400, 'Date must be YYYY-MM-DD');
  return d;
}

export function summary(db, storeId, from, to) {
  const s = db.prepare(`SELECT COUNT(*) AS transactions, COALESCE(SUM(total),0) AS total_sales,
      COALESCE(SUM(CASE WHEN payment_type='cash' AND NOT EXISTS
        (SELECT 1 FROM sale_payment_checkouts p WHERE p.sale_id = sales.id) THEN total END),0) AS cash_sales,
      COALESCE(SUM(CASE WHEN EXISTS
        (SELECT 1 FROM sale_payment_checkouts p WHERE p.sale_id = sales.id) THEN total END),0) AS gcash_sales,
      COALESCE(SUM(CASE WHEN payment_type='credit' THEN total END),0) AS credit_sales
      FROM sales WHERE store_id = ? AND date(created_at) BETWEEN ? AND ?`).get(storeId, from, to);
  const p = db.prepare(`SELECT COALESCE(SUM(si.subtotal - si.unit_cost * si.quantity),0) AS profit,
      COALESCE(SUM(si.quantity),0) AS items_sold FROM sale_items si
      JOIN sales s ON s.id = si.sale_id WHERE s.store_id = ? AND date(s.created_at) BETWEEN ? AND ?`).get(storeId, from, to);
  return {
    transactions: s.transactions, items_sold: p.items_sold,
    total_sales: round2(s.total_sales), cash_sales: round2(s.cash_sales),
    gcash_sales: round2(s.gcash_sales), credit_sales: round2(s.credit_sales), profit: round2(p.profit),
    payment_breakdown: paymentBreakdown({ cash: s.cash_sales, gcash: s.gcash_sales, credit: s.credit_sales }),
  };
}

export function bestSellers(db, storeId, from, to, limit = 10) {
  return db.prepare(`SELECT p.id, p.name, SUM(si.quantity) AS quantity, SUM(si.subtotal) AS revenue
      FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN products p ON p.id = si.product_id
      WHERE s.store_id = ? AND date(s.created_at) BETWEEN ? AND ? GROUP BY p.id ORDER BY quantity DESC, revenue DESC LIMIT ?`)
    .all(storeId, from, to, limit).map((r) => ({ ...r, revenue: round2(r.revenue) }));
}

export function dailyReport(db, storeId, date = today()) {
  checkDate(date);
  return {
    date, summary: summary(db, storeId, date, date), best_sellers: bestSellers(db, storeId, date, date),
    sales: listSales(db, storeId, { date, limit: 1000 }),
  };
}

export function monthlyReport(db, storeId, month = today().slice(0, 7)) {
  if (!MONTH_RE.test(String(month))) throw new HttpError(400, 'Month must be YYYY-MM');
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`;
  const to = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  const days = db.prepare(`SELECT date(created_at) AS day, COUNT(*) AS transactions, SUM(total) AS total
      FROM sales WHERE store_id = ? AND date(created_at) BETWEEN ? AND ? GROUP BY day ORDER BY day`).all(storeId, from, to)
    .map((d) => ({ ...d, total: round2(d.total) }));
  return { month, from, to, summary: summary(db, storeId, from, to), best_sellers: bestSellers(db, storeId, from, to), days };
}

export function inventoryValuation(db, storeId) {
  const r = db.prepare(`SELECT COUNT(*) AS products, COALESCE(SUM(stock),0) AS units,
      COALESCE(SUM(stock * cost_price),0) AS cost_value, COALESCE(SUM(stock * selling_price),0) AS retail_value
      FROM products WHERE store_id = ? AND archived = 0`).get(storeId);
  return { products: r.products, units: r.units, cost_value: round2(r.cost_value), retail_value: round2(r.retail_value) };
}

export function outstandingCredit(db, storeId) {
  const rows = db.prepare(`SELECT c.id, c.name, c.phone,
      SUM(CASE t.type WHEN 'charge' THEN t.amount ELSE -t.amount END) AS balance
      FROM customers c JOIN credit_transactions t ON t.customer_id = c.id
      WHERE c.store_id = ? GROUP BY c.id HAVING balance > 0.001 ORDER BY balance DESC`).all(storeId)
    .map((r) => ({ ...r, balance: round2(r.balance) }));
  return { total: round2(rows.reduce((a, r) => a + r.balance, 0)), customers: rows };
}

export function dashboard(db, storeId, role) {
  const t = today();
  const base = {
    product_count: db.prepare('SELECT COUNT(*) AS n FROM products WHERE store_id = ? AND archived = 0').get(storeId).n,
    low_stock: db.prepare(`SELECT id, name, stock, low_stock_threshold, image FROM products
                           WHERE store_id = ? AND archived = 0 AND stock <= low_stock_threshold ORDER BY stock, name LIMIT 20`).all(storeId)
      .map(({ image, ...p }) => ({ ...p, image_url: image ? `/uploads/${image}` : null })),
    recent_sales: listSales(db, storeId, { limit: 8 }),
  };
  if (role !== 'owner') return base;
  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(t, -i);
    last7.push({ day: d, total: summary(db, storeId, d, d).total_sales });
  }
  return {
    ...base,
    inventory_value: inventoryValuation(db, storeId).cost_value,
    today: summary(db, storeId, t, t),
    outstanding_credit: outstandingCredit(db, storeId).total,
    last7,
  };
}

// ---- CSV exports (owner only) ----
export function exportData(db, storeId, type, { from, to } = {}) {
  const month = today().slice(0, 7);
  const start = from ? checkDate(from) : `${month}-01`;
  const end = to ? checkDate(to) : today();

  if (type === 'sales') {
    const rows = listSales(db, storeId, { from: start, to: end, limit: 1000 }).map((s) => ({
      id: s.id, date: s.created_at, cashier: s.cashier, payment: s.payment_method,
      customer: s.customer_name || '', total: s.total, items: s.items_summary || '',
    }));
    const columns = [
      { key: 'id', label: 'Sale ID', width: 12, format: 'integer' },
      { key: 'date', label: 'Date', width: 22, format: 'date' },
      { key: 'cashier', label: 'Cashier', width: 22 },
      { key: 'payment', label: 'Payment', width: 18 },
      { key: 'customer', label: 'Customer', width: 24 },
      { key: 'total', label: 'Total (PHP)', width: 18, format: 'currency' },
      { key: 'items', label: 'Items', width: 40 },
    ];
    return {
      name: `sales_${start}_to_${end}`,
      title: 'Sales report',
      subtitle: `Period: ${start} to ${end} · Generated: ${today()}`,
      columns, rows, totalColumn: 'total',
      csv: toCsv(columns, rows),
    };
  }
  if (type === 'inventory') {
    const rows = db.prepare(`SELECT p.name, p.barcode, c.name AS category, p.cost_price, p.selling_price, p.stock,
        p.low_stock_threshold, p.stock * p.cost_price AS stock_value FROM products p
        LEFT JOIN categories c ON c.id = p.category_id WHERE p.store_id = ? AND p.archived = 0 ORDER BY p.name`).all(storeId)
      .map((r) => ({ ...r, category: r.category || '', barcode: r.barcode || '', stock_value: round2(r.stock_value), status: r.stock <= r.low_stock_threshold ? 'LOW' : 'OK' }));
    const columns = [
      { key: 'name', label: 'Product', width: 28 },
      { key: 'barcode', label: 'Barcode', width: 18 },
      { key: 'category', label: 'Category', width: 20 },
      { key: 'cost_price', label: 'Cost price', width: 16, format: 'currency' },
      { key: 'selling_price', label: 'Selling price', width: 18, format: 'currency' },
      { key: 'stock', label: 'Stock', width: 12, format: 'integer' },
      { key: 'low_stock_threshold', label: 'Low-stock threshold', width: 20, format: 'integer' },
      { key: 'stock_value', label: 'Stock value (cost)', width: 22, format: 'currency' },
      { key: 'status', label: 'Status', width: 14 },
    ];
    return {
      name: `inventory_${today()}`,
      title: 'Inventory report',
      subtitle: `As of ${today()} · Generated: ${today()}`,
      columns, rows, totalColumn: 'stock_value',
      csv: toCsv(columns, rows),
    };
  }
  if (type === 'credit') {
    const { customers } = outstandingCredit(db, storeId);
    const rows = customers.map((c) => ({ ...c, phone: c.phone || '' }));
    const columns = [
      { key: 'name', label: 'Customer', width: 28 },
      { key: 'phone', label: 'Phone', width: 20 },
      { key: 'balance', label: 'Outstanding balance (PHP)', width: 28, format: 'currency' },
    ];
    return {
      name: `credit_${today()}`,
      title: 'Outstanding utang report',
      subtitle: `As of ${today()} · Generated: ${today()}`,
      columns, rows, totalColumn: 'balance',
      csv: toCsv(columns, rows),
    };
  }
  throw new HttpError(400, 'Export type must be sales, inventory or credit');
}
