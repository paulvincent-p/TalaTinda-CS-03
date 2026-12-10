// Online GCash / QR Ph checkouts for utang collection and sales.
import crypto from 'node:crypto';
import { HttpError } from '../utils/errors.js';
import { num } from '../utils/validate.js';
import { now } from '../utils/time.js';
import { config } from '../config/index.js';
import { transaction } from '../db/database.js';
import { getBalance, getCustomer, insertPayment } from './credit.service.js';
import { createSaleInTransaction, previewSale, getSale } from './sales.service.js';
import { appEvents } from '../events/appEvents.js';
import { round2 } from './calc.js';

const XENDIT_INVOICES = 'https://api.xendit.co/v2/invoices';

export const publicPayment = (p) => (p && {
  id: p.id, customer_id: p.customer_id, amount: p.amount, provider: p.provider, external_id: p.external_id,
  status: p.status, invoice_url: p.invoice_url, created_at: p.created_at, paid_at: p.paid_at,
});

export function listPayments(db, storeId, customerId) {
  return db.prepare('SELECT * FROM payments WHERE store_id = ? AND customer_id = ? ORDER BY id DESC LIMIT 10').all(storeId, customerId).map(publicPayment);
}

async function createInvoiceLink({ mode, externalId, amount, description, redirectPath, fetchImpl }) {
  if (mode === 'simulate') return { provider: 'simulated', invoiceUrl: `/pay-demo.html?ref=${externalId}` };

  let res;
  try {
    res = await fetchImpl(XENDIT_INVOICES, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${process.env.XENDIT_SECRET_KEY}:`).toString('base64')}`,
      },
      body: JSON.stringify({
        external_id: externalId, amount, currency: 'PHP', description,
        success_redirect_url: `${config.baseUrl}/${redirectPath}`,
        failure_redirect_url: `${config.baseUrl}/${redirectPath}`,
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new HttpError(502, 'Could not reach the payment provider. Please try again.');
  }
  if (!res.ok) throw new HttpError(502, `The payment provider rejected the request (${res.status})`);
  const data = await res.json();
  if (!data.invoice_url) throw new HttpError(502, 'The payment provider did not return a checkout link');
  return { provider: 'xendit-test', invoiceUrl: data.invoice_url };
}

// The amount is checked against the database balance. The browser's number is never trusted for the invoice.
export async function createPaymentRequest(db, storeId, { customerId, amount, userId }, { fetchImpl = globalThis.fetch } = {}) {
  const mode = config.paymentsMode;
  if (mode === 'off') throw new HttpError(503, 'Online payments are turned off for this deployment');
  const amt = num(amount, 'Amount', { min: 1 });
  const customer = getCustomer(db, storeId, customerId);
  const balance = getBalance(db, storeId, customerId);
  if (balance <= 0) throw new HttpError(409, 'This customer has no outstanding balance');
  if (amt > balance) throw new HttpError(409, `Amount exceeds the outstanding balance of ${balance.toFixed(2)}`);

  const externalId = `talatinda-${storeId}-${customerId}-${crypto.randomUUID()}`;
  const { provider, invoiceUrl } = await createInvoiceLink({
    mode, externalId, amount: amt, description: `Utang payment for ${customer.name}`,
    redirectPath: '#/customers', fetchImpl,
  });

  const info = db.prepare(`INSERT INTO payments (store_id, customer_id, amount, provider, external_id, status, invoice_url, created_by, created_at)
                           VALUES (?,?,?,?,?,'pending',?,?,?)`).run(storeId, customerId, amt, provider, externalId, invoiceUrl, userId, now());
  return publicPayment(db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(info.lastInsertRowid)));
}

export async function createSalePaymentRequest(db, storeId, { userId, items }, { fetchImpl = globalThis.fetch } = {}) {
  const mode = config.paymentsMode;
  if (mode === 'off') throw new HttpError(503, 'Online payments are turned off for this deployment');
  const preview = previewSale(db, storeId, items);
  if (preview.total < 1) throw new HttpError(400, 'Online checkout total must be at least ₱1.00');

  const externalId = `talatinda-sale-${storeId}-${crypto.randomUUID()}`;
  const provider = mode === 'simulate' ? 'simulated' : 'xendit-test';
  const info = db.prepare(`INSERT INTO sale_payment_checkouts (store_id, user_id, items_json, amount, provider, external_id, status, created_at)
                           VALUES (?,?,?,?,?,?,'pending',?)`)
    .run(storeId, userId, JSON.stringify(preview.items), preview.total, provider, externalId, now());
  const checkoutId = Number(info.lastInsertRowid);
  try {
    const invoice = await createInvoiceLink({
      mode, externalId, amount: preview.total, description: 'TalaTinda in-store purchase',
      redirectPath: '#/sales', fetchImpl,
    });
    db.prepare('UPDATE sale_payment_checkouts SET invoice_url = ? WHERE id = ?').run(invoice.invoiceUrl, checkoutId);
  } catch (err) {
    db.prepare(`UPDATE sale_payment_checkouts SET status = 'failed' WHERE id = ? AND status = 'pending'`).run(checkoutId);
    throw err;
  }
  return publicSaleCheckout(db.prepare('SELECT * FROM sale_payment_checkouts WHERE id = ?').get(checkoutId));
}

const publicSaleCheckout = (p) => p && ({
  id: p.id, amount: p.amount, provider: p.provider, external_id: p.external_id, status: p.status,
  invoice_url: p.invoice_url, sale_id: p.sale_id, created_at: p.created_at, paid_at: p.paid_at, kind: 'sale',
});

function markSaleCheckoutPaid(db, externalId) {
  const result = transaction(db, () => {
    const checkout = db.prepare('SELECT * FROM sale_payment_checkouts WHERE external_id = ?').get(externalId);
    if (!checkout) throw new HttpError(404, 'Payment not found');
    if (checkout.status === 'paid') return { checkout, sale: null, lowNow: [], changed: false };
    if (checkout.status !== 'pending') throw new HttpError(409, 'This checkout is no longer available');

    const items = JSON.parse(checkout.items_json);
    const result = createSaleInTransaction(db, checkout.store_id, {
      userId: checkout.user_id, paymentType: 'cash', items, priceSnapshot: items,
    });
    db.prepare(`UPDATE sale_payment_checkouts SET status = 'paid', sale_id = ?, paid_at = ? WHERE id = ?`)
      .run(result.sale.id, now(), checkout.id);
    return {
      checkout: db.prepare('SELECT * FROM sale_payment_checkouts WHERE id = ?').get(checkout.id),
      sale: getSale(db, checkout.store_id, result.sale.id),
      lowNow: result.lowNow,
      changed: true,
    };
  });
  if (result.changed) {
    appEvents.emit('sale:created', result.sale);
    result.lowNow.forEach((p) => appEvents.emit('stock:low', p));
    appEvents.emit('payment:paid', result.checkout);
  }
  return { ...publicSaleCheckout(result.checkout), sale: result.sale };
}

// Marks a payment as paid and adds the credit-ledger payment. Safe to call twice (idempotent).
export function markPaid(db, externalId) {
  if (db.prepare('SELECT 1 FROM sale_payment_checkouts WHERE external_id = ?').get(externalId)) {
    return markSaleCheckoutPaid(db, externalId);
  }
  const result = transaction(db, () => {
    const p = db.prepare('SELECT * FROM payments WHERE external_id = ?').get(externalId);
    if (!p) throw new HttpError(404, 'Payment not found');
    if (p.status === 'paid') return { payment: p, changed: false };
    const balance = getBalance(db, p.store_id, p.customer_id);
    const credited = round2(Math.min(p.amount, Math.max(balance, 0))); // never push the balance below zero
    let txId = null;
    if (credited > 0) {
      txId = insertPayment(db, { storeId: p.store_id, customerId: p.customer_id, amount: credited, note: `Online payment (${p.provider})`, userId: p.created_by });
    }
    db.prepare(`UPDATE payments SET status = 'paid', paid_at = ?, credit_transaction_id = ? WHERE id = ?`).run(now(), txId, p.id);
    return { payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(p.id), changed: true };
  });
  if (result.changed) appEvents.emit('payment:paid', result.payment);
  return publicPayment(result.payment);
}

// Xendit calls this URL when an invoice changes. We verify the secret callback token FIRST.
export function handleXenditWebhook(db, headers, body) {
  const expected = process.env.XENDIT_CALLBACK_TOKEN;
  if (!expected) throw new HttpError(503, 'Webhook token is not configured');
  const got = String(headers['x-callback-token'] || '');
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'Invalid callback token');

  const externalId = body?.external_id;
  const status = String(body?.status || '').toUpperCase();
  if (!externalId) throw new HttpError(400, 'external_id is required');

  const known = db.prepare('SELECT amount FROM sale_payment_checkouts WHERE external_id = ?').get(externalId)
    || db.prepare('SELECT amount FROM payments WHERE external_id = ?').get(externalId);
  // Xendit's "Test & save" button (and old events) name invoices we never created. Answer 200 so delivery succeeds.
  if (!known) return { status: 'ignored', external_id: externalId };

  const paid = status === 'PAID' || status === 'SETTLED';
  const reported = body.paid_amount ?? body.amount;
  if (paid && reported !== undefined && Math.abs(Number(reported) - known.amount) > 0.01) {
    throw new HttpError(409, 'Paid amount does not match the invoice');
  }
  if (paid) return markPaid(db, externalId);
  if (status === 'EXPIRED' || status === 'FAILED') {
    const paymentStatus = status.toLowerCase();
    const checkout = db.prepare('SELECT * FROM sale_payment_checkouts WHERE external_id = ?').get(externalId);
    if (checkout) {
      db.prepare(`UPDATE sale_payment_checkouts SET status = ? WHERE external_id = ? AND status = 'pending'`).run(paymentStatus, externalId);
      return publicSaleCheckout(db.prepare('SELECT * FROM sale_payment_checkouts WHERE external_id = ?').get(externalId));
    }
    db.prepare(`UPDATE payments SET status = ? WHERE external_id = ? AND status = 'pending'`).run(paymentStatus, externalId);
  }
  return publicPayment(db.prepare('SELECT * FROM payments WHERE external_id = ?').get(externalId));
}

// ---- simulated checkout (used when no Xendit key is set) ----
export function getSimulated(db, ref) {
  if (config.paymentsMode !== 'simulate') throw new HttpError(404, 'Not found');
  const checkout = db.prepare('SELECT p.*, s.name AS store_name FROM sale_payment_checkouts p JOIN stores s ON s.id = p.store_id WHERE p.external_id = ?').get(ref);
  if (checkout) return { ...publicSaleCheckout(checkout), store_name: checkout.store_name };
  const p = db.prepare('SELECT p.*, c.name AS customer_name, s.name AS store_name FROM payments p JOIN customers c ON c.id = p.customer_id JOIN stores s ON s.id = p.store_id WHERE p.external_id = ?').get(ref);
  if (!p) throw new HttpError(404, 'Payment not found');
  return { ...publicPayment(p), customer_name: p.customer_name, store_name: p.store_name, kind: 'utang' };
}

export function payFromSimulated(db, ref) {
  getSimulated(db, ref);
  return markPaid(db, ref);
}
