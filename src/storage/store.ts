/**
 * Production SQLite-WASM (`sql.js`) store implementing `TideLineStoreApi`
 * with serialized local persistence (OPFS -> IndexedDB -> Memory) and
 * PBKDF2-SHA256 + AES-256-GCM encrypted backup export/import.
 */

import type { Database, SqlValue } from 'sql.js';
import type {
  Account,
  AccountType,
  AppSettings,
  BackupEnvelope,
  Cadence,
  FullAppState,
  HorizonDays,
  ImportedTransactionDraft,
  PriceHikeAlert,
  RecurringRule,
  SavedPlan,
  ThemeMode,
  Transaction,
  TransactionSource,
  WhatIfItem,
  WhatIfType,
} from '../types/domain';
import type {
  AddTransactionsResult,
  PersistenceBackend,
  TideLineStoreApi,
} from '../types/contracts';
import { decryptBackupState, encryptBackupState } from './crypto';
import {
  createPersistenceAdapter,
  type PersistenceAdapter,
} from './persistence';
import {
  ensureSchema,
  loadSqlJs,
  runInTransaction,
  SCHEMA_VERSION,
} from './sqlite';

const META_KEY_SETTINGS = 'settings';
const META_KEY_SCHEMA_VERSION = 'schema_version';

export interface TideLineStoreOptions {
  /** Optional persistence adapter override (primarily for deterministic testing). */
  adapter?: PersistenceAdapter;
}

export function createDefaultSettings(): AppSettings {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return {
    startingBalance: 0,
    balanceAsOfDate: `${y}-${m}-${d}`,
    safetyBuffer: 500,
    horizonDays: 90,
    currency: 'USD',
    activePersona: null,
    theme: 'light',
  };
}

function generateId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function queryRows<T>(
  db: Database,
  sql: string,
  mapRow: (row: Record<string, SqlValue>) => T,
  params?: SqlValue[],
): T[] {
  const stmt = db.prepare(sql);
  const results: T[] = [];
  try {
    if (params && params.length > 0) {
      stmt.bind(params);
    }
    while (stmt.step()) {
      results.push(mapRow(stmt.getAsObject()));
    }
  } finally {
    stmt.free();
  }
  return results;
}

function parseSettings(rawJson: string | null): AppSettings {
  const defaults = createDefaultSettings();
  if (!rawJson) {
    return defaults;
  }
  try {
    const parsed = JSON.parse(rawJson) as Partial<AppSettings>;
    const horizon: HorizonDays =
      parsed.horizonDays === 90 || parsed.horizonDays === 180 || parsed.horizonDays === 365
        ? parsed.horizonDays
        : defaults.horizonDays;
    const theme: ThemeMode =
      parsed.theme === 'dark' || parsed.theme === 'light'
        ? parsed.theme
        : defaults.theme;

    const settings: AppSettings = {
      startingBalance:
        typeof parsed.startingBalance === 'number' && Number.isFinite(parsed.startingBalance)
          ? parsed.startingBalance
          : defaults.startingBalance,
      balanceAsOfDate:
        typeof parsed.balanceAsOfDate === 'string' && parsed.balanceAsOfDate.length > 0
          ? parsed.balanceAsOfDate
          : defaults.balanceAsOfDate,
      safetyBuffer:
        typeof parsed.safetyBuffer === 'number' && Number.isFinite(parsed.safetyBuffer)
          ? parsed.safetyBuffer
          : defaults.safetyBuffer,
      horizonDays: horizon,
      currency:
        typeof parsed.currency === 'string' && parsed.currency.length > 0
          ? parsed.currency
          : defaults.currency,
      activePersona:
        typeof parsed.activePersona === 'string' || parsed.activePersona === null
          ? parsed.activePersona
          : defaults.activePersona,
      theme,
    };

    if (
      typeof parsed.weeklyVariableSpend === 'number' &&
      Number.isFinite(parsed.weeklyVariableSpend)
    ) {
      settings.weeklyVariableSpend = parsed.weeklyVariableSpend;
    }
    if (
      typeof parsed.lastReconciledAt === 'string' &&
      parsed.lastReconciledAt.length > 0
    ) {
      settings.lastReconciledAt = parsed.lastReconciledAt;
    }
    if (
      typeof parsed.lastReconciledVariance === 'number' &&
      Number.isFinite(parsed.lastReconciledVariance)
    ) {
      settings.lastReconciledVariance = parsed.lastReconciledVariance;
    }

    return settings;
  } catch {
    return defaults;
  }
}

export class TideLineStore implements TideLineStoreApi {
  private readonly customAdapter?: PersistenceAdapter;
  private adapter: PersistenceAdapter | null = null;
  private db: Database | null = null;
  private initPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(options: TideLineStoreOptions = {}) {
    this.customAdapter = options.adapter;
  }

  async init(): Promise<void> {
    if (this.db) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.closed = false;
    this.initPromise = (async () => {
      const [SQL, adapter] = await Promise.all([
        loadSqlJs(),
        this.customAdapter ? Promise.resolve(this.customAdapter) : createPersistenceAdapter(),
      ]);

      this.adapter = adapter;
      const savedBytes = await adapter.load();

      let database: Database;
      if (savedBytes && savedBytes.byteLength > 0) {
        let candidate: Database | null = null;
        try {
          candidate = new SQL.Database(savedBytes);
          ensureSchema(candidate);
          database = candidate;
        } catch {
          // Recover cleanly if persisted bytes were corrupted (SQLite validates header lazily on first query).
          try {
            candidate?.close();
          } catch {
            // Ignore cleanup failure on corrupted database handle.
          }
          database = new SQL.Database();
          ensureSchema(database);
        }
      } else {
        database = new SQL.Database();
        ensureSchema(database);
      }

      this.db = database;
    })().finally(() => {
      this.initPromise = null;
    });

    return this.initPromise;
  }

  private async ensureDb(): Promise<Database> {
    if (this.closed) {
      throw new Error('TideLineStore has been closed.');
    }
    if (!this.db) {
      await this.init();
    }
    if (!this.db) {
      throw new Error('TideLineStore failed to initialize SQLite database.');
    }
    return this.db;
  }

  /**
   * Serializes SQLite snapshot writes through a promise queue so rapid edits
   * never interleave or corrupt OPFS / IndexedDB persistence.
   */
  private persist(): Promise<void> {
    const db = this.db;
    const adapter = this.adapter;
    if (!db || !adapter) {
      return Promise.resolve();
    }

    const bytes = db.export();
    const nextWrite = this.writeQueue.then(
      () => adapter.save(bytes),
      () => adapter.save(bytes),
    );
    this.writeQueue = nextWrite.catch(() => {
      // Keep the write queue chain alive after a failed write.
    });
    return nextWrite;
  }

  async loadState(): Promise<FullAppState> {
    const db = await this.ensureDb();

    const metaRows = queryRows(
      db,
      'SELECT value FROM meta WHERE key = ?',
      (row) => (typeof row.value === 'string' ? row.value : null),
      [META_KEY_SETTINGS],
    );
    const settings = parseSettings(metaRows[0] ?? null);

    const transactions = queryRows<Transaction>(
      db,
      `SELECT id, date, amount, raw_description, merchant, category, account_id, fingerprint, source
       FROM transactions
       ORDER BY date DESC, rowid ASC`,
      (row) => ({
        id: String(row.id),
        date: String(row.date),
        amount: Number(row.amount),
        rawDescription: String(row.raw_description),
        merchant: String(row.merchant),
        category: String(row.category),
        accountId: String(row.account_id),
        fingerprint: String(row.fingerprint),
        source: String(row.source) as TransactionSource,
      }),
    );

    const recurringRules = queryRows<RecurringRule>(
      db,
      `SELECT id, merchant, category, amount, cadence, next_date, active, confidence,
              is_auto_detected, day_shift_override, notes
       FROM recurring_rules
       ORDER BY rowid ASC`,
      (row) => {
        const rule: RecurringRule = {
          id: String(row.id),
          merchant: String(row.merchant),
          category: String(row.category),
          amount: Number(row.amount),
          cadence: String(row.cadence) as Cadence,
          nextDate: String(row.next_date),
          active: Number(row.active) !== 0,
          confidence: Number(row.confidence),
          isAutoDetected: Number(row.is_auto_detected) !== 0,
          dayShiftOverride: Number(row.day_shift_override ?? 0),
        };
        if (row.notes !== null && row.notes !== undefined) {
          rule.notes = String(row.notes);
        }
        return rule;
      },
    );

    const whatIfItems = queryRows<WhatIfItem>(
      db,
      `SELECT id, title, type, enabled, amount, start_date, end_date, cadence,
              debt_balance, debt_apr, debt_min_payment, color
       FROM what_if_items
       ORDER BY rowid ASC`,
      (row) => {
        const item: WhatIfItem = {
          id: String(row.id),
          title: String(row.title),
          type: String(row.type) as WhatIfType,
          enabled: Number(row.enabled) !== 0,
          amount: Number(row.amount),
          startDate: String(row.start_date),
        };
        if (row.end_date !== null && row.end_date !== undefined) {
          item.endDate = String(row.end_date);
        }
        if (row.cadence !== null && row.cadence !== undefined) {
          item.cadence = String(row.cadence) as Cadence;
        }
        if (row.debt_balance !== null && row.debt_balance !== undefined) {
          item.debtBalance = Number(row.debt_balance);
        }
        if (row.debt_apr !== null && row.debt_apr !== undefined) {
          item.debtApr = Number(row.debt_apr);
        }
        if (row.debt_min_payment !== null && row.debt_min_payment !== undefined) {
          item.debtMinPayment = Number(row.debt_min_payment);
        }
        if (row.color !== null && row.color !== undefined) {
          item.color = String(row.color);
        }
        return item;
      },
    );

    const priceHikes = queryRows<PriceHikeAlert>(
      db,
      `SELECT id, merchant, previous_amount, current_amount, delta_amount,
              delta_percent, detected_date, annualized_impact
       FROM price_hikes
       ORDER BY detected_date DESC, rowid ASC`,
      (row) => ({
        id: String(row.id),
        merchant: String(row.merchant),
        previousAmount: Number(row.previous_amount),
        currentAmount: Number(row.current_amount),
        deltaAmount: Number(row.delta_amount),
        deltaPercent: Number(row.delta_percent),
        detectedDate: String(row.detected_date),
        annualizedImpact: Number(row.annualized_impact),
      }),
    );

    const savedPlans = queryRows<SavedPlan>(
      db,
      `SELECT id, name, color, enabled_what_if_ids, amount_overrides,
              weekly_variable_spend, created_at
       FROM saved_plans
       ORDER BY rowid ASC`,
      (row) => {
        let enabledWhatIfIds: string[] = [];
        try {
          const parsedIds: unknown = JSON.parse(String(row.enabled_what_if_ids ?? '[]'));
          if (Array.isArray(parsedIds)) {
            enabledWhatIfIds = parsedIds.filter((id): id is string => typeof id === 'string');
          }
        } catch {
          enabledWhatIfIds = [];
        }

        const plan: SavedPlan = {
          id: String(row.id),
          name: String(row.name),
          color: String(row.color),
          enabledWhatIfIds,
          createdAt: String(row.created_at),
        };

        if (row.amount_overrides !== null && row.amount_overrides !== undefined) {
          try {
            const parsedOverrides: unknown = JSON.parse(String(row.amount_overrides));
            if (
              typeof parsedOverrides === 'object' &&
              parsedOverrides !== null &&
              !Array.isArray(parsedOverrides)
            ) {
              const cleaned: Record<string, number> = {};
              for (const [key, val] of Object.entries(parsedOverrides as Record<string, unknown>)) {
                if (typeof val === 'number' && Number.isFinite(val)) {
                  cleaned[key] = val;
                }
              }
              plan.amountOverrides = cleaned;
            }
          } catch {
            // Ignore malformed JSON in optional amount_overrides column.
          }
        }

        if (row.weekly_variable_spend !== null && row.weekly_variable_spend !== undefined) {
          const spend = Number(row.weekly_variable_spend);
          if (Number.isFinite(spend)) {
            plan.weeklyVariableSpend = spend;
          }
        }

        return plan;
      },
    );

    const accounts = queryRows<Account>(
      db,
      `SELECT id, name, type, balance, apy, apr, credit_limit, due_day, is_primary
       FROM accounts
       ORDER BY rowid ASC`,
      (row) => {
        const account: Account = {
          id: String(row.id),
          name: String(row.name),
          type: String(row.type) as AccountType,
          balance: Number(row.balance),
        };
        if (row.apy !== null && row.apy !== undefined) {
          const apy = Number(row.apy);
          if (Number.isFinite(apy)) {
            account.apy = apy;
          }
        }
        if (row.apr !== null && row.apr !== undefined) {
          const apr = Number(row.apr);
          if (Number.isFinite(apr)) {
            account.apr = apr;
          }
        }
        if (row.credit_limit !== null && row.credit_limit !== undefined) {
          const creditLimit = Number(row.credit_limit);
          if (Number.isFinite(creditLimit)) {
            account.creditLimit = creditLimit;
          }
        }
        if (row.due_day !== null && row.due_day !== undefined) {
          const dueDay = Number(row.due_day);
          if (Number.isFinite(dueDay)) {
            account.dueDay = dueDay;
          }
        }
        if (Number(row.is_primary) !== 0) {
          account.isPrimary = true;
        }
        return account;
      },
    );

    return {
      settings,
      transactions,
      recurringRules,
      whatIfItems,
      priceHikes,
      savedPlans,
      accounts,
    };
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    const db = await this.ensureDb();
    const stmt = db.prepare(
      'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)',
    );
    try {
      stmt.run([META_KEY_SETTINGS, JSON.stringify(settings)]);
    } finally {
      stmt.free();
    }
    await this.persist();
  }

  async addTransactions(
    transactions: ReadonlyArray<ImportedTransactionDraft | Transaction>,
    accountId = 'checking-main',
  ): Promise<AddTransactionsResult> {
    const db = await this.ensureDb();
    if (transactions.length === 0) {
      return { inserted: 0, skippedDuplicates: 0, transactions: [] };
    }

    const insertedTxs: Transaction[] = [];
    let skippedDuplicates = 0;

    runInTransaction(db, () => {
      const stmt = db.prepare(`
        INSERT OR IGNORE INTO transactions (
          id, date, amount, raw_description, merchant, category, account_id, fingerprint, source
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      try {
        for (const item of transactions) {
          const tx: Transaction = {
            id: 'id' in item && item.id ? item.id : generateId(),
            date: item.date,
            amount: item.amount,
            rawDescription: item.rawDescription,
            merchant: item.merchant,
            category: item.category,
            accountId:
              'accountId' in item && item.accountId ? item.accountId : accountId,
            fingerprint: item.fingerprint,
            source: item.source,
          };

          stmt.run([
            tx.id,
            tx.date,
            tx.amount,
            tx.rawDescription,
            tx.merchant,
            tx.category,
            tx.accountId,
            tx.fingerprint,
            tx.source,
          ]);

          if (db.getRowsModified() > 0) {
            insertedTxs.push(tx);
          } else {
            skippedDuplicates += 1;
          }
        }
      } finally {
        stmt.free();
      }
    });

    if (insertedTxs.length > 0) {
      await this.persist();
    }

    return {
      inserted: insertedTxs.length,
      skippedDuplicates,
      transactions: insertedTxs,
    };
  }

  async replaceAllData(state: FullAppState): Promise<void> {
    const db = await this.ensureDb();

    runInTransaction(db, () => {
      db.run('DELETE FROM transactions');
      db.run('DELETE FROM recurring_rules');
      db.run('DELETE FROM what_if_items');
      db.run('DELETE FROM price_hikes');
      db.run('DELETE FROM saved_plans');
      db.run('DELETE FROM accounts');

      const metaStmt = db.prepare(
        'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)',
      );
      try {
        metaStmt.run([META_KEY_SETTINGS, JSON.stringify(state.settings)]);
        metaStmt.run([META_KEY_SCHEMA_VERSION, String(SCHEMA_VERSION)]);
      } finally {
        metaStmt.free();
      }

      if (state.transactions.length > 0) {
        const txStmt = db.prepare(`
          INSERT OR IGNORE INTO transactions (
            id, date, amount, raw_description, merchant, category, account_id, fingerprint, source
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        try {
          for (const tx of state.transactions) {
            txStmt.run([
              tx.id,
              tx.date,
              tx.amount,
              tx.rawDescription,
              tx.merchant,
              tx.category,
              tx.accountId,
              tx.fingerprint,
              tx.source,
            ]);
          }
        } finally {
          txStmt.free();
        }
      }

      if (state.recurringRules.length > 0) {
        const ruleStmt = db.prepare(`
          INSERT OR REPLACE INTO recurring_rules (
            id, merchant, category, amount, cadence, next_date, active, confidence,
            is_auto_detected, day_shift_override, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        try {
          for (const rule of state.recurringRules) {
            ruleStmt.run([
              rule.id,
              rule.merchant,
              rule.category,
              rule.amount,
              rule.cadence,
              rule.nextDate,
              rule.active ? 1 : 0,
              rule.confidence,
              rule.isAutoDetected ? 1 : 0,
              rule.dayShiftOverride ?? 0,
              rule.notes ?? null,
            ]);
          }
        } finally {
          ruleStmt.free();
        }
      }

      if (state.whatIfItems.length > 0) {
        const whatIfStmt = db.prepare(`
          INSERT OR REPLACE INTO what_if_items (
            id, title, type, enabled, amount, start_date, end_date, cadence,
            debt_balance, debt_apr, debt_min_payment, color
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        try {
          for (const item of state.whatIfItems) {
            whatIfStmt.run([
              item.id,
              item.title,
              item.type,
              item.enabled ? 1 : 0,
              item.amount,
              item.startDate,
              item.endDate ?? null,
              item.cadence ?? null,
              item.debtBalance ?? null,
              item.debtApr ?? null,
              item.debtMinPayment ?? null,
              item.color ?? null,
            ]);
          }
        } finally {
          whatIfStmt.free();
        }
      }

      if (state.priceHikes.length > 0) {
        const hikeStmt = db.prepare(`
          INSERT OR REPLACE INTO price_hikes (
            id, merchant, previous_amount, current_amount, delta_amount,
            delta_percent, detected_date, annualized_impact
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        try {
          for (const hike of state.priceHikes) {
            hikeStmt.run([
              hike.id,
              hike.merchant,
              hike.previousAmount,
              hike.currentAmount,
              hike.deltaAmount,
              hike.deltaPercent,
              hike.detectedDate,
              hike.annualizedImpact,
            ]);
          }
        } finally {
          hikeStmt.free();
        }
      }

      const savedPlans = state.savedPlans ?? [];
      if (savedPlans.length > 0) {
        const planStmt = db.prepare(`
          INSERT OR REPLACE INTO saved_plans (
            id, name, color, enabled_what_if_ids, amount_overrides,
            weekly_variable_spend, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        try {
          for (const plan of savedPlans) {
            planStmt.run([
              plan.id,
              plan.name,
              plan.color,
              JSON.stringify(plan.enabledWhatIfIds),
              plan.amountOverrides !== undefined
                ? JSON.stringify(plan.amountOverrides)
                : null,
              plan.weeklyVariableSpend ?? null,
              plan.createdAt,
            ]);
          }
        } finally {
          planStmt.free();
        }
      }

      const accounts = state.accounts ?? [];
      if (accounts.length > 0) {
        const accountStmt = db.prepare(`
          INSERT OR REPLACE INTO accounts (
            id, name, type, balance, apy, apr, credit_limit, due_day, is_primary
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        try {
          for (const account of accounts) {
            accountStmt.run([
              account.id,
              account.name,
              account.type,
              account.balance,
              account.apy ?? null,
              account.apr ?? null,
              account.creditLimit ?? null,
              account.dueDay ?? null,
              account.isPrimary ? 1 : 0,
            ]);
          }
        } finally {
          accountStmt.free();
        }
      }
    });

    await this.persist();
  }

  async upsertRecurringRule(rule: RecurringRule): Promise<void> {
    const db = await this.ensureDb();
    const stmt = db.prepare(`
      INSERT INTO recurring_rules (
        id, merchant, category, amount, cadence, next_date, active, confidence,
        is_auto_detected, day_shift_override, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        merchant = excluded.merchant,
        category = excluded.category,
        amount = excluded.amount,
        cadence = excluded.cadence,
        next_date = excluded.next_date,
        active = excluded.active,
        confidence = excluded.confidence,
        is_auto_detected = excluded.is_auto_detected,
        day_shift_override = excluded.day_shift_override,
        notes = excluded.notes
    `);
    try {
      stmt.run([
        rule.id,
        rule.merchant,
        rule.category,
        rule.amount,
        rule.cadence,
        rule.nextDate,
        rule.active ? 1 : 0,
        rule.confidence,
        rule.isAutoDetected ? 1 : 0,
        rule.dayShiftOverride ?? 0,
        rule.notes ?? null,
      ]);
    } finally {
      stmt.free();
    }
    await this.persist();
  }

  async deleteRecurringRule(id: string): Promise<void> {
    const db = await this.ensureDb();
    const stmt = db.prepare('DELETE FROM recurring_rules WHERE id = ?');
    try {
      stmt.run([id]);
    } finally {
      stmt.free();
    }
    await this.persist();
  }

  async upsertWhatIf(item: WhatIfItem): Promise<void> {
    const db = await this.ensureDb();
    const stmt = db.prepare(`
      INSERT INTO what_if_items (
        id, title, type, enabled, amount, start_date, end_date, cadence,
        debt_balance, debt_apr, debt_min_payment, color
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        type = excluded.type,
        enabled = excluded.enabled,
        amount = excluded.amount,
        start_date = excluded.start_date,
        end_date = excluded.end_date,
        cadence = excluded.cadence,
        debt_balance = excluded.debt_balance,
        debt_apr = excluded.debt_apr,
        debt_min_payment = excluded.debt_min_payment,
        color = excluded.color
    `);
    try {
      stmt.run([
        item.id,
        item.title,
        item.type,
        item.enabled ? 1 : 0,
        item.amount,
        item.startDate,
        item.endDate ?? null,
        item.cadence ?? null,
        item.debtBalance ?? null,
        item.debtApr ?? null,
        item.debtMinPayment ?? null,
        item.color ?? null,
      ]);
    } finally {
      stmt.free();
    }
    await this.persist();
  }

  async deleteWhatIf(id: string): Promise<void> {
    const db = await this.ensureDb();
    const stmt = db.prepare('DELETE FROM what_if_items WHERE id = ?');
    try {
      stmt.run([id]);
    } finally {
      stmt.free();
    }
    await this.persist();
  }

  async upsertSavedPlan(plan: SavedPlan): Promise<void> {
    const db = await this.ensureDb();
    const stmt = db.prepare(`
      INSERT INTO saved_plans (
        id, name, color, enabled_what_if_ids, amount_overrides,
        weekly_variable_spend, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        color = excluded.color,
        enabled_what_if_ids = excluded.enabled_what_if_ids,
        amount_overrides = excluded.amount_overrides,
        weekly_variable_spend = excluded.weekly_variable_spend,
        created_at = excluded.created_at
    `);
    try {
      stmt.run([
        plan.id,
        plan.name,
        plan.color,
        JSON.stringify(plan.enabledWhatIfIds),
        plan.amountOverrides !== undefined
          ? JSON.stringify(plan.amountOverrides)
          : null,
        plan.weeklyVariableSpend ?? null,
        plan.createdAt,
      ]);
    } finally {
      stmt.free();
    }
    await this.persist();
  }

  async deleteSavedPlan(id: string): Promise<void> {
    const db = await this.ensureDb();
    const stmt = db.prepare('DELETE FROM saved_plans WHERE id = ?');
    try {
      stmt.run([id]);
    } finally {
      stmt.free();
    }
    await this.persist();
  }

  async upsertAccount(account: Account): Promise<void> {
    const db = await this.ensureDb();
    const stmt = db.prepare(`
      INSERT INTO accounts (
        id, name, type, balance, apy, apr, credit_limit, due_day, is_primary
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        type = excluded.type,
        balance = excluded.balance,
        apy = excluded.apy,
        apr = excluded.apr,
        credit_limit = excluded.credit_limit,
        due_day = excluded.due_day,
        is_primary = excluded.is_primary
    `);
    try {
      stmt.run([
        account.id,
        account.name,
        account.type,
        account.balance,
        account.apy ?? null,
        account.apr ?? null,
        account.creditLimit ?? null,
        account.dueDay ?? null,
        account.isPrimary ? 1 : 0,
      ]);
    } finally {
      stmt.free();
    }
    await this.persist();
  }

  async deleteAccount(id: string): Promise<void> {
    const db = await this.ensureDb();
    const stmt = db.prepare('DELETE FROM accounts WHERE id = ?');
    try {
      stmt.run([id]);
    } finally {
      stmt.free();
    }
    await this.persist();
  }

  async exportEncryptedBackup(passphrase: string): Promise<BackupEnvelope> {
    const state = await this.loadState();
    return encryptBackupState(state, passphrase);
  }

  async importEncryptedBackup(
    envelope: BackupEnvelope | string,
    passphrase: string,
  ): Promise<FullAppState> {
    await this.ensureDb();
    const state = await decryptBackupState(envelope, passphrase);
    await this.replaceAllData(state);
    return this.loadState();
  }

  getPersistenceBackend(): PersistenceBackend {
    return this.adapter?.backend ?? this.customAdapter?.backend ?? 'memory';
  }

  async close(): Promise<void> {
    await this.writeQueue;
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    if (this.adapter) {
      await this.adapter.close();
      this.adapter = null;
    }
    this.closed = true;
  }
}

export function createTideLineStore(options?: TideLineStoreOptions): TideLineStore {
  return new TideLineStore(options);
}
