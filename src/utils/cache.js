// Tiny in-memory cache with an expiry time. Used so repeated lookups do not hit free API limits.
export function createTtlCache(ttlMs = 10 * 60 * 1000, max = 500) {
  const store = new Map();
  return {
    get(key) {
      const hit = store.get(key);
      if (!hit) return undefined;
      if (hit.expires < Date.now()) { store.delete(key); return undefined; }
      return hit.value;
    },
    set(key, value) {
      if (store.size >= max) store.delete(store.keys().next().value); // drop the oldest entry
      store.set(key, { value, expires: Date.now() + ttlMs });
    },
    clear() { store.clear(); },
  };
}
