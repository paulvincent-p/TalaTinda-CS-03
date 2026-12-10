import { makeStore } from './_helpers.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as inv from '../src/services/inventory.service.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('product photos', () => {
  test('a photo can be added and removed (file cleaned up)', () => {
    const { db, storeId, rice } = makeStore();
    const p = inv.updateProduct(db, storeId, rice.id, { image: PNG });
    assert.ok(p.image_url.startsWith('/uploads/p'));
    const file = path.join(process.env.UPLOAD_DIR, p.image);
    assert.equal(fs.existsSync(file), true);
    assert.equal(inv.updateProduct(db, storeId, rice.id, { remove_image: true }).image_url, null);
    assert.equal(fs.existsSync(file), false);
  });

  test('non-images and oversized files are rejected', () => {
    const { db, storeId, rice } = makeStore();
    assert.throws(() => inv.updateProduct(db, storeId, rice.id, { image: `data:image/png;base64,${Buffer.from('not a png').toString('base64')}` }), /valid image/);
    assert.throws(() => inv.updateProduct(db, storeId, rice.id, { image: 'data:text/html;base64,PGI+' }), /JPEG, PNG or WebP/);
    const big = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(700 * 1024)]).toString('base64')}`;
    assert.throws(() => inv.updateProduct(db, storeId, rice.id, { image: big }), /too large/);
  });
});
