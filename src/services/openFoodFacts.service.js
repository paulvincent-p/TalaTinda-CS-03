// External API #1: Open Food Facts (free, no key). Looks up a product name from a barcode.
// Docs: https://world.openfoodfacts.org/data   Rules: send a User-Agent, cache results, handle failures.
import { HttpError } from '../utils/errors.js';
import { createTtlCache } from '../utils/cache.js';

const BASE = 'https://world.openfoodfacts.org/api/v2/product';
const cache = createTtlCache(60 * 60 * 1000); // product data rarely changes: cache for 1 hour
export const clearBarcodeCache = () => cache.clear();

// ASYNC on purpose: it waits for the network. Callers use async/await (or .then/.catch/.finally).
export async function lookupBarcode(code, { fetchImpl = globalThis.fetch } = {}) {
  if (!/^\d{8,14}$/.test(String(code))) throw new HttpError(400, 'Barcode must be 8 to 14 digits');
  const cached = cache.get(code);
  if (cached) return { ...cached, cached: true };

  let res;
  try {
    res = await fetchImpl(`${BASE}/${code}.json?fields=product_name,brands,quantity`, {
      headers: { 'User-Agent': 'TalaTinda/1.0 (student project; sari-sari store inventory)' },
      signal: AbortSignal.timeout(5000), // never wait more than 5 seconds
    });
  } catch {
    // network down, DNS failure or timeout: show a friendly message instead of crashing
    throw new HttpError(502, 'Could not reach Open Food Facts right now. You can type the product name yourself.');
  }
  if (res.status === 404) throw new HttpError(404, 'No product found for that barcode');
  if (res.status === 429) throw new HttpError(429, 'Too many lookups. Please wait a moment and try again.');
  if (!res.ok) throw new HttpError(502, `Open Food Facts returned an error (${res.status})`);

  const data = await res.json();
  const name = data?.product?.product_name?.trim();
  if (data?.status === 0 || !name) throw new HttpError(404, 'No product found for that barcode');

  const result = {
    barcode: String(code),
    name,
    brand: data.product.brands ? data.product.brands.split(',')[0].trim() : null,
    quantity: data.product.quantity || null,
    source: 'Open Food Facts',
  };
  cache.set(code, result);
  return { ...result, cached: false };
}
