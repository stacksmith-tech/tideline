/**
 * Canonical domain models for TideLine — Local-First Cash-Flow Simulator.
 * Shared across `ingest`, `engine`, `storage`, `data`, and `ui` modules.
 */

/** ISO-8601 calendar date string in YYYY-MM-DD format (local calendar date, no timezone suffix). */
export type IsoDate = string;

export type TransactionSource = 'import' | 'manual' | 'sample';

export interface Transaction {
  id: string;
  /** YYYY-MM-DD */
  date: IsoDate;
  /** Signed amount: negative = outflow, positive = inflow. */
  amount: number;
  rawDescription: string;
  merchant: string;
  category: string;
  accountId: string;
  fingerprint: string;
  source: TransactionSource;
}

/** Draft transaction produced by CSV/OFX parsers prior to persistence ID assignment. */
export type ImportedTransactionDraft = Omit<Transaction, 'id' | 'accountId'>;

export type Cadence =
  | 'weekly'
  | 'biweekly'
  | 'semimonthly'
  | 'monthly'
  | 'quarterly'
  | 'annual';

export interface RecurringRule {
  id: string;
  merchant: string;
  category: string;
  /** Signed amount: negative = recurring bill/outflow, positive = recurring income/inflow. */
  amount: number;
  cadence: Cadence;
  /** Next expected occurrence date in YYYY-MM-DD format. */
  nextDate: IsoDate;
  active: boolean;
  /** Detection confidence score in the range [0, 1]. */
  confidence: number;
  isAutoDetected: boolean;
  /** Days shifted via drag-reschedule on the timeline (default 0). */
  dayShiftOverride?: number;
  notes?: string;
}

export interface PriceHikeAlert {
  id: string;
  merchant: string;
  /** Prior recurring charge magnitude (positive number, e.g. 15.99). */
  previousAmount: number;
  /** New recurring charge magnitude (positive number, e.g. 19.99). */
  currentAmount: number;
  /** Absolute increase per billing cycle (positive number, e.g. 4.00). */
  deltaAmount: number;
  /** Percentage increase (e.g. 25.02 for +25.02%). */
  deltaPercent: number;
  /** Date the higher price was first observed (YYYY-MM-DD). */
  detectedDate: IsoDate;
  /** Estimated extra annual cost in currency units (positive number). */
  annualizedImpact: number;
}

export type WhatIfType =
  | 'one_time'
  | 'recurring'
  | 'debt_payoff'
  | 'income_change';

export interface WhatIfItem {
  id: string;
  title: string;
  type: WhatIfType;
  enabled: boolean;
  /**
   * Signed amount for `one_time`, `recurring`, and `income_change`.
   * For `debt_payoff`, this is the monthly extra payment (> 0) paid on top of `debtMinPayment`.
   */
  amount: number;
  /** Start or occurrence date (YYYY-MM-DD). */
  startDate: IsoDate;
  /** Optional end date (YYYY-MM-DD) for recurring/income changes. */
  endDate?: IsoDate;
  /** Required for `recurring` and `income_change`. */
  cadence?: Cadence;
  /** Starting principal balance for `debt_payoff` (positive number). */
  debtBalance?: number;
  /** Annual percentage rate for `debt_payoff` (e.g. 24.9 for 24.9% APR). */
  debtApr?: number;
  /** Monthly minimum payment for `debt_payoff` (positive number). */
  debtMinPayment?: number;
  /** Optional accent color token/hex for visual distinction in the UI. */
  color?: string;
}

export interface DebtPayoffSummary {
  itemId: string;
  monthsToPayoff: number;
  baselineMonthsToPayoff: number;
  interestSaved: number;
  totalInterest: number;
  payoffDate: IsoDate;
}

export interface ScheduledEvent {
  id: string;
  sourceId: string;
  sourceType: 'recurring' | 'what_if';
  title: string;
  date: IsoDate;
  amount: number;
  category?: string;
  isWhatIf: boolean;
  draggable: boolean;
}

export interface DailyProjectionPoint {
  date: IsoDate;
  dayIndex: number;
  baselineBalance: number;
  scenarioBalance: number;
  delta: number;
  baselineInflows: number;
  baselineOutflows: number;
  scenarioInflows: number;
  scenarioOutflows: number;
  events: ScheduledEvent[];
  isCrunch: boolean;
  isOverdraft: boolean;
  isBaselineCrunch: boolean;
}

export interface SimulationSummary {
  startBalance: number;
  safetyBuffer: number;
  horizonDays: number;
  startDate: IsoDate;
  baselineMinBalance: number;
  baselineMinDate: IsoDate;
  scenarioMinBalance: number;
  scenarioMinDate: IsoDate;
  firstCrunchDate: IsoDate | null;
  firstOverdraftDate: IsoDate | null;
  crunchDayCount: number;
  endBaselineBalance: number;
  endScenarioBalance: number;
  netScenarioImpact: number;
  debtSummaries: DebtPayoffSummary[];
  /** Maximum amount spendable today without any projected day dipping below safetyBuffer. */
  safeToSpendToday: number;
  /** Weekly variable spending allowance applied across the forecast (0 if disabled). */
  weeklyVariableSpend: number;
}

export interface SimulationResult {
  points: DailyProjectionPoint[];
  summary: SimulationSummary;
}

export type HorizonDays = 90 | 180 | 365;
export type ThemeMode = 'light' | 'dark';

export interface AppSettings {
  startingBalance: number;
  balanceAsOfDate: IsoDate;
  safetyBuffer: number;
  horizonDays: HorizonDays;
  currency: string;
  activePersona: string | null;
  theme: ThemeMode;
  /** Weekly variable spending allowance (groceries, dining, etc.) deducted smoothly (default 0). */
  weeklyVariableSpend?: number;
  /** Date of last balance reconciliation check-in (YYYY-MM-DD). */
  lastReconciledAt?: IsoDate;
  /** Variance recorded at last balance reconciliation (actual - expected). */
  lastReconciledVariance?: number;
}

export interface SavedPlan {
  id: string;
  name: string;
  color: string;
  enabledWhatIfIds: string[];
  amountOverrides?: Record<string, number>;
  weeklyVariableSpend?: number;
  createdAt: string;
}

export interface VariableSpendEstimate {
  weeklyAverage: number;
  monthlyAverage: number;
  sampleDays: number;
  excludedRecurringCount: number;
  byCategory: Array<{ category: string; weeklyAverage: number }>;
}

export interface AffordabilityResult {
  amount: number;
  targetDate: IsoDate;
  canAffordOnTargetDate: boolean;
  minBalanceIfBoughtOnTarget: number;
  minBalanceDate: IsoDate;
  shortfall: number;
  earliestSafeDate: IsoDate | null;
  daysToWait: number | null;
}

export interface PlanComparisonResult {
  plan: SavedPlan;
  result: SimulationResult;
}

export interface CalendarIcsOptions {
  includeBills?: boolean;
  includeCrunchAlerts?: boolean;
  calendarName?: string;
  maxDays?: number;
}

export type AccountType = 'checking' | 'savings' | 'credit';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  /** Positive for checking/savings; positive owed balance for credit cards (display as debt). */
  balance: number;
  /** Annual percentage yield for savings (e.g., 4.25). */
  apy?: number;
  /** Annual percentage rate for credit cards (e.g., 24.9). */
  apr?: number;
  /** Optional credit limit for utilization display. */
  creditLimit?: number;
  /** Optional due day of month (1-28) for credit cards. */
  dueDay?: number;
  isPrimary?: boolean;
}

export interface CategorySpendItem {
  category: string;
  total90d: number;
  monthlyAverage: number;
  sharePercent: number;
  isFixed: boolean;
}

export type SmartNudgeAction =
  | { type: 'shift_rule'; ruleId: string; deltaDays: number; label: string }
  | {
      type: 'transfer_savings';
      amount: number;
      date: IsoDate;
      fromAccountId: string;
      label: string;
    }
  | { type: 'open_tab'; tab: 'recurring' | 'transactions'; label: string }
  | { type: 'toggle_what_if'; whatIfId: string; label: string };

export interface SmartNudge {
  id: string;
  severity: 'critical' | 'warning' | 'opportunity';
  title: string;
  description: string;
  impactLabel: string;
  action?: SmartNudgeAction;
}

export interface FinancialInsights {
  totalChecking: number;
  totalSavings: number;
  totalCreditDebt: number;
  /** checking + savings - creditDebt */
  netLiquidCash: number;
  monthlyIncome: number;
  monthlyFixedBills: number;
  monthlyVariableBurn: number;
  monthlyTotalOutflow: number;
  monthlyNetCashFlow: number;
  /** (checking + savings) / monthlyTotalOutflow (null if outflow <= 0) */
  emergencyRunwayMonths: number | null;
  projectedAnnualSavingsInterest: number;
  categoryBreakdown: CategorySpendItem[];
  smartNudges: SmartNudge[];
}

export interface CalendarDayCell {
  date: IsoDate;
  dayOfMonth: number;
  inMonth: boolean;
  point: DailyProjectionPoint | null;
}

export interface MonthlyCalendarGrid {
  year: number;
  /** 0-indexed month (0 = Jan .. 11 = Dec). */
  month: number;
  /** Human-readable month label (e.g. "January 2027"). */
  label: string;
  /** Always 42 cells (6 rows x 7 cols, Sun-Sat). */
  cells: CalendarDayCell[];
  monthInflows: number;
  monthOutflows: number;
  crunchDaysInMonth: number;
}

export interface CsvColumnMapping {
  dateCol: number;
  descriptionCol: number;
  amountCol: number | null;
  debitCol: number | null;
  creditCol: number | null;
  hasHeader: boolean;
  invertSign: boolean;
}

export interface ParsedImportPreview {
  format: 'csv' | 'ofx';
  headers: string[];
  sampleRows: string[][];
  suggestedMapping?: CsvColumnMapping;
  transactions: ImportedTransactionDraft[];
  newCount: number;
  duplicateCount: number;
  warnings: string[];
}

export interface BackupEnvelope {
  version: 1;
  app: 'tideline';
  createdAt: string;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}

export interface FullAppState {
  settings: AppSettings;
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  whatIfItems: WhatIfItem[];
  priceHikes: PriceHikeAlert[];
  savedPlans?: SavedPlan[];
  accounts?: Account[];
}
