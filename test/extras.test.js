import { makeStore } from './_helpers.js';
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { paymentBreakdown } from '../src/services/calc.js';
import * as credit from '../src/services/credit.service.js';
import * as inv from '../src/services/inventory.service.js';
import * as sales from '../src/services/sales.service.js';
import * as pay from '../src/services/payment.service.js';
import * as reports from '../src/services/report.service.js';

const TOKEN = { 'x-callback-token': 'secret-token' };

describe('paymentBreakdown (Object.entries)', () => {
  test('splits totals into methods with percentages', () => {
    assert.deepEqual(paymentBreakdown({ cash: 50, gcash: 25, credit: 25 }), [
      { method: 'cash', amount: 50, percent: 50 },
      { method: 'gcash', amount: 25, percent: 25 },
      { method: 'credit', amount: 25, percent: 25 },
    ]);
  });
  test('boundary: all zero gives 0 percent, not NaN', () => {
    assert.equal(paymentBreakdown({ cash: 0, gcash: 0, credit: 0 })[0].percent, 0);
  });
  test('negative case: percentages of a real report add up to 100 when there are sales', () => {
    const { db, storeId, owner, rice } = makeStore();
    sales.createSale(db, storeId, { userId: owner.id, paymentType: 'cash', items: [{ product_id: rice.id, quantity: 2 }] });
    const parts = reports.dailyReport(db, storeId).summary.payment_breakdown;
    assert.equal(Math.round(parts.reduce((a, p) => a + p.percent, 0)), 100);
  });
});

describe('Xendit webhook edge cases (provider mocked)', () => {
  beforeEach(() => { process.env.XENDIT_SECRET_KEY = 'xnd_development_fake'; process.env.XENDIT_CALLBACK_TOKEN = 'secret-token'; });
  afterEach(() => { delete process.env.XENDIT_SECRET_KEY; delete process.env.XENDIT_CALLBACK_TOKEN; });

  const okFetch = async () => ({ ok: true, status: 200, json: async () => ({ id: 'inv_x', invoice_url: 'https://checkout-staging.xendit.co/web/inv_x' }) });

  test('an invoice we never created is acknowledged (so Xendit Test & save works), not an error', () => {
    const { db } = makeStore();
    assert.equal(pay.handleXenditWebhook(db, TOKEN, { external_id: 'invoice_123124123', status: 'PAID' }).status, 'ignored');
    assert.equal(pay.handleXenditWebhook(db, TOKEN, { external_id: 'invoice_123124123', status: 'EXPIRED' }).status, 'ignored');
  });

  test('a missing token or missing external_id is rejected', () => {
    const { db } = makeStore();
    assert.throws(() => pay.handleXenditWebhook(db, {}, { external_id: 'x', status: 'PAID' }), (e) => e.status === 401);
    assert.throws(() => pay.handleXenditWebhook(db, TOKEN, { status: 'PAID' }), (e) => e.status === 400);
  });

  test('a PAID webhook whose amount differs from the invoice is rejected and changes nothing', async () => {
    const { db, storeId, owner, rice } = makeStore();
    const checkout = await pay.createSalePaymentRequest(db, storeId, { userId: owner.id, items: [{ product_id: rice.id, quantity: 1 }] }, { fetchImpl: okFetch });
    assert.throws(() => pay.handleXenditWebhook(db, TOKEN, { external_id: checkout.external_id, status: 'PAID', paid_amount: 1 }), (e) => e.status === 409);
    assert.equal(sales.listSales(db, storeId).length, 0);
    assert.equal(inv.getProduct(db, storeId, rice.id).stock, 10);
  });

  test('FAILED and EXPIRED GCash checkouts never create a sale or touch stock', async () => {
    const { db, storeId, owner, rice } = makeStore();
    const a = await pay.createSalePaymentRequest(db, storeId, { userId: owner.id, items: [{ product_id: rice.id, quantity: 2 }] }, { fetchImpl: okFetch });
    assert.equal(pay.handleXenditWebhook(db, TOKEN, { external_id: a.external_id, status: 'FAILED' }).status, 'failed');
    const b = await pay.createSalePaymentRequest(db, storeId, { userId: owner.id, items: [{ product_id: rice.id, quantity: 2 }] }, { fetchImpl: okFetch });
    assert.equal(pay.handleXenditWebhook(db, TOKEN, { external_id: b.external_id, status: 'EXPIRED' }).status, 'expired');
    assert.equal(sales.listSales(db, storeId).length, 0);
    assert.equal(inv.getProduct(db, storeId, rice.id).stock, 10);
  });

  test('a GCash checkout above the available stock is rejected before any invoice is created', async () => {
    const { db, storeId, owner, soap } = makeStore();
    const fetchImpl = mock.fn(okFetch);
    await assert.rejects(pay.createSalePaymentRequest(db, storeId, { userId: owner.id, items: [{ product_id: soap.id, quantity: 99 }] }, { fetchImpl }), (e) => e.status === 409);
    assert.equal(fetchImpl.mock.callCount(), 0);
  });
});

describe('removeCustomer (DELETE /api/customers/:id)', () => {
  test('a customer with no history is deleted', () => {
    const { db, storeId } = makeStore();
    const c = credit.createCustomer(db, storeId, { name: 'Temp' });
    assert.deepEqual(credit.removeCustomer(db, storeId, c.id), { archived: false, deleted: true });
    assert.throws(() => credit.getCustomer(db, storeId, c.id), /not found/);
  });
  test('a settled customer with history is archived, not erased', () => {
    const { db, storeId, owner, rice } = makeStore();
    const c = credit.createCustomer(db, storeId, { name: 'Pedro' });
    sales.createSale(db, storeId, { userId: owner.id, paymentType: 'credit', customerId: c.id, items: [{ product_id: rice.id, quantity: 1 }] });
    credit.recordPayment(db, storeId, { customerId: c.id, amount: 54, userId: owner.id });
    assert.deepEqual(credit.removeCustomer(db, storeId, c.id), { archived: true, deleted: false });
  });
  test('boundary: a customer who still owes even 1 peso cannot be removed', () => {
    const { db, storeId, owner, rice } = makeStore();
    const c = credit.createCustomer(db, storeId, { name: 'Maria' });
    sales.createSale(db, storeId, { userId: owner.id, paymentType: 'credit', customerId: c.id, items: [{ product_id: rice.id, quantity: 1 }] });
    credit.recordPayment(db, storeId, { customerId: c.id, amount: 53, userId: owner.id });
    assert.throws(() => credit.removeCustomer(db, storeId, c.id), /unpaid/);
  });
  test('another store cannot remove this store\'s customer', () => {
    const a = makeStore();
    const c = credit.createCustomer(a.db, a.storeId, { name: 'Lola' });
    assert.throws(() => credit.removeCustomer(a.db, a.storeId + 99, c.id), /not found/);
  });
});
