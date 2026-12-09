import { createDb } from './_helpers.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { seed, isEmpty } from '../src/db/seed.js';

describe('sample data', () => {
  test('seed creates at least 20 users per role and 20 records in every main table', async () => {
    const db = createDb(':memory:');
    assert.equal(isEmpty(db), true);
    await seed(db, { log: () => {} });
    const n = (sql, ...p) => db.prepare(sql).get(...p).n;
    assert.ok(n("SELECT COUNT(*) AS n FROM users WHERE role = 'owner'") >= 20);
    assert.ok(n("SELECT COUNT(*) AS n FROM users WHERE role = 'helper'") >= 20);
    for (const t of ['stores', 'products', 'customers', 'sales', 'sale_items', 'credit_transactions', 'stock_movements', 'payments']) {
      assert.ok(n(`SELECT COUNT(*) AS n FROM ${t}`) >= 20, `${t} has fewer than 20 rows`);
    }
  });

  test('seed is skipped when data already exists, and passwords are hashed', async () => {
    const db = createDb(':memory:');
    await seed(db, { log: () => {} });
    assert.equal(await seed(db, { log: () => {} }), false);
    const { password_hash: h } = db.prepare('SELECT password_hash FROM users LIMIT 1').get();
    assert.ok(h.startsWith('scrypt$'));
  });
});
