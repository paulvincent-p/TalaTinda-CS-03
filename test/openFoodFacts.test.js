import './_helpers.js';
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { lookupBarcode, clearBarcodeCache } from '../src/services/openFoodFacts.service.js';

const okResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe('Open Food Facts lookup (the network is always mocked)', () => {
  beforeEach(() => clearBarcodeCache());

  test('resolves with a clean product object', async () => {
    const fetchImpl = mock.fn(async () => okResponse({ status: 1, product: { product_name: 'Nutella', brands: 'Ferrero, Other', quantity: '350 g' } }));
    const p = await lookupBarcode('3017620422003', { fetchImpl });
    assert.deepEqual(p, { barcode: '3017620422003', name: 'Nutella', brand: 'Ferrero', quantity: '350 g', source: 'Open Food Facts', cached: false });
    assert.match(fetchImpl.mock.calls[0].arguments[0], /3017620422003/);
    assert.ok(fetchImpl.mock.calls[0].arguments[1].headers['User-Agent']);
  });

  test('uses the cache for a repeated barcode (only one network call)', async () => {
    const fetchImpl = mock.fn(async () => okResponse({ status: 1, product: { product_name: 'Cola' } }));
    await lookupBarcode('5449000000996', { fetchImpl });
    const again = await lookupBarcode('5449000000996', { fetchImpl });
    assert.equal(again.cached, true);
    assert.equal(fetchImpl.mock.callCount(), 1);
  });

  test('REJECTS with 404 when the product does not exist', async () => {
    const fetchImpl = mock.fn(async () => okResponse({ status: 0 }, 404));
    await assert.rejects(lookupBarcode('00000000', { fetchImpl }), (err) => err.status === 404);
  });

  test('REJECTS with a friendly 502 when the API is down', async () => {
    const fetchImpl = mock.fn(async () => { throw new Error('getaddrinfo ENOTFOUND'); });
    await assert.rejects(lookupBarcode('12345678', { fetchImpl }), (err) => err.status === 502 && /Could not reach/.test(err.message));
  });

  test('handles rate limiting (429) and bad barcodes without calling the network', async () => {
    const limited = mock.fn(async () => okResponse({}, 429));
    await assert.rejects(lookupBarcode('11111111', { fetchImpl: limited }), (err) => err.status === 429);
    const never = mock.fn();
    await assert.rejects(lookupBarcode('abc', { fetchImpl: never }), (err) => err.status === 400);
    assert.equal(never.mock.callCount(), 0);
  });

  test('works with the global fetch replaced by mock.method()', async () => {
    mock.method(globalThis, 'fetch', async () => okResponse({ status: 1, product: { product_name: 'Mocked' } }));
    const p = await lookupBarcode('22222222');
    assert.equal(p.name, 'Mocked');
    mock.restoreAll();
  });
});
