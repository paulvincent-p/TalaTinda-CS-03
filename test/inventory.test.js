import { makeStore } from './_helpers.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as inv from '../src/services/inventory.service.js';
import * as sales from '../src/services/sales.service.js';

describe('products and stock', () => {
  test('low-stock products are flagged at or below the threshold', () => {
    const { db, storeId, rice, soap } = makeStore();
    assert.equal(inv.getProduct(db, storeId, rice.id).low_stock, false);
    assert.equal(inv.getProduct(db, storeId, soap.id).low_stock, true);
    assert.equal(inv.listProducts(db, storeId, { lowOnly: true }).length, 1);
  });

  test('stock-in increases stock and is logged', () => {
    const { db, storeId, owner, rice } = makeStore();
    assert.equal(inv.adjustStock(db, storeId, { productId: rice.id, type: 'stock_in', quantity: 5, userId: owner.id }).stock, 15);
    const log = inv.listMovements(db, storeId, { productId: rice.id });
    assert.equal(log[0].type, 'stock_in');
    assert.equal(log[0].stock_after, 15);
  });

  test('adjustments need a note and cannot make stock negative', () => {
    const { db, storeId, owner, rice } = makeStore();
    assert.throws(() => inv.adjustStock(db, storeId, { productId: rice.id, type: 'adjustment', quantity: -1, userId: owner.id }), /note/i);
    assert.throws(() => inv.adjustStock(db, storeId, { productId: rice.id, type: 'adjustment', quantity: -99, note: 'oops', userId: owner.id }), /below zero/);
  });

  test('boundary: removing exactly all stock is allowed', () => {
    const { db, storeId, owner, soap } = makeStore();
    assert.equal(inv.adjustStock(db, storeId, { productId: soap.id, type: 'adjustment', quantity: -2, note: 'all damaged', userId: owner.id }).stock, 0);
  });

  test('products with history are archived, not deleted', () => {
    const { db, storeId, owner, rice } = makeStore();
    sales.createSale(db, storeId, { userId: owner.id, paymentType: 'cash', items: [{ product_id: rice.id, quantity: 1 }] });
    assert.deepEqual(inv.removeProduct(db, storeId, rice.id), { archived: true, deleted: false });
    assert.equal(inv.listProducts(db, storeId).length, 1);
  });

  test('a barcode can only be used once per store', () => {
    const { db, storeId, owner } = makeStore();
    inv.createProduct(db, storeId, { name: 'A', selling_price: 1, barcode: '3017620422003' }, owner.id);
    assert.throws(() => inv.createProduct(db, storeId, { name: 'B', selling_price: 1, barcode: '3017620422003' }, owner.id), /barcode/);
    assert.throws(() => inv.createProduct(db, storeId, { name: 'C', selling_price: 1, barcode: '12' }, owner.id), /8 to 14/);
  });

  test('stores cannot see each other\'s products', () => {
    const a = makeStore();
    const b = makeStore();
    assert.equal(inv.listProducts(b.db, b.storeId).length, 2);
    assert.throws(() => inv.getProduct(a.db, a.storeId + 50, a.rice.id), /not found/);
  });
});
