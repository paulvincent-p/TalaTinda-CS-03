// Loads realistic made-up sample data: 20 stores, each with 1 owner + 1 helper (20 users per role),
// 10 products, a few customers and several sales. Run again any time with:  npm run seed
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getDb } from './database.js';
import * as auth from '../services/auth.service.js';
import * as inv from '../services/inventory.service.js';
import * as credit from '../services/credit.service.js';
import * as sales from '../services/sales.service.js';
import { markPaid } from '../services/payment.service.js';
import { now, today, addDays } from '../utils/time.js';

const STORES = 20;

// fs.readFile with a CALLBACK (Node.js callback API), wrapped in a Promise so seed() can await it.
export function loadSeedData() {
  return new Promise((resolve, reject) => {
    fs.readFile(path.join(import.meta.dirname, 'seed-data.json'), 'utf8', (err, text) => {
      if (err) return reject(err);
      try { resolve(JSON.parse(text)); } catch (parseErr) { reject(parseErr); }
    });
  });
}

// small deterministic random generator so every run creates the same data
function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const isEmpty = (db) => db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;

export async function seed(db, { log = console.log } = {}) {
  if (!isEmpty(db)) { log('Database already has users, seed skipped. Delete the database file to start fresh.'); return false; }
  const data = await loadSeedData();
  const rand = mulberry32(2026);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const between = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  const shuffled = (arr) => [...arr].sort(() => rand() - 0.5);
  const pad = (n) => String(n).padStart(2, '0');

  const backdate = (storeId, saleId, daysAgo) => {
    const ts = `${addDays(today(), -daysAgo)} ${pad(between(8, 20))}:${pad(between(0, 59))}:00`;
    db.prepare('UPDATE sales SET created_at = ? WHERE id = ?').run(ts, saleId);
    db.prepare('UPDATE credit_transactions SET created_at = ? WHERE sale_id = ?').run(ts, saleId);
    db.prepare(`UPDATE stock_movements SET created_at = ? WHERE store_id = ? AND note = ?`).run(ts, storeId, `Sale #${saleId}`);
  };

  for (let n = 1; n <= STORES; n++) {
    const tag = pad(n);
    const owner = auth.register(db, {
      storeName: data.storeNames[n - 1], name: `${pick(data.firstNames)} ${pick(data.lastNames)}`,
      email: `owner${tag}@talatinda.test`, password: 'owner1234',
    }).user;
    const helper = auth.createUser(db, owner.store_id, {
      name: `${pick(data.firstNames)} ${pick(data.lastNames)}`, email: `helper${tag}@talatinda.test`, password: 'helper1234', role: 'helper',
    });
    const storeId = owner.store_id;
    const cats = new Map(inv.listCategories(db, storeId).map((c) => [c.name, c.id]));

    const products = shuffled(data.products).slice(0, 10).map((p, i) => inv.createProduct(db, storeId, {
      name: p.name, category_id: cats.get(p.category), cost_price: p.cost, selling_price: p.price, low_stock_threshold: p.threshold,
      initial_stock: i === 0 ? Math.max(1, p.threshold - 2) : between(p.threshold + 6, p.threshold + 50), // first product starts low
      barcode: p.barcode || `48${tag}0000${String(i).padStart(2, '0')}${String(data.products.indexOf(p)).padStart(2, '0')}`.slice(0, 13).padEnd(13, '0'),
    }, owner.id));

    const customers = [];
    for (let c = 0; c < between(3, 4); c++) {
      customers.push(credit.createCustomer(db, storeId, {
        name: `${pick(data.firstNames)} ${pick(data.lastNames)}`, phone: `09${between(10, 99)}${between(1000000, 9999999)}`, address: pick(data.purok),
      }));
    }

    for (let s = 0; s < between(4, 6); s++) {
      const lines = shuffled(products.slice(1)).slice(0, between(1, 3)).map((p) => ({ product_id: p.id, quantity: between(1, 3) }));
      const onCredit = s === 0 || rand() < 0.4; // the first sale is always utang so every store has a balance
      const sale = sales.createSale(db, storeId, {
        userId: rand() < 0.5 ? helper.id : owner.id, paymentType: onCredit ? 'credit' : 'cash',
        customerId: onCredit ? customers[s % customers.length].id : null, items: lines,
      });
      backdate(storeId, sale.id, s === 0 ? 0 : between(0, 13));
    }

    // one customer pays part of their utang through a (simulated) online payment
    const debtor = credit.listCustomers(db, storeId).find((c) => c.balance > 0);
    if (debtor) {
      const amount = Math.max(1, Math.floor(debtor.balance / 2));
      const ref = `seed-${storeId}-${debtor.id}`;
      db.prepare(`INSERT INTO payments (store_id, customer_id, amount, provider, external_id, status, invoice_url, created_by, created_at)
                  VALUES (?,?,?,?,?,'pending',?,?,?)`).run(storeId, debtor.id, amount, 'simulated', ref, `/pay-demo.html?ref=${ref}`, owner.id, now());
      markPaid(db, ref);
    }
  }

  const count = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  log('Seeded sample data:');
  for (const t of ['stores', 'users', 'products', 'customers', 'sales', 'sale_items', 'credit_transactions', 'stock_movements', 'payments']) log(`  ${t.padEnd(20)} ${count(t)}`);
  log('Test logins (password in brackets): owner01@talatinda.test [owner1234], helper01@talatinda.test [helper1234] ... up to 20.');
  return true;
}

// `npm run seed`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await seed(getDb());
}
