import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from './errors.js';
import { config } from '../config/index.js';

const MAX_BYTES = 600 * 1024; // the browser resizes photos first, so real files are far smaller
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// Accepts a data URL ("data:image/jpeg;base64,...") and checks type, size and file signature.
export function parseDataUrl(value) {
  const str = String(value || '');
  const cut = str.indexOf(';base64,');
  const mime = cut > 5 ? str.slice(5, cut) : '';
  if (!TYPES[mime]) throw new HttpError(400, 'Photo must be a JPEG, PNG or WebP image');
  const buf = Buffer.from(str.slice(cut + 8), 'base64');
  if (!buf.length) throw new HttpError(400, 'Photo is empty');
  if (buf.length > MAX_BYTES) throw new HttpError(400, 'Photo is too large (max 600 KB after resizing)');
  const ok =
    (mime === 'image/jpeg' && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ||
    (mime === 'image/png' && buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) ||
    (mime === 'image/webp' && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP');
  if (!ok) throw new HttpError(400, 'That file is not a valid image');
  return { buf, ext: TYPES[mime] };
}

export function saveImage(productId, parsed) {
  fs.mkdirSync(config.uploadDir, { recursive: true });
  const name = `p${productId}-${Date.now()}.${parsed.ext}`;
  fs.writeFileSync(path.join(config.uploadDir, name), parsed.buf);
  return name;
}

export function deleteImage(name) {
  if (!name || !/^[\w.-]+$/.test(name)) return;
  try { fs.unlinkSync(path.join(config.uploadDir, name)); } catch { /* already gone */ }
}
