/**
 * Module boundary contracts for TideLine.
 *
 * Parallel workers implement these exact module surfaces:
 * - `src/ingest/index.ts`  (Ingest & statement parsing — owned by `engine` worker)
 * - `src/engine/index.ts`  (Recurring detection & cash-flow simulation — owned by `engine` worker)
 * - `src/storage/index.ts` (SQLite/sql.js persistence & AES-GCM backup — owned by `storage` worker)
 */

import type {
  Account,
  AffordabilityResult,
  AppSettings,
  BackupEnvelope,
  CalendarIcsOptions as BaseCalendarIcsOptions,
  CsvColumnMapping,
  DebtPayoffSummary,
  FinancialInsights,
  FullAppState,
  ImportedTransactionDraft,
  IsoDate,
  MonthlyCalendarGrid,
  ParsedImportPreview,
  PlanComparisonResult,
  PriceHikeAlert,
  RecurringRule,
  SavedPlan,
  SimulationResult,
  Transaction,
  VariableSpendEstimate,
  WhatIfItem,
} from './domain';

export interface CalendarIcsOptions extends BaseCalendarIcsOptions {
  /** Emit a recurring Sunday 2-minute balance check-in reminder (default true). */
  includeWeeklyCheckIn?: boolean;
  /** Optional TideLine app URL included in the weekly check-in reminder. */
  appUrl?: string;
}

export interface WeekAheadSummary {
  nextPayday: { title: string; date: IsoDate; amount: number } | null;
  billsDueCount: number;
  billsDueTotal: number;
  tightDaysThisWeek: number;
  safeToSpendToday: number;
}

/* -------------------------------------------------------------------------- */
/*  Ingest module (`src/ingest/index.ts`)                                     */
/* -------------------------------------------------------------------------- */

export interface RawCsvResult {
  rows: string[][];
  delimiter: string;
}

export interface ParsedTransactionsOutput {
  transactions: ImportedTransactionDraft[];
  warnings: string[];
}

export interface FingerprintInput {
  date: IsoDate;
  amount: number;
  merchant?: string;
  rawDescription?: string;
}

export interface DeduplicationResult {
  unique: ImportedTransactionDraft[];
  duplicates: ImportedTransactionDraft[];
}

export interface IngestModuleContract {
  parseCsvRaw(content: string): RawCsvResult;
  inferCsvMapping(rows: string[][]): CsvColumnMapping;
  parseCsvWithMapping(
    rows: string[][],
    mapping: CsvColumnMapping,
  ): ParsedTransactionsOutput;
  parseOfx(content: string): ParsedTransactionsOutput;
  parseStatementFile(
    fileName: string,
    content: string,
    existingFingerprints?: ReadonlySet<string>,
    mappingOverride?: CsvColumnMapping,
  ): ParsedImportPreview;
  canonicalizeMerchant(rawDescription: string): string;
  computeTransactionFingerprint(tx: FingerprintInput): string;
  deduplicateTransactions(
    incoming: readonly ImportedTransactionDraft[],
    existingFingerprints: ReadonlySet<string>,
  ): DeduplicationResult;
}

/* -------------------------------------------------------------------------- */
/*  Engine module (`src/engine/index.ts`)                                     */
/* -------------------------------------------------------------------------- */

export interface RecurringDetectionResult {
  rules: RecurringRule[];
  priceHikes: PriceHikeAlert[];
}

export interface ProjectionInput {
  settings: AppSettings;
  recurringRules: readonly RecurringRule[];
  whatIfItems: readonly WhatIfItem[];
  /** Optional override for projection start date (defaults to settings.balanceAsOfDate). */
  startDate?: IsoDate;
}

export interface EngineModuleContract {
  detectRecurringAndHikes(
    transactions: readonly Transaction[],
    referenceDate?: IsoDate,
  ): RecurringDetectionResult;
  runProjection(input: ProjectionInput): SimulationResult;
  computeDebtPayoff(
    item: WhatIfItem,
    startDate?: IsoDate,
  ): DebtPayoffSummary | null;
  shiftRuleDate(rule: RecurringRule, deltaDays: number): RecurringRule;
  estimateWeeklyVariableSpend(
    transactions: readonly Transaction[],
    recurringRules: readonly RecurringRule[],
    referenceDate?: IsoDate,
  ): VariableSpendEstimate;
  checkAffordability(
    input: ProjectionInput,
    amount: number,
    targetDate?: IsoDate,
  ): AffordabilityResult;
  runPlanProjection(
    input: ProjectionInput,
    plan: SavedPlan,
  ): PlanComparisonResult;
  generateCalendarIcs(
    simulation: SimulationResult,
    options?: CalendarIcsOptions,
  ): string;
  computeFinancialInsights(
    state: FullAppState,
    simulation: SimulationResult,
  ): FinancialInsights;
  buildMonthlyCalendarGrid(
    simulation: SimulationResult,
    year: number,
    month: number,
  ): MonthlyCalendarGrid;
  summarizeWeekAhead(simulation: SimulationResult): WeekAheadSummary;
}

/* -------------------------------------------------------------------------- */
/*  Storage module (`src/storage/index.ts`)                                   */
/* -------------------------------------------------------------------------- */

export type PersistenceBackend = 'opfs' | 'indexeddb' | 'memory';

export interface AddTransactionsResult {
  inserted: number;
  skippedDuplicates: number;
  transactions: Transaction[];
}

export interface TideLineStoreApi {
  init(): Promise<void>;
  loadState(): Promise<FullAppState>;
  saveSettings(settings: AppSettings): Promise<void>;
  addTransactions(
    transactions: ReadonlyArray<ImportedTransactionDraft | Transaction>,
    accountId?: string,
  ): Promise<AddTransactionsResult>;
  replaceAllData(state: FullAppState): Promise<void>;
  upsertRecurringRule(rule: RecurringRule): Promise<void>;
  deleteRecurringRule(id: string): Promise<void>;
  upsertWhatIf(item: WhatIfItem): Promise<void>;
  deleteWhatIf(id: string): Promise<void>;
  upsertSavedPlan(plan: SavedPlan): Promise<void>;
  deleteSavedPlan(id: string): Promise<void>;
  upsertAccount(account: Account): Promise<void>;
  deleteAccount(id: string): Promise<void>;
  exportEncryptedBackup(passphrase: string): Promise<BackupEnvelope>;
  importEncryptedBackup(
    envelope: BackupEnvelope | string,
    passphrase: string,
  ): Promise<FullAppState>;
  getPersistenceBackend(): PersistenceBackend;
  close(): Promise<void>;
}
