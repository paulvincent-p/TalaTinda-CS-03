// CHECKOUT CONTRACT TESTS: the same rules run against BOTH versions of the checkout workflow.
//
//   Engineered version (default): `npm test` starts the real app on a random port and runs these tests.
//   AI-slop version:              start the slop server in ai-slop/, then run
//        CHECKOUT_BASE_URL=http://localhost:4000 CHECKOUT_TOKEN=<token or blank> \
//        CHECKOUT_PRODUCT_ID=1 CHECKOUT_PRODUCT_PRICE=54 npm run test:slop
//      (adapt the URL, ids and price to your slop version; keep its checkout code unedited)
//
// Every test only uses POST <base>/api/sales, so both versions can be judged by the same rules.
import { createDb } from '../_helpers.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

const EXTERNAL = process.env.CHECKOUT_BASE_URL;
let base = EXTERNAL;
let server;
let token = process.env.CHECKOUT_TOKEN || '';
let productId = Number(process.env.CHECKOUT_PRODUCT_ID || 1);
let price = Number(process.env.CHECKOUT_PRODUCT_PRICE || 54);

async function post(path, body, { auth = true, raw } = {}) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth && token ? { Authorization: `Bearer ${token}` } : {}) },
    body: raw ?? JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  return { status: res.status, json };
}

describe(`checkout contract (${EXTERNAL ? 'external version at ' + EXTERNAL : 'engineered version'})`, () => {
  before(async () => {
    if (EXTERNAL) return;
    const { createApp } = await import('../../src/app.js');
    server = createApp(createDb(':memory:')).listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const reg = await post('/api/auth/register', { storeName: 'Contract Store', name: 'Owner', email: 'contract@test.local', password: 'password1' }, { auth: false });
    token = reg.json.token;
    const p = await post('/api/products', { name: 'Rice', cost_price: 46, selling_price: 54, initial_stock: 10 });
    productId = p.json.id;
    price = 54;
  });
  after(() => server?.close());

  const sale = (items, extra = {}) => post('/api/sales', { payment_type: 'cash', items, ...extra });

  test('a valid cash sale returns 201 and the correct total', async () => {
    const r = await sale([{ product_id: productId, quantity: 2 }]);
    assert.equal(r.status, 201);
    assert.equal(r.json.total, price * 2);
  });

  test('the server ignores a price sent by the browser', async () => {
    const r = await sale([{ product_id: productId, quantity: 1, unit_price: 1, price: 1 }]);
    assert.equal(r.status, 201);
    assert.equal(r.json.total, price);
  });

  test('selling more than the stock is refused (not 201)', async () => {
    const r = await sale([{ product_id: productId, quantity: 100000 }]);
    assert.ok(r.status >= 400 && r.status < 500, `expected a 4xx error, got ${r.status}`);
  });

  test('zero and negative quantities are refused', async () => {
    for (const quantity of [0, -3]) {
      const r = await sale([{ product_id: productId, quantity }]);
      assert.ok(r.status >= 400 && r.status < 500, `quantity ${quantity} got ${r.status}`);
    }
  });

  test('an empty cart is refused', async () => {
    const r = await sale([]);
    assert.ok(r.status >= 400 && r.status < 500, `got ${r.status}`);
  });

  test('an unknown product is refused', async () => {
    const r = await sale([{ product_id: 99999999, quantity: 1 }]);
    assert.ok(r.status >= 400 && r.status < 500, `got ${r.status}`);
  });

  test('an utang (credit) sale without a customer is refused', async () => {
    const r = await post('/api/sales', { payment_type: 'credit', items: [{ product_id: productId, quantity: 1 }] });
    assert.ok(r.status >= 400 && r.status < 500, `got ${r.status}`);
  });

  test('a request without a login is refused with 401', async () => {
    const r = await post('/api/sales', { payment_type: 'cash', items: [{ product_id: productId, quantity: 1 }] }, { auth: false });
    assert.equal(r.status, 401);
  });

  test('a broken JSON body gets a clean 400, not a crash', async () => {
    const r = await post('/api/sales', null, { raw: '{bad json' });
    assert.equal(r.status, 400);
  });
});
