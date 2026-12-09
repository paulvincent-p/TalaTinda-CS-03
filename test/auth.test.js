import { makeStore } from './_helpers.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as auth from '../src/services/auth.service.js';

describe('authentication', () => {
  test('login works with the right password only', () => {
    const { db } = makeStore();
    const email = db.prepare('SELECT email FROM users WHERE role = ?').get('owner').email;
    const r = auth.login(db, email, 'password1');
    assert.equal(r.user.role, 'owner');
    assert.equal(auth.verifyToken(r.token).id, r.user.id);
    assert.throws(() => auth.login(db, email, 'wrong'), /Invalid/);
  });

  test('passwords are stored hashed and tampered tokens are rejected', () => {
    const { db } = makeStore();
    const row = db.prepare('SELECT email, password_hash FROM users WHERE role = ?').get('owner');
    assert.ok(row.password_hash.startsWith('scrypt$'));
    assert.ok(!row.password_hash.includes('password1'));
    const { token } = auth.login(db, row.email, 'password1');
    assert.equal(auth.verifyToken(`${token}x`), null);
  });

  test('registering creates a store, an owner and starter categories', () => {
    const { db } = makeStore();
    const r = auth.register(db, { storeName: 'New Shop', name: 'Nena', email: 'nena@test.local', password: 'password1' });
    assert.equal(r.user.role, 'owner');
    assert.equal(r.user.store_name, 'New Shop');
    const cats = db.prepare('SELECT COUNT(*) AS n FROM categories WHERE store_id = ?').get(r.user.store_id).n;
    assert.ok(cats >= 5);
  });

  test('registering rejects a duplicate email and a short password', () => {
    const { db } = makeStore();
    auth.register(db, { storeName: 'A', name: 'A', email: 'dup@test.local', password: 'password1' });
    assert.throws(() => auth.register(db, { storeName: 'B', name: 'B', email: 'DUP@test.local', password: 'password1' }), /already used/);
    assert.throws(() => auth.register(db, { storeName: 'B', name: 'B', email: 'b@test.local', password: 'short' }), /at least 8/);
  });

  test('deactivated users cannot log in; users cannot edit another store', () => {
    const a = makeStore();
    const b = makeStore();
    auth.updateUser(a.db, a.storeId, a.helper.id, { active: false }, a.owner.id);
    assert.throws(() => auth.login(a.db, a.helper.email, 'password2'), /Invalid/);
    assert.throws(() => auth.updateUser(a.db, b.storeId + 99, a.helper.id, { name: 'x' }, a.owner.id), /not found/);
  });
});
