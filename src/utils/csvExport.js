import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/index.js';

function cell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = `'${s}`; // block spreadsheet formula injection
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(columns, rows) {
  const header = columns.map((c) => cell(c.label)).join(',');
  const lines = rows.map((r) => columns.map((c) => cell(r[c.key])).join(','));
  return `${[header, ...lines].join('\r\n')}\r\n`;
}

// Saves the CSV into /exports with fs + path (non-blocking) and returns the file path.
export async function writeCsv(baseName, csv) {
  const dir = path.join(config.root, 'exports');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${baseName.replace(/[^a-z0-9_-]/gi, '_')}.csv`);
  await fs.writeFile(file, `\ufeff${csv}`, 'utf8'); // async, so the server keeps handling other requests. BOM so Excel shows the peso sign
  return file;
}
