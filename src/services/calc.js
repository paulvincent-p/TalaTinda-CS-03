// Pure business-logic helpers (no database, no network) so they are easy to unit test.
import { HttpError } from '../utils/errors.js';

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// price x quantity for one cart line
export function lineTotal(price, quantity) {
  if (!(price >= 0)) throw new HttpError(400, 'Price cannot be negative');
  if (!Number.isInteger(quantity) || quantity < 1) throw new HttpError(400, 'Quantity must be at least 1');
  return round2(price * quantity);
}

// total of an array of { price, quantity } lines
export function saleTotal(lines) {
  let total = 0;
  for (const line of lines) total = round2(total + lineTotal(line.price, line.quantity));
  return total;
}

export function profit(cost, price, quantity) {
  return round2((price - cost) * quantity);
}

// a product needs attention when its stock is AT or BELOW the threshold
export const isLowStock = (stock, threshold) => stock <= threshold;

// outstanding utang = total credit charges - total payments
export function outstandingBalance(entries) {
  return round2(entries.reduce((sum, e) => (e.type === 'charge' ? sum + e.amount : sum - e.amount), 0));
}

export function changeDue(received, total) {
  if (received < total) throw new HttpError(400, 'Cash received is less than the total');
  return round2(received - total);
}

// Share of sales per payment method, e.g. { cash: 18, gcash: 18, credit: 28 } -> [{ method, amount, percent }]
export function paymentBreakdown(totals) {
  const entries = Object.entries(totals); // [['cash', 18], ['gcash', 18], ['credit', 28]]
  const sum = entries.reduce((acc, [, amount]) => acc + amount, 0);
  return entries.map(([method, amount]) => ({ method, amount: round2(amount), percent: sum > 0 ? round2((amount / sum) * 100) : 0 }));
}
