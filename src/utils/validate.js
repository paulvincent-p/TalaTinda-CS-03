import { HttpError } from './errors.js';

const bad = (message) => new HttpError(400, message);

export function str(value, name, { required = true, max = 120 } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (required) throw bad(`${name} is required`);
    return null;
  }
  const s = String(value).trim();
  if (s.length > max) throw bad(`${name} is too long`);
  return s;
}

export function num(value, name, { min = 0 } = {}) {
  const n = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(n)) throw bad(`${name} must be a number`);
  if (n < min) throw bad(`${name} must be at least ${min}`);
  return Math.round(n * 100) / 100;
}

export function int(value, name, { min = 0 } = {}) {
  const n = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isInteger(n)) throw bad(`${name} must be a whole number`);
  if (n < min) throw bad(`${name} must be at least ${min}`);
  return n;
}

export const id = (value, name = 'id') => int(value, name, { min: 1 });

export function barcode(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const s = String(value).trim();
  if (!/^\d{8,14}$/.test(s)) throw bad('Barcode must be 8 to 14 digits');
  return s;
}

export const email = (value) => {
  const s = str(value, 'Email', { max: 160 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('Enter a valid email address');
  return s;
};

export const password = (value) => {
  if (typeof value !== 'string' || value.length < 8) throw bad('Password must be at least 8 characters');
  return value;
};
