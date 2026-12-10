// Custom middleware: logs "METHOD /path status ms" for every request when the response finishes.
import { config } from '../config/index.js';
import { logLine } from '../events/listeners.js';

export function requestLogger(req, res, next) {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const line = `${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms.toFixed(1)}ms`;
    if (!config.isTest) console.log(line);
    logLine('access.log', line); // callback-based file write, does not slow the response
  });
  next();
}
