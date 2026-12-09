import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { config } from './config/index.js';
import routes from './routes/index.js';
import { requestLogger } from './middleware/logger.js';
import { securityHeaders } from './middleware/security.js';
import { errorHandler } from './middleware/errorHandler.js';
import { attachListeners } from './events/listeners.js';

export function createApp(db) {
  const app = express();
  app.locals.db = db;
  app.disable('x-powered-by');
  attachListeners();

  app.use(helmet({ contentSecurityPolicy: false })); // third-party middleware (CSP is set by our own middleware below)
  app.use(securityHeaders);                          // custom middleware
  app.use(cors({ origin: config.corsOrigin }));      // third-party middleware (no cross-site access unless CORS_ORIGIN is set)
  app.use(requestLogger);                            // custom middleware
  app.use(express.json({ limit: '1mb' }));           // built-in middleware

  app.use('/api', routes);

  app.get('/architecture', (req, res) => res.sendFile(path.join(config.root, 'docs', 'architecture.html')));
  app.use('/docs', express.static(path.join(config.root, 'docs')));
  app.use('/uploads', express.static(config.uploadDir, { maxAge: '7d', fallthrough: false }));
  app.use(express.static(path.join(config.root, 'public')));

  app.use(errorHandler);
  return app;
}
