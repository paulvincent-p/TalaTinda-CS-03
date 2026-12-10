import fs from 'node:fs';
import path from 'node:path';
import { appEvents } from './appEvents.js';
import { config } from '../config/index.js';

// fs.appendFile with a CALLBACK (Node.js callback API): the callback runs when the write finishes,
// and the request handler never waits for it (non-blocking).
export function logLine(fileName, text, callback = () => {}) {
  if (!config.logToFile) return callback(null);
  fs.mkdir(config.logDir, { recursive: true }, (mkdirErr) => {
    if (mkdirErr) return callback(mkdirErr);
    fs.appendFile(path.join(config.logDir, fileName), `${new Date().toISOString()} ${text}\n`, callback);
  });
}

let attached = false;
export function attachListeners() {
  if (attached) return;
  attached = true;
  appEvents.on('sale:created', (sale) => {
    logLine('events.log', `sale #${sale.id} store=${sale.store_id} total=${sale.total} type=${sale.payment_method || sale.payment_type}`, (err) => {
      if (err) console.error('Could not write event log:', err.message);
    });
  });
  appEvents.on('stock:low', (p) => {
    if (!config.isTest) console.warn(`Low stock: ${p.name} has ${p.stock} left`);
    logLine('events.log', `low-stock product=${p.id} name="${p.name}" stock=${p.stock}`);
  });
  appEvents.on('payment:paid', (p) => logLine('events.log', `payment ${p.external_id} paid amount=${p.amount}`));
}
