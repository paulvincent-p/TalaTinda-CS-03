import './_helpers.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { str, num, int, barcode, email, password } from '../src/utils/validate.js';

describe('validators', () => {
  test('str trims and returns text', () => assert.equal(str('  Rice ', 'Name'), 'Rice'));
  test('str rejects empty required text', () => assert.throws(() => str('  ', 'Name'), /Name is required/));
  test('str boundary: exactly max length passes, one more fails', () => {
    assert.equal(str('a'.repeat(5), 'X', { max: 5 }).length, 5);
    assert.throws(() => str('a'.repeat(6), 'X', { max: 5 }), /too long/);
  });
  test('num rounds to 2 decimals and rejects text', () => {
    assert.equal(num('12.345', 'Price'), 12.35);
    assert.throws(() => num('abc', 'Price'), /number/);
  });
  test('num boundary: the minimum itself is allowed', () => {
    assert.equal(num(0, 'Price'), 0);
    assert.throws(() => num(-0.01, 'Price'), /at least/);
  });
  test('int rejects decimals', () => assert.throws(() => int(1.5, 'Qty'), /whole number/));
  test('barcode: valid, empty and invalid', () => {
    assert.equal(barcode('3017620422003'), '3017620422003');
    assert.equal(barcode(''), null);
    assert.throws(() => barcode('12ab'), /8 to 14 digits/);
  });
  test('email and password rules', () => {
    assert.equal(email(' A@B.Com '), 'a@b.com');
    assert.throws(() => email('not-an-email'), /valid email/);
    assert.equal(password('12345678'), '12345678');
    assert.throws(() => password('1234567'), /at least 8/);
  });
});
