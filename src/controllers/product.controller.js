import * as inv from '../services/inventory.service.js';
import { lookupBarcode } from '../services/openFoodFacts.service.js';
import { appEvents } from '../events/appEvents.js';
import { id } from '../utils/validate.js';

// Helpers never see cost prices.
const hide = (req, p) => {
  if (req.user.role === 'owner') return p;
  const { cost_price, ...rest } = p;
  return rest;
};

export const listCategories = (req, res) => res.json(inv.listCategories(req.app.locals.db, req.user.storeId));
export const createCategory = (req, res) => res.status(201).json(inv.createCategory(req.app.locals.db, req.user.storeId, req.body.name));

export function list(req, res) {
  const owner = req.user.role === 'owner';
  const products = inv.listProducts(req.app.locals.db, req.user.storeId, {
    search: req.query.search,
    categoryId: req.query.category_id ? id(req.query.category_id) : undefined,
    includeArchived: owner && req.query.include_archived === '1',
    lowOnly: req.query.low === '1',
  });
  res.json(products.map((p) => hide(req, p)));
}

export const get = (req, res) => res.json(hide(req, inv.getProduct(req.app.locals.db, req.user.storeId, id(req.params.id))));
export const create = (req, res) => res.status(201).json(inv.createProduct(req.app.locals.db, req.user.storeId, req.body, req.user.id));
export const update = (req, res) => res.json(inv.updateProduct(req.app.locals.db, req.user.storeId, id(req.params.id), req.body));
export const remove = (req, res) => res.json(inv.removeProduct(req.app.locals.db, req.user.storeId, id(req.params.id)));

export const adjust = (req, res) =>
  res.json(inv.adjustStock(req.app.locals.db, req.user.storeId, {
    productId: id(req.params.id), type: req.body.type, quantity: req.body.quantity, note: req.body.note, userId: req.user.id,
  }));

export const movements = (req, res) =>
  res.json(inv.listMovements(req.app.locals.db, req.user.storeId, {
    productId: req.query.product_id ? id(req.query.product_id) : undefined, limit: req.query.limit,
  }));

// Barcode lookup written as a PROMISE CHAIN (.then / .catch / .finally). Other handlers use async/await.
export function lookup(req, res, next) {
  lookupBarcode(req.params.code)
    .then((product) => res.json(product))
    .catch(next) // hands the error to the error-handling middleware
    .finally(() => appEvents.emit('lookup:done', req.params.code));
}
