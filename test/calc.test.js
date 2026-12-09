import './_helpers.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { round2, lineTotal, saleTotal, profit, isLowStock, outstandingBalance, changeDue } from '../src/services/calc.js';

describe('lineTotal', () => {
  test('multiplies price by quantity', () => assert.equal(lineTotal(54, 2), 108));
  test('rejects a quantity below 1', () => assert.throws(() => lineTotal(54, 0), /Quantity/));
  test('boundary: quantity 1 is allowed, price 0 is allowed', () => {
    assert.equal(lineTotal(54, 1), 54);
    assert.equal(lineTotal(0, 3), 0);
  });
  test('rejects a negative price', () => assert.throws(() => lineTotal(-1, 1), /Price/));
});

describe('saleTotal', () => {
  test('adds all lines', () => assert.equal(saleTotal([{ price: 54, quantity: 2 }, { price: 28, quantity: 1 }]), 136));
  test('an empty cart totals 0 (boundary)', () => assert.equal(saleTotal([]), 0));
  test('avoids floating point errors', () => assert.equal(saleTotal([{ price: 0.1, quantity: 1 }, { price: 0.2, quantity: 1 }]), 0.3));
  test('a bad line rejects the whole sale', () => assert.throws(() => saleTotal([{ price: 5, quantity: 1 }, { price: 5, quantity: -2 }])));
});

describe('profit and rounding', () => {
  test('profit = (price - cost) x quantity', () => assert.equal(profit(46, 54, 3), 24));
  test('selling below cost gives a negative profit', () => assert.equal(profit(10, 8, 2), -4));
  test('round2 keeps two decimals', () => assert.equal(round2(1.005 + 0.0001), 1.01));
});

describe('isLowStock', () => {
  test('below the threshold is low', () => assert.equal(isLowStock(2, 5), true));
  test('well above the threshold is fine', () => assert.equal(isLowStock(20, 5), false));
  test('boundary: exactly AT the threshold is low', () => assert.equal(isLowStock(5, 5), true));
});

describe('outstandingBalance', () => {
  test('charges minus payments (500 owed, 200 paid, then 100 more)', () => {
    const entries = [{ type: 'charge', amount: 500 }, { type: 'payment', amount: 200 }];
    assert.equal(outstandingBalance(entries), 300);
    assert.equal(outstandingBalance([...entries, { type: 'payment', amount: 100 }]), 200);
  });
  test('no entries means nothing owed (boundary)', () => assert.equal(outstandingBalance([]), 0));
});

describe('changeDue', () => {
  test('returns the change', () => assert.equal(changeDue(100, 78.5), 21.5));
  test('rejects when cash is short', () => assert.throws(() => changeDue(50, 78), /less than/));
  test('boundary: exact payment gives 0 change', () => assert.equal(changeDue(78, 78), 0));
});
