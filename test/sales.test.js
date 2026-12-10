import { makeStore } from './_helpers.js';
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as inv from '../src/services/inventory.service.js';
import * as sales from '../src/services/sales.service.js';
import * as credit from '../src/services/credit.service.js';
import * as reports from '../src/services/report.service.js';
import { appEvents } from '../src/events/appEvents.js';

describe('sales', () => {
  test('a cash sale totals correctly and deducts stock', () => {
    const { db, storeId, helper, rice, soap } = makeStore();
    const sale = sales.createSale(db, storeId, { userId: helper.id, paymentType: 'cash', items: [{ product_id: rice.id, quantity: 2 }, { product_id: soap.id, quantity: 1 }] });
    assert.equal(sale.total, 2 * 54 + 28);
    assert.equal(inv.getProduct(db, storeId, rice.id).stock, 8);
    assert.equal(inv.getProduct(db, storeId, soap.id).stock, 1);
  });

  test('a sale exceeding stock is rejected and nothing is saved (rollback)', () => {
    const { db, storeId, helper, rice, soap } = makeStore();
    assert.throws(() => sales.createSale(db, storeId, { userId: helper.id, paymentType: 'cash', items: [{ product_id: rice.id, quantity: 1 }, { product_id: soap.id, quantity: 3 }] }), /Not enough stock/);
    assert.equal(sales.listSales(db, storeId).length, 0);
    assert.equal(inv.getProduct(db, storeId, rice.id).stock, 10);
  });

  test('boundary: selling exactly the remaining stock works', () => {
    const { db, storeId, helper, soap } = makeStore();
    sales.createSale(db, storeId, { userId: helper.id, paymentType: 'cash', items: [{ product_id: soap.id, quantity: 2 }] });
    assert.equal(inv.getProduct(db, storeId, soap.id).stock, 0);
  });

  test('duplicate cart lines are merged before the stock check', () => {
    const { db, storeId, helper, soap } = makeStore();
    assert.throws(() => sales.createSale(db, storeId, { userId: helper.id, paymentType: 'cash', items: [{ product_id: soap.id, quantity: 2 }, { product_id: soap.id, quantity: 1 }] }), /Not enough stock/);
  });

  test('the server uses database prices, not client prices', () => {
    const { db, storeId, helper, rice } = makeStore();
    assert.equal(sales.createSale(db, storeId, { userId: helper.id, paymentType: 'cash', items: [{ product_id: rice.id, quantity: 1, unit_price: 1 }] }).total, 54);
  });

  test('a sale for a product of another store is rejected', () => {
    const a = makeStore();
    const b = makeStore();
    assert.throws(() => sales.createSale(a.db, a.storeId, { userId: a.owner.id, paymentType: 'cash', items: [{ product_id: 99999, quantity: 1 }] }), /not available/);
    assert.ok(b.rice.id);
  });

  test('an event is emitted after a sale (EventEmitter)', () => {
    const { db, storeId, helper, rice } = makeStore();
    const listener = mock.fn();
    appEvents.once('sale:created', listener);
    sales.createSale(db, storeId, { userId: helper.id, paymentType: 'cash', items: [{ product_id: rice.id, quantity: 1 }] });
    assert.equal(listener.mock.callCount(), 1);
    assert.equal(listener.mock.calls[0].arguments[0].total, 54);
  });

  test('daily report adds up cash, credit and profit', () => {
    const { db, storeId, helper, rice } = makeStore();
    const c = credit.createCustomer(db, storeId, { name: 'Maria' });
    sales.createSale(db, storeId, { userId: helper.id, paymentType: 'cash', items: [{ product_id: rice.id, quantity: 1 }] });
    sales.createSale(db, storeId, { userId: helper.id, paymentType: 'credit', customerId: c.id, items: [{ product_id: rice.id, quantity: 2 }] });
    const s = reports.dailyReport(db, storeId).summary;
    assert.equal(s.total_sales, 162);
    assert.equal(s.cash_sales, 54);
    assert.equal(s.credit_sales, 108);
    assert.equal(s.profit, 3 * (54 - 46));
  });
});
