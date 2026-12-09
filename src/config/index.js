// Settings are read when needed (not at import time) so tests and .env files can change them.
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', '..');

export const config = {
  root,
  get port() { return Number(process.env.PORT) || 3000; },
  get isProduction() { return process.env.NODE_ENV === 'production'; },
  get isTest() { return process.env.NODE_ENV === 'test'; },
  get dbPath() { return process.env.DB_PATH || path.join(root, 'data', 'talatinda.db'); },
  get uploadDir() { return process.env.UPLOAD_DIR || path.join(root, 'data', 'uploads'); },
  get logDir() { return path.join(root, 'logs'); },
  get logToFile() { return process.env.LOG_TO_FILE !== 'false' && !this.isTest; },
  get autoSeed() { return process.env.AUTO_SEED !== 'false'; },
  get corsOrigin() { return process.env.CORS_ORIGIN || false; },
  get baseUrl() { return (process.env.APP_BASE_URL || `http://localhost:${this.port}`).replace(/\/$/, ''); },
  get authSecret() {
    if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
    if (this.isProduction) throw new Error('AUTH_SECRET must be set in production');
    return 'dev-only-secret-change-me';
  },
  // 'xendit' when a test key is set, otherwise the built-in simulated checkout. 'off' disables payments.
  get paymentsMode() {
    const m = (process.env.PAYMENTS_MODE || '').toLowerCase();
    if (m === 'off') return 'off';
    if (m === 'simulate') return 'simulate';
    return process.env.XENDIT_SECRET_KEY ? 'xendit' : 'simulate';
  },
};
