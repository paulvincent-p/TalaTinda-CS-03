import { makeStore } from './_helpers.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as sales from '../src/services/sales.service.js';
import * as credit from '../src/services/credit.service.js';

function withDebt() {
  const ctx = makeStore();
  const c = credit.createCustomer(ctx.db, ctx.storeId, { name: 'Pedro' });
  sales.createSale(ctx.db, ctx.storeId, { userId: ctx.helper.id, paymentType: 'credit', customerId: c.id, items: [{ product_id: ctx.rice.id, quantity: 10 }] }); // 540 owed
  return { ...ctx, c };
}

describe('credit (utang) ledger', () => {
  test('a credit sale requires a customer', () => {
    const { db, storeId, helper, rice } = makeStore();
    assert.throws(() => sales.createSale(db, storeId, { userId: helper.id, paymentType: 'credit', items: [{ product_id: rice.id, quantity: 1 }] }), /customer/i);
  });

  test('balance = credit charges - payments (partial, then more)', () => {
    const { db, storeId, owner, c } = withDebt();
    assert.equal(credit.getBalance(db, storeId, c.id), 540);
    credit.recordPayment(db, storeId, { customerId: c.id, amount: 200, userId: owner.id });
    assert.equal(credit.getBalance(db, storeId, c.id), 340);
    credit.recordPayment(db, storeId, { customerId: c.id, amount: 100, userId: owner.id });
    assert.equal(credit.getBalance(db, storeId, c.id), 240);
  });

  test('payments cannot exceed the balance or be zero', () => {
    const { db, storeId, owner, c } = withDebt();
    assert.throws(() => credit.recordPayment(db, storeId, { customerId: c.id, amount: 541, userId: owner.id }), /exceeds/);
    assert.throws(() => credit.recordPayment(db, storeId, { customerId: c.id, amount: 0, userId: owner.id }));
  });

  test('boundary: paying the exact balance settles the account', () => {
    const { db, storeId, owner, c } = withDebt();
    credit.recordPayment(db, storeId, { customerId: c.id, amount: 540, userId: owner.id });
    assert.equal(credit.getBalance(db, storeId, c.id), 0);
    assert.throws(() => credit.recordPayment(db, storeId, { customerId: c.id, amount: 1, userId: owner.id }), /no outstanding/);
  });

  test('the ledger shows a running balance, newest first', () => {
    const { db, storeId, owner, c } = withDebt();
    credit.recordPayment(db, storeId, { customerId: c.id, amount: 40, userId: owner.id });
    const ledger = credit.getLedger(db, storeId, c.id);
    assert.equal(ledger.balance, 500);
    assert.equal(ledger.transactions[0].type, 'payment');
    assert.equal(ledger.transactions[0].balance_after, 500);
  });

  test('a customer with an unpaid balance cannot be archived; another store cannot see them', () => {
    const { db, storeId, c } = withDebt();
    assert.throws(() => credit.updateCustomer(db, storeId, c.id, { archived: true }), /unpaid/);
    assert.throws(() => credit.getCustomer(db, storeId + 1, c.id), /not found/);
  });
});
