import * as sales from '../services/sales.service.js';
import { id } from '../utils/validate.js';

export const create = (req, res) =>
  res.status(201).json(sales.createSale(req.app.locals.db, req.user.storeId, {
    userId: req.user.id, paymentType: req.body.payment_type, customerId: req.body.customer_id, items: req.body.items,
  }));
export const list = (req, res) =>
  res.json(sales.listSales(req.app.locals.db, req.user.storeId, { date: req.query.date, from: req.query.from, to: req.query.to, limit: req.query.limit }));
export const get = (req, res) => res.json(sales.getSale(req.app.locals.db, req.user.storeId, id(req.params.id)));
