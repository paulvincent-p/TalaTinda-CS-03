import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/index.js';

const SCHEMA = path.join(import.meta.dirname, 'schema.sql');

// Prefer better-sqlite3. If it could not be installed on this machine, fall back to Node's built-in
// sqlite (node:sqlite, Node 22.5+). Both have the same prepare().run/get/all and exec() methods we use.
async function loadDriver() {
  try {
    const mod = await import('better-sqlite3');
    new mod.default(':memory:').close(); // better-sqlite3 loads its native file lazily, so probe it now: a broken install must fall back
    return (file) => new mod.default(file);
  } catch (err) {
    try {
      const { DatabaseSync } = await import('node:sqlite');
      return (file) => new DatabaseSync(file);
    } catch {
      throw err;
    }
  }
}

const open = await loadDriver();

export function createDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = open(file);
  db.exec('PRAGMA foreign_keys = ON');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec(fs.readFileSync(SCHEMA, 'utf8'));
  return db;
}

let instance = null;
export function getDb() {
  if (!instance) instance = createDb(config.dbPath);
  return instance;
}

// Runs fn inside one database transaction: everything is saved, or nothing is.
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
    throw err;
  }
}
