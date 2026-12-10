import * as pay from '../services/payment.service.js';
import { config } from '../config/index.js';
import { id } from '../utils/validate.js';

export const mode = (req, res) => res.json({ mode: config.paymentsMode, test_mode: true });

export async function create(req, res) {
  const payment = await pay.createPaymentRequest(req.app.locals.db, req.user.storeId, {
    customerId: id(req.body.customer_id, 'Customer'), amount: req.body.amount, userId: req.user.id,
  });
  res.status(201).json(payment);
}

export async function createSale(req, res) {
  const checkout = await pay.createSalePaymentRequest(req.app.locals.db, req.user.storeId, {
    userId: req.user.id, items: req.body.items,
  });
  res.status(201).json(checkout);
}

export const webhook = (req, res) => res.json(pay.handleXenditWebhook(req.app.locals.db, req.headers, req.body));
export const simulatedInfo = (req, res) => res.json(pay.getSimulated(req.app.locals.db, req.params.ref));
export const simulatedPay = (req, res) => res.json(pay.payFromSimulated(req.app.locals.db, req.params.ref));
