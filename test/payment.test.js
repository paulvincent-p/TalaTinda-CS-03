import { makeStore } from './_helpers.js';
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as sales from '../src/services/sales.service.js';
import * as credit from '../src/services/credit.service.js';
import * as pay from '../src/services/payment.service.js';
import * as reports from '../src/services/report.service.js';

function withDebt() {
  const ctx = makeStore();
  const c = credit.createCustomer(ctx.db, ctx.storeId, { name: 'Maria' });
  sales.createSale(ctx.db, ctx.storeId, { userId: ctx.helper.id, paymentType: 'credit', customerId: c.id, items: [{ product_id: ctx.rice.id, quantity: 5 }] }); // 270 owed
  return { ...ctx, c };
}

describe('online payments: Xendit TEST mode (provider is mocked)', () => {
  beforeEach(() => { process.env.XENDIT_SECRET_KEY = 'xnd_development_fake'; process.env.XENDIT_CALLBACK_TOKEN = 'secret-token'; });
  afterEach(() => { delete process.env.XENDIT_SECRET_KEY; delete process.env.XENDIT_CALLBACK_TOKEN; });

  test('creates an invoice with the amount from the request and stores it as pending', async () => {
    const { db, storeId, owner, c } = withDebt();
    const fetchImpl = mock.fn(async () => ({ ok: true, status: 200, json: async () => ({ id: 'inv_1', invoice_url: 'https://checkout-staging.xendit.co/web/inv_1' }) }));
    const p = await pay.createPaymentRequest(db, storeId, { customerId: c.id, amount: 100, userId: owner.id }, { fetchImpl });
    assert.equal(p.status, 'pending');
    assert.equal(p.provider, 'xendit-test');
    assert.match(p.invoice_url, /xendit/);
    const sent = JSON.parse(fetchImpl.mock.calls[0].arguments[1].body);
    assert.equal(sent.amount, 100);
    assert.equal(sent.currency, 'PHP');
    assert.match(fetchImpl.mock.calls[0].arguments[1].headers.Authorization, /^Basic /);
  });

  test('creates a GCash sale checkout from database prices and records it on the paid webhook', async () => {
    const { db, storeId, owner, rice } = makeStore();
    const fetchImpl = mock.fn(async () => ({ ok: true, status: 200, json: async () => ({ invoice_url: 'https://checkout-staging.xendit.co/web/sale_1' }) }));
    const checkout = await pay.createSalePaymentRequest(db, storeId, {
      userId: owner.id, items: [{ product_id: rice.id, quantity: 1, unit_price: 0 }],
    }, { fetchImpl });
    const sent = JSON.parse(fetchImpl.mock.calls[0].arguments[1].body);
    assert.equal(checkout.amount, 54);
    assert.equal(sent.amount, 54);
    assert.equal(sent.currency, 'PHP');

    const paid = pay.handleXenditWebhook(db, { 'x-callback-token': 'secret-token' }, {
      external_id: checkout.external_id, status: 'PAID',
    });
    assert.equal(paid.status, 'paid');
    assert.equal(paid.sale.payment_method, 'gcash');
    assert.equal(sales.listSales(db, storeId)[0].payment_method, 'gcash');
  });

  test('rejects an amount above the balance and a provider outage', async () => {
    const { db, storeId, owner, c } = withDebt();
    const fetchImpl = mock.fn(async () => { throw new Error('network'); });
    await assert.rejects(pay.createPaymentRequest(db, storeId, { customerId: c.id, amount: 271, userId: owner.id }, { fetchImpl }), (e) => e.status === 409);
    await assert.rejects(pay.createPaymentRequest(db, storeId, { customerId: c.id, amount: 50, userId: owner.id }, { fetchImpl }), (e) => e.status === 502);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM payments').get().n, 0);
  });

  async function pending() {
    const ctx = withDebt();
    const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ id: 'inv_2', invoice_url: 'https://x.test/pay' }) });
    const p = await pay.createPaymentRequest(ctx.db, ctx.storeId, { customerId: ctx.c.id, amount: 100, userId: ctx.owner.id }, { fetchImpl });
    return { ...ctx, p };
  }

  test('webhook with a wrong token is rejected and changes nothing', async () => {
    const { db, storeId, c, p } = await pending();
    assert.throws(() => pay.handleXenditWebhook(db, { 'x-callback-token': 'wrong' }, { external_id: p.external_id, status: 'PAID' }), (e) => e.status === 401);
    assert.equal(credit.getBalance(db, storeId, c.id), 270);
  });

  test('a PAID webhook records the payment ONCE even if it is delivered twice', async () => {
    const { db, storeId, c, p } = await pending();
    const body = { external_id: p.external_id, status: 'PAID' };
    assert.equal(pay.handleXenditWebhook(db, { 'x-callback-token': 'secret-token' }, body).status, 'paid');
    assert.equal(credit.getBalance(db, storeId, c.id), 170);
    pay.handleXenditWebhook(db, { 'x-callback-token': 'secret-token' }, body);
    assert.equal(credit.getBalance(db, storeId, c.id), 170);
  });

  test('an EXPIRED webhook marks the payment expired; an unknown reference is a 404', async () => {
    const { db, p } = await pending();
    assert.equal(pay.handleXenditWebhook(db, { 'x-callback-token': 'secret-token' }, { external_id: p.external_id, status: 'EXPIRED' }).status, 'expired');
    assert.throws(() => pay.markPaid(db, 'does-not-exist'), (e) => e.status === 404);
  });
});

describe('online payments: simulated checkout (no keys)', () => {
  test('works end to end without any provider', async () => {
    const { db, storeId, owner, c } = withDebt();
    const p = await pay.createPaymentRequest(db, storeId, { customerId: c.id, amount: 70, userId: owner.id });
    assert.equal(p.provider, 'simulated');
    assert.match(p.invoice_url, /pay-demo\.html\?ref=/);
    assert.equal(pay.getSimulated(db, p.external_id).customer_name, 'Maria');
    assert.equal(pay.payFromSimulated(db, p.external_id).status, 'paid');
    assert.equal(credit.getBalance(db, storeId, c.id), 200);
  });

  test('a GCash sale is recorded once only after the simulated checkout is paid', async () => {
    const { db, storeId, owner, rice } = makeStore();
    const checkout = await pay.createSalePaymentRequest(db, storeId, {
      userId: owner.id, items: [{ product_id: rice.id, quantity: 2, unit_price: 0 }],
    });
    assert.equal(checkout.status, 'pending');
    assert.equal(checkout.amount, 108);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sales').get().n, 0);
    assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(rice.id).stock, 10);
    assert.equal(pay.getSimulated(db, checkout.external_id).kind, 'sale');
    db.prepare('UPDATE products SET selling_price = 99, cost_price = 80 WHERE id = ?').run(rice.id);

    const paid = pay.payFromSimulated(db, checkout.external_id);
    assert.equal(paid.status, 'paid');
    assert.equal(paid.sale.payment_method, 'gcash');
    assert.equal(paid.sale.total, checkout.amount);
    assert.equal(paid.sale.items[0].unit_price, 54);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sales').get().n, 1);
    assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(rice.id).stock, 8);
    assert.equal(reports.dailyReport(db, storeId).summary.gcash_sales, 108);
    pay.payFromSimulated(db, checkout.external_id);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sales').get().n, 1);
  });

  test('PAYMENTS_MODE=off disables payments', async () => {
    process.env.PAYMENTS_MODE = 'off';
    const { db, storeId, owner, c } = withDebt();
    await assert.rejects(pay.createPaymentRequest(db, storeId, { customerId: c.id, amount: 10, userId: owner.id }), (e) => e.status === 503);
    process.env.PAYMENTS_MODE = '';
  });
});
