// Shared test setup. Imported first by every test file so NODE_ENV=test is set before the app code runs.
process.env.NODE_ENV = 'test';
process.env.UPLOAD_DIR = process.env.UPLOAD_DIR || `${process.env.TMPDIR || '/tmp'}/talatinda-test-uploads`;
process.env.PAYMENTS_MODE = '';
delete process.env.XENDIT_SECRET_KEY;

const { createDb } = await import('../src/db/database.js');
const auth = await import('../src/services/auth.service.js');
const inv = await import('../src/services/inventory.service.js');

let counter = 0;

// A fresh in-memory database with one store, an owner, a helper and two products.
export function makeStore(db = createDb(':memory:')) {
  counter += 1;
  const reg = auth.register(db, { storeName: `Test Store ${counter}`, name: 'Owner One', email: `owner${counter}@test.local`, password: 'password1' });
  const storeId = reg.user.store_id;
  const owner = reg.user;
  const helper = auth.createUser(db, storeId, { name: 'Helper One', email: `helper${counter}@test.local`, password: 'password2', role: 'helper' });
  const rice = inv.createProduct(db, storeId, { name: 'Rice', cost_price: 46, selling_price: 54, initial_stock: 10, low_stock_threshold: 3 }, owner.id);
  const soap = inv.createProduct(db, storeId, { name: 'Soap', cost_price: 22, selling_price: 28, initial_stock: 2, low_stock_threshold: 5 }, owner.id);
  return { db, storeId, owner, helper, rice, soap, token: reg.token };
}

export { createDb };
