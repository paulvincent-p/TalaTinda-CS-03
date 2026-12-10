import * as credit from '../services/credit.service.js';
import { listPayments } from '../services/payment.service.js';
import { id } from '../utils/validate.js';

export const list = (req, res) =>
  res.json(credit.listCustomers(req.app.locals.db, req.user.storeId, {
    search: req.query.search, includeArchived: req.user.role === 'owner' && req.query.include_archived === '1',
  }));
export const get = (req, res) => res.json(credit.getCustomer(req.app.locals.db, req.user.storeId, id(req.params.id)));
export const create = (req, res) => res.status(201).json(credit.createCustomer(req.app.locals.db, req.user.storeId, req.body));
export const remove = (req, res) => res.json(credit.removeCustomer(req.app.locals.db, req.user.storeId, id(req.params.id)));
export const update = (req, res) => res.json(credit.updateCustomer(req.app.locals.db, req.user.storeId, id(req.params.id), req.body));

export function ledger(req, res) {
  const cid = id(req.params.id);
  const result = credit.getLedger(req.app.locals.db, req.user.storeId, cid);
  res.json({ ...result, payments: listPayments(req.app.locals.db, req.user.storeId, cid) });
}

export const pay = (req, res) =>
  res.status(201).json(credit.recordPayment(req.app.locals.db, req.user.storeId, {
    customerId: id(req.body.customer_id, 'Customer'), amount: req.body.amount, note: req.body.note, userId: req.user.id,
  }));
