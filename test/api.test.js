import { createDb } from './_helpers.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync } from 'fflate';
import { createApp } from '../src/app.js';

let server;
let base;

// call our own REST API with fetch (the app runs on a random test port)
async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}

describe('REST API', () => {
  let owner;
  let helper;

  before(async () => {
    const db = createDb(':memory:');
    server = createApp(db).listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const reg = await call('POST', '/auth/register', { body: { storeName: 'API Store', name: 'Owner', email: 'api-owner@test.local', password: 'password1' } });
    owner = reg.json.token;
    const h = await call('POST', '/users', { token: owner, body: { name: 'Helper', email: 'api-helper@test.local', password: 'password2' } });
    assert.equal(h.status, 201);
    helper = (await call('POST', '/auth/login', { body: { email: 'api-helper@test.local', password: 'password2' } })).json.token;
  });

  after(() => server.close());

  test('GET /api/health returns 200', async () => {
    const r = await call('GET', '/health');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { status: 'ok' });
  });

  test('image policy allows local blob URLs for photo previews', async () => {
    const res = await fetch(base);
    const policy = res.headers.get('content-security-policy');
    assert.match(policy, /img-src 'self' data: blob:/);
    assert.match(policy, /object-src 'none'/);
  });

  test('401 without a token, 401 with a bad login', async () => {
    assert.equal((await call('GET', '/products')).status, 401);
    const r = await call('POST', '/auth/login', { body: { email: 'api-owner@test.local', password: 'nope' } });
    assert.equal(r.status, 401);
    assert.deepEqual(Object.keys(r.json), ['error']);
  });

  test('products: create (201), validation error (400), read, update, not found (404)', async () => {
    const created = await call('POST', '/products', { token: owner, body: { name: 'Rice', cost_price: 46, selling_price: 54, initial_stock: 10 } });
    assert.equal(created.status, 201);
    assert.equal(created.json.stock, 10);

    const bad = await call('POST', '/products', { token: owner, body: { name: '', selling_price: -5 } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /required|at least/);

    const got = await call('GET', `/products/${created.json.id}`, { token: owner });
    assert.equal(got.status, 200);
    assert.equal(got.json.name, 'Rice');

    const upd = await call('PUT', `/products/${created.json.id}`, { token: owner, body: { selling_price: 55 } });
    assert.equal(upd.json.selling_price, 55);

    await call('POST', '/products', { token: owner, body: { name: 'Zzz<script>alert(1)</script>', selling_price: 1 } });
    const exportResponse = await fetch(`${base}/api/reports/export?type=inventory`, {
      headers: { Authorization: `Bearer ${owner}` },
    });
    assert.equal(exportResponse.status, 200);
    assert.match(exportResponse.headers.get('content-type'), /spreadsheetml\.sheet/);
    assert.match(exportResponse.headers.get('content-disposition'), /\.xlsx/);
    const parts = unzipSync(new Uint8Array(await exportResponse.arrayBuffer()));
    const sheet = strFromU8(parts['xl/worksheets/sheet1.xml']);
    const styles = strFromU8(parts['xl/styles.xml']);
    assert.match(sheet, /Inventory report/);
    assert.match(sheet, /Zzz&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(sheet, /state="frozen"/);
    assert.match(sheet, /autoFilter ref="A4:I6"/);
    assert.match(styles, /formatCode="&quot;₱&quot;#,##0\.00/);
    assert.match(sheet, /s="9"><v>460<\/v>/);
    assert.equal((await call('GET', '/reports/export?type=inventory&format=pdf', { token: owner })).status, 400);

    assert.equal((await call('GET', '/products/999999', { token: owner })).status, 404);
  });

  test('roles: helpers can read products without cost price but cannot create (403)', async () => {
    const list = await call('GET', '/products', { token: helper });
    assert.equal(list.status, 200);
    assert.equal('cost_price' in list.json[0], false);
    assert.equal((await call('POST', '/products', { token: helper, body: { name: 'X', selling_price: 1 } })).status, 403);
    assert.equal((await call('GET', '/reports/daily', { token: helper })).status, 403);
  });

  test('sales: 201 on success, 409 when stock is short, 400 for bad payment type', async () => {
    const [p] = (await call('GET', '/products', { token: owner })).json;
    const ok = await call('POST', '/sales', { token: helper, body: { payment_type: 'cash', items: [{ product_id: p.id, quantity: 2 }] } });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.total, 110);
    assert.equal((await call('POST', '/sales', { token: helper, body: { payment_type: 'cash', items: [{ product_id: p.id, quantity: 999 }] } })).status, 409);
    assert.equal((await call('POST', '/sales', { token: helper, body: { payment_type: 'barter', items: [] } })).status, 400);
  });

  test('customers, utang sale, payment and ledger', async () => {
    const c = (await call('POST', '/customers', { token: helper, body: { name: 'Maria' } })).json;
    const [p] = (await call('GET', '/products', { token: owner })).json;
    await call('POST', '/sales', { token: helper, body: { payment_type: 'credit', customer_id: c.id, items: [{ product_id: p.id, quantity: 2 }] } });
    assert.equal((await call('POST', '/credits/payment', { token: helper, body: { customer_id: c.id, amount: 10 } })).status, 201);
    const ledger = await call('GET', `/customers/${c.id}/ledger`, { token: owner });
    assert.equal(ledger.status, 200);
    assert.equal(ledger.json.balance, 100);
    assert.equal((await call('POST', '/credits/payment', { token: helper, body: { customer_id: c.id, amount: 5000 } })).status, 409);
    assert.equal((await call('GET', '/customers/424242', { token: owner })).status, 404);
  });

  test('another store cannot read this store\'s data (404, not 200)', async () => {
    const other = (await call('POST', '/auth/register', { body: { storeName: 'Other', name: 'O', email: 'other@test.local', password: 'password1' } })).json.token;
    const [p] = (await call('GET', '/products', { token: owner })).json;
    assert.equal((await call('GET', `/products/${p.id}`, { token: other })).status, 404);
    assert.deepEqual((await call('GET', '/products', { token: other })).json, []);
  });

  test('registration: duplicate email 409, weak password 400; invalid JSON 400; unknown route 404', async () => {
    assert.equal((await call('POST', '/auth/register', { body: { storeName: 'Z', name: 'Z', email: 'api-owner@test.local', password: 'password1' } })).status, 409);
    assert.equal((await call('POST', '/auth/register', { body: { storeName: 'Z', name: 'Z', email: 'z@test.local', password: '123' } })).status, 400);
    const raw = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
    assert.equal(raw.status, 400);
    assert.deepEqual(await raw.json(), { error: 'Request body is not valid JSON' });
    assert.equal((await call('GET', '/nothing-here', { token: owner })).status, 404);
  });

  test('barcode lookup validates input (400) before any network call', async () => {
    assert.equal((await call('GET', '/lookup/barcode/abc', { token: owner })).status, 400);
  });

  test('simulated online payment flow through the API', async () => {
    const c = (await call('POST', '/customers', { token: owner, body: { name: 'Pedro' } })).json;
    const [p] = (await call('GET', '/products', { token: owner })).json;
    await call('POST', '/sales', { token: owner, body: { payment_type: 'credit', customer_id: c.id, items: [{ product_id: p.id, quantity: 1 }] } });
    const req = await call('POST', '/payments', { token: owner, body: { customer_id: c.id, amount: 20 } });
    assert.equal(req.status, 201);
    const ref = req.json.external_id;
    assert.equal((await call('GET', `/payments/simulated/${ref}`)).status, 200);
    assert.equal((await call('POST', `/payments/simulated/${ref}/pay`)).json.status, 'paid');
    assert.equal((await call('GET', `/customers/${c.id}/ledger`, { token: owner })).json.balance, 35);
  });

  test('a GCash sale checkout creates the sale after simulated payment', async () => {
    const [p] = (await call('GET', '/products', { token: owner })).json;
    const salesBefore = (await call('GET', '/sales', { token: owner })).json;
    const req = await call('POST', '/payments/sales', {
      token: helper, body: { items: [{ product_id: p.id, quantity: 1, unit_price: 0 }] },
    });
    assert.equal(req.status, 201);
    assert.equal(req.json.amount, p.selling_price);
    assert.equal((await call('GET', '/sales', { token: owner })).json.length, salesBefore.length);

    const ref = req.json.external_id;
    assert.equal((await call('GET', `/payments/simulated/${ref}`)).json.kind, 'sale');
    const paid = await call('POST', `/payments/simulated/${ref}/pay`);
    assert.equal(paid.json.status, 'paid');
    assert.equal(paid.json.sale.payment_method, 'gcash');
    assert.equal((await call('GET', '/sales', { token: owner })).json[0].payment_method, 'gcash');
  });
});
