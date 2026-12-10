/**
 * SQLite-WASM (`sql.js`) engine loader and relational schema manager.
 *
 * Works seamlessly in both:
 * - Browser: loads `/sql-wasm.wasm` from local `public/` assets (zero external CDN).
 * - Node / Vitest: resolves `node_modules/sql.js/dist/sql-wasm.wasm` locally.
 */

import initSqlJs from 'sql.js';
import type { Database, SqlJsConfig, SqlJsStatic } from 'sql.js';

export const SCHEMA_VERSION = 1;

interface NodeProcessLike {
  versions?: { node?: string };
  cwd?: () => string;
}

interface NodeModuleLike {
  createRequire: (url: string) => {
    resolve: (specifier: string) => string;
  };
}

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

function getNodeProcess(): NodeProcessLike | undefined {
  return (globalThis as { process?: NodeProcessLike }).process;
}

export function isNodeRuntime(): boolean {
  const proc = getNodeProcess();
  return typeof window === 'undefined' || Boolean(proc?.versions?.node);
}

async function resolveNodeWasmPath(): Promise<string> {
  try {
    const moduleSpecifier = 'node:module';
    const mod = (await import(/* @vite-ignore */ moduleSpecifier)) as NodeModuleLike;
    const req = mod.createRequire(import.meta.url);
    return req.resolve('sql.js/dist/sql-wasm.wasm');
  } catch {
    const proc = getNodeProcess();
    const cwd = typeof proc?.cwd === 'function' ? proc.cwd() : '.';
    return `${cwd}/node_modules/sql.js/dist/sql-wasm.wasm`;
  }
}

function getInitSqlJsFn(): (config?: SqlJsConfig) => Promise<SqlJsStatic> {
  if (typeof initSqlJs === 'function') {
    return initSqlJs;
  }
  const maybeDefault = (initSqlJs as unknown as { default?: typeof initSqlJs }).default;
  if (typeof maybeDefault === 'function') {
    return maybeDefault;
  }
  throw new Error('Failed to resolve sql.js initializer function.');
}

/**
 * Loads and caches the `sql.js` WebAssembly module.
 */
export async function loadSqlJs(): Promise<SqlJsStatic> {
  if (sqlJsPromise) {
    return sqlJsPromise;
  }

  const initFn = getInitSqlJsFn();

  sqlJsPromise = (async () => {
    if (isNodeRuntime()) {
      const wasmPath = await resolveNodeWasmPath();
      return initFn({
        locateFile: () => wasmPath,
      });
    }

    return initFn({
      locateFile: () => '/sql-wasm.wasm',
    });
  })().catch((error: unknown) => {
    sqlJsPromise = null;
    throw error;
  });

  return sqlJsPromise;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  amount REAL NOT NULL,
  raw_description TEXT NOT NULL,
  merchant TEXT NOT NULL,
  category TEXT NOT NULL,
  account_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);

CREATE TABLE IF NOT EXISTS recurring_rules (
  id TEXT PRIMARY KEY,
  merchant TEXT NOT NULL,
  category TEXT NOT NULL,
  amount REAL NOT NULL,
  cadence TEXT NOT NULL,
  next_date TEXT NOT NULL,
  active INTEGER NOT NULL,
  confidence REAL NOT NULL,
  is_auto_detected INTEGER NOT NULL,
  day_shift_override INTEGER NOT NULL DEFAULT 0,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS what_if_items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  type TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  amount REAL NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT,
  cadence TEXT,
  debt_balance REAL,
  debt_apr REAL,
  debt_min_payment REAL,
  color TEXT
);

CREATE TABLE IF NOT EXISTS price_hikes (
  id TEXT PRIMARY KEY,
  merchant TEXT NOT NULL,
  previous_amount REAL NOT NULL,
  current_amount REAL NOT NULL,
  delta_amount REAL NOT NULL,
  delta_percent REAL NOT NULL,
  detected_date TEXT NOT NULL,
  annualized_impact REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  enabled_what_if_ids TEXT NOT NULL,
  amount_overrides TEXT,
  weekly_variable_spend REAL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  balance REAL NOT NULL,
  apy REAL,
  apr REAL,
  credit_limit REAL,
  due_day INTEGER,
  is_primary INTEGER NOT NULL DEFAULT 0
);
`;

/**
 * Ensures all TideLine tables, indexes, and schema metadata exist in the SQLite database.
 */
export function ensureSchema(db: Database): void {
  db.run(SCHEMA_SQL);
  const stmt = db.prepare(
    'INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)',
  );
  try {
    stmt.run(['schema_version', String(SCHEMA_VERSION)]);
  } finally {
    stmt.free();
  }
}

/**
 * Runs a synchronous callback inside a SQLite transaction, rolling back on error.
 */
export function runInTransaction<T>(db: Database, fn: () => T): T {
  db.run('BEGIN TRANSACTION');
  try {
    const result = fn();
    db.run('COMMIT');
    return result;
  } catch (error) {
    try {
      db.run('ROLLBACK');
    } catch {
      // Ignore rollback error if transaction is already closed.
    }
    throw error;
  }
}
