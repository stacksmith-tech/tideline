/**
 * Deterministic, realistic sample personas and CSV/OFX statement generators for TideLine.
 *
 * All dates are anchored relative to `referenceDate` (defaulting to local today)
 * so the 5-month transaction history, upcoming cash-crunch window, price hikes,
 * and What-If scenarios remain fresh on any date.
 */

import { computeTransactionFingerprint } from '../ingest';
import type {
  Account,
  AppSettings,
  FullAppState,
  IsoDate,
  PriceHikeAlert,
  RecurringRule,
  SavedPlan,
  Transaction,
  WhatIfItem,
} from '../types/domain';

export type SamplePersonaId = 'alex' | 'sam';

export interface SamplePersonaMeta {
  id: SamplePersonaId;
  name: string;
  subtitle: string;
  description: string;
  startingBalance: number;
  safetyBuffer: number;
  highlights: string[];
}

export interface GeneratedStatementFile {
  fileName: string;
  mimeType: string;
  content: string;
  overlapCount: number;
  newCount: number;
}

export const SAMPLE_PERSONAS: readonly SamplePersonaMeta[] = [
  {
    id: 'alex',
    name: 'Alex — City Renter',
    subtitle: 'Biweekly salary, city rent, & 2 silent subscription hikes',
    description:
      '5 months of checking history with biweekly payroll, $1,850 rent, utilities, credit card autopay, two subscription price hikes, and a tight rent-day cash crunch.',
    startingBalance: 2080,
    safetyBuffer: 750,
    highlights: [
      'Biweekly $2,350 payroll vs. $1,850 1st-of-month rent crunch',
      '2 detected price hikes: Streaming Plus (+25%) & Cloud Storage Pro (+30%)',
      '4 What-If scenarios: Tokyo Trip, 1BR Upgrade, 24.9% Visa Payoff, Consulting',
    ],
  },
  {
    id: 'sam',
    name: 'Sam — Freelancer Buffer',
    subtitle: 'Irregular client payouts, quarterly IRS tax, & studio rent',
    description:
      '5 months of freelance checking cash flow with lumpy invoice payouts, monthly anchor retainer, quarterly estimated tax, studio rent, and software tools.',
    startingBalance: 6450,
    safetyBuffer: 2000,
    highlights: [
      'Irregular client invoices + $2,600/mo anchor retainer',
      'Quarterly $2,150 IRS estimated tax & $2,200 studio rent',
      '1 detected price hike: Adobe Creative Cloud ($54.99 → $64.99)',
    ],
  },
] as const;

/* -------------------------------------------------------------------------- */
/*  Calendar-safe ISO date helpers                                            */
/* -------------------------------------------------------------------------- */

export function todayIso(now: Date = new Date()): IsoDate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoUtc(iso: IsoDate): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function formatIsoUtc(date: Date): IsoDate {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: IsoDate, days: number): IsoDate {
  const dt = parseIsoUtc(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatIsoUtc(dt);
}

function daysInMonthUtc(year: number, monthIndexZero: number): number {
  return new Date(Date.UTC(year, monthIndexZero + 1, 0)).getUTCDate();
}

function makeClampedDate(year: number, monthIndexZero: number, day: number): IsoDate {
  const normalized = new Date(Date.UTC(year, monthIndexZero, 1));
  const y = normalized.getUTCFullYear();
  const m = normalized.getUTCMonth();
  const clamped = Math.min(Math.max(1, day), daysInMonthUtc(y, m));
  return formatIsoUtc(new Date(Date.UTC(y, m, clamped)));
}

/**
 * Returns the next occurrence of `dayOfMonth` strictly after `referenceIso`.
 */
export function nextMonthlyDayIso(referenceIso: IsoDate, dayOfMonth: number): IsoDate {
  const ref = parseIsoUtc(referenceIso);
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  const thisMonth = makeClampedDate(y, m, dayOfMonth);
  if (thisMonth > referenceIso) {
    return thisMonth;
  }
  return makeClampedDate(y, m + 1, dayOfMonth);
}

/**
 * Generates `count` past monthly dates on `dayOfMonth`, strictly <= `referenceIso`,
 * ordered oldest to newest.
 */
function recentMonthlyDates(
  referenceIso: IsoDate,
  dayOfMonth: number,
  count: number,
): IsoDate[] {
  const ref = parseIsoUtc(referenceIso);
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  const candidate = makeClampedDate(y, m, dayOfMonth);
  const startMonthOffset = candidate <= referenceIso ? 0 : -1;

  const dates: IsoDate[] = [];
  for (let i = count - 1; i >= 0; i--) {
    dates.push(makeClampedDate(y, m + startMonthOffset - i, dayOfMonth));
  }
  return dates;
}

/* -------------------------------------------------------------------------- */
/*  Deterministic PRNG & transaction builder                                  */
/* -------------------------------------------------------------------------- */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

interface TxBuilder {
  add: (params: {
    date: IsoDate;
    amount: number;
    rawDescription: string;
    merchant: string;
    category: string;
  }) => void;
  build: () => Transaction[];
}

function createTxBuilder(prefix: string, accountId: string): TxBuilder {
  const items: Transaction[] = [];
  let seq = 1;

  return {
    add({ date, amount, rawDescription, merchant, category }) {
      const normalizedAmount = roundCents(amount);
      const fingerprint = computeTransactionFingerprint({
        date,
        amount: normalizedAmount,
        merchant,
        rawDescription,
      });
      items.push({
        id: `${prefix}-tx-${String(seq++).padStart(4, '0')}`,
        date,
        amount: normalizedAmount,
        rawDescription,
        merchant,
        category,
        accountId,
        fingerprint,
        source: 'sample',
      });
    },
    build() {
      return items.sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return a.id.localeCompare(b.id);
      });
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  Persona 1: Alex — City Renter                                             */
/* -------------------------------------------------------------------------- */

function buildAlexPersona(ref: IsoDate): FullAppState {
  const rng = mulberry32(42109);
  const builder = createTxBuilder('alex', 'checking-alex');
  const nextRent = nextMonthlyDayIso(ref, 1);

  // Anchor biweekly payroll 4 days AFTER next rent so rent day creates a realistic tight spot.
  let nextPayday = addDaysIso(nextRent, 4);
  while (addDaysIso(nextPayday, -14) > ref) {
    nextPayday = addDaysIso(nextPayday, -14);
  }
  const pastPaydays: IsoDate[] = [];
  let cursor = addDaysIso(nextPayday, -14);
  for (let i = 0; i < 11; i++) {
    if (cursor <= ref) {
      pastPaydays.unshift(cursor);
    }
    cursor = addDaysIso(cursor, -14);
  }

  for (const date of pastPaydays) {
    builder.add({
      date,
      amount: 2350,
      rawDescription: 'DIRECT DEP ACME CORP PAYROLL',
      merchant: 'Acme Corp Payroll',
      category: 'Income',
    });
  }

  // Monthly fixed & semi-fixed bills (5 months history)
  const rentDates = recentMonthlyDates(ref, 1, 5);
  for (const date of rentDates) {
    builder.add({
      date,
      amount: -1850,
      rawDescription: 'ACH WEB RIVERSIDE APTS RENT',
      merchant: 'Riverside Apts',
      category: 'Housing',
    });
  }

  const conEdAmounts = [-124.4, -131.85, -119.6, -128.2, -126.9];
  const conEdDates = recentMonthlyDates(ref, 11, 5);
  conEdDates.forEach((date, i) => {
    builder.add({
      date,
      amount: conEdAmounts[i],
      rawDescription: 'CON EDISON ELECTRIC AUTOPAY',
      merchant: 'Con Edison',
      category: 'Utilities',
    });
  });

  for (const date of recentMonthlyDates(ref, 15, 5)) {
    builder.add({
      date,
      amount: -69.99,
      rawDescription: 'SONIC FIBER INTERNET MONTHLY',
      merchant: 'Sonic Fiber',
      category: 'Utilities',
    });
  }

  for (const date of recentMonthlyDates(ref, 20, 5)) {
    builder.add({
      date,
      amount: -65.0,
      rawDescription: 'T-MOBILE WIRELESS AUTOPAY',
      merchant: 'T-Mobile',
      category: 'Utilities',
    });
  }

  for (const date of recentMonthlyDates(ref, 22, 5)) {
    builder.add({
      date,
      amount: -620.0,
      rawDescription: 'CHASE VISA CARD AUTOPAY',
      merchant: 'Chase Visa',
      category: 'Debt & Credit',
    });
  }

  for (const date of recentMonthlyDates(ref, 5, 5)) {
    builder.add({
      date,
      amount: -54.0,
      rawDescription: 'CITY GYM MEMBERSHIP ACH',
      merchant: 'City Gym',
      category: 'Health & Fitness',
    });
  }

  for (const date of recentMonthlyDates(ref, 8, 5)) {
    builder.add({
      date,
      amount: -11.99,
      rawDescription: 'SPOTIFY PREMIUM USA',
      merchant: 'Spotify',
      category: 'Subscriptions',
    });
  }

  // Price Hike #1: Streaming Plus ($15.99 -> $19.99)
  const streamingDates = recentMonthlyDates(ref, 14, 5);
  streamingDates.forEach((date, i) => {
    builder.add({
      date,
      amount: i < 3 ? -15.99 : -19.99,
      rawDescription: 'STREAMING PLUS MONTHLY',
      merchant: 'Streaming Plus',
      category: 'Subscriptions',
    });
  });

  // Price Hike #2: Cloud Storage Pro ($9.99 -> $12.99)
  const cloudDates = recentMonthlyDates(ref, 18, 5);
  cloudDates.forEach((date, i) => {
    builder.add({
      date,
      amount: i < 3 ? -9.99 : -12.99,
      rawDescription: 'CLOUD STORAGE PRO PLAN',
      merchant: 'Cloud Storage Pro',
      category: 'Subscriptions',
    });
  });

  // Variable spending across 150 days (~85 realistic transactions -> ~141 total)
  const groceryStores = [
    { raw: 'TRADER JOES #104', merchant: "Trader Joe's", min: 44, max: 92 },
    { raw: 'WHOLE FOODS MARKET', merchant: 'Whole Foods', min: 36, max: 82 },
    { raw: 'GREENLEAF NEIGHBORHOOD MKT', merchant: 'Greenleaf Market', min: 22, max: 48 },
  ];
  for (let dayBack = 148; dayBack >= 2; dayBack -= 5) {
    const jitter = Math.floor(rng() * 3) - 1;
    const offset = Math.max(1, dayBack + jitter);
    const store = groceryStores[Math.floor(rng() * groceryStores.length)];
    const amt = -(store.min + rng() * (store.max - store.min));
    builder.add({
      date: addDaysIso(ref, -offset),
      amount: amt,
      rawDescription: store.raw,
      merchant: store.merchant,
      category: 'Groceries',
    });
  }

  const diningSpots = [
    { raw: 'BLUE BOTTLE COFFEE', merchant: 'Blue Bottle Coffee', min: 6.5, max: 11.75 },
    { raw: 'SWEETGREEN SALAD BAR', merchant: 'Sweetgreen', min: 16.5, max: 22.5 },
    { raw: 'ICHIRAN RAMEN HOUSE', merchant: 'Ichiran Ramen', min: 24, max: 39 },
    { raw: 'MISSION TAQUERIA POS', merchant: 'Mission Taqueria', min: 14.5, max: 26 },
    { raw: 'CORNER ARTISAN BAKERY', merchant: 'Corner Bakery', min: 8.25, max: 15.5 },
  ];
  for (let dayBack = 149; dayBack >= 1; dayBack -= 4) {
    const spot = diningSpots[Math.floor(rng() * diningSpots.length)];
    const amt = -(spot.min + rng() * (spot.max - spot.min));
    builder.add({
      date: addDaysIso(ref, -dayBack),
      amount: amt,
      rawDescription: spot.raw,
      merchant: spot.merchant,
      category: 'Dining',
    });
  }

  // Transit & rideshare (~12 txns)
  for (let i = 0; i < 12; i++) {
    const dayBack = 142 - i * 12;
    const isMetro = i % 2 === 0;
    builder.add({
      date: addDaysIso(ref, -Math.max(2, dayBack)),
      amount: isMetro ? -34.0 : -(18 + rng() * 16),
      rawDescription: isMetro ? 'METRO TRANSIT MTA PASS' : 'LYFT *RIDE CITY',
      merchant: isMetro ? 'Metro Transit' : 'Lyft',
      category: 'Transit',
    });
  }

  // Misc shopping / pharmacy (~7 txns)
  const miscSpots = [
    { raw: 'TARGET STORE #2184', merchant: 'Target', amt: -52.4 },
    { raw: 'CVS PHARMACY #0412', merchant: 'CVS Pharmacy', amt: -24.85 },
    { raw: 'AMZN MKTP US*8H42', merchant: 'Amazon', amt: -38.99 },
    { raw: 'TARGET STORE #2184', merchant: 'Target', amt: -41.2 },
    { raw: 'CVS PHARMACY #0412', merchant: 'CVS Pharmacy', amt: -18.5 },
    { raw: 'AMZN MKTP US*9K19', merchant: 'Amazon', amt: -63.15 },
    { raw: 'CITY HARDWARE SUPPLY', merchant: 'City Hardware', amt: -29.75 },
  ];
  miscSpots.forEach((spot, i) => {
    builder.add({
      date: addDaysIso(ref, -(136 - i * 20)),
      amount: spot.amt,
      rawDescription: spot.raw,
      merchant: spot.merchant,
      category: 'Shopping',
    });
  });

  const recurringRules: RecurringRule[] = [
    {
      id: 'rule-alex-payroll',
      merchant: 'Acme Corp Payroll',
      category: 'Income',
      amount: 2350,
      cadence: 'biweekly',
      nextDate: nextPayday,
      active: true,
      confidence: 0.99,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-alex-rent',
      merchant: 'Riverside Apts',
      category: 'Housing',
      amount: -1850,
      cadence: 'monthly',
      nextDate: nextRent,
      active: true,
      confidence: 0.99,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-alex-visa',
      merchant: 'Chase Visa',
      category: 'Debt & Credit',
      amount: -620,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 22),
      active: true,
      confidence: 0.97,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-alex-coned',
      merchant: 'Con Edison',
      category: 'Utilities',
      amount: -126.9,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 11),
      active: true,
      confidence: 0.93,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-alex-fiber',
      merchant: 'Sonic Fiber',
      category: 'Utilities',
      amount: -69.99,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 15),
      active: true,
      confidence: 0.98,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-alex-mobile',
      merchant: 'T-Mobile',
      category: 'Utilities',
      amount: -65,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 20),
      active: true,
      confidence: 0.98,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-alex-gym',
      merchant: 'City Gym',
      category: 'Health & Fitness',
      amount: -54,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 5),
      active: true,
      confidence: 0.97,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-alex-streaming',
      merchant: 'Streaming Plus',
      category: 'Subscriptions',
      amount: -19.99,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 14),
      active: true,
      confidence: 0.95,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-alex-cloud',
      merchant: 'Cloud Storage Pro',
      category: 'Subscriptions',
      amount: -12.99,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 18),
      active: true,
      confidence: 0.95,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-alex-spotify',
      merchant: 'Spotify',
      category: 'Subscriptions',
      amount: -11.99,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 8),
      active: true,
      confidence: 0.98,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
  ];

  const priceHikes: PriceHikeAlert[] = [
    {
      id: 'hike-alex-streaming',
      merchant: 'Streaming Plus',
      previousAmount: 15.99,
      currentAmount: 19.99,
      deltaAmount: 4.0,
      deltaPercent: 25.02,
      detectedDate: streamingDates[3],
      annualizedImpact: 48.0,
    },
    {
      id: 'hike-alex-cloud',
      merchant: 'Cloud Storage Pro',
      previousAmount: 9.99,
      currentAmount: 12.99,
      deltaAmount: 3.0,
      deltaPercent: 30.03,
      detectedDate: cloudDates[3],
      annualizedImpact: 36.0,
    },
  ];

  const whatIfItems: WhatIfItem[] = [
    {
      id: 'whatif-alex-tokyo',
      title: 'Tokyo Flight & Hotel',
      type: 'one_time',
      enabled: true,
      amount: -1450,
      startDate: addDaysIso(ref, 18),
      color: '#0ea5e9',
    },
    {
      id: 'whatif-alex-1br',
      title: 'Upgrade to 1BR Apt (+$450/mo)',
      type: 'recurring',
      enabled: false,
      amount: -450,
      cadence: 'monthly',
      startDate: nextRent,
      color: '#f59e0b',
    },
    {
      id: 'whatif-alex-visa',
      title: 'Pay Off 24.9% APR Visa',
      type: 'debt_payoff',
      enabled: true,
      amount: 200,
      startDate: addDaysIso(ref, 5),
      debtBalance: 4200,
      debtApr: 24.9,
      debtMinPayment: 135,
      color: '#ef4444',
    },
    {
      id: 'whatif-alex-consulting',
      title: 'Side Consulting Retainer',
      type: 'income_change',
      enabled: false,
      amount: 600,
      cadence: 'monthly',
      startDate: addDaysIso(ref, 14),
      color: '#10b981',
    },
  ];

  const settings: AppSettings = {
    startingBalance: 2080,
    balanceAsOfDate: ref,
    safetyBuffer: 750,
    horizonDays: 90,
    currency: 'USD',
    activePersona: 'alex',
    theme: 'light',
    weeklyVariableSpend: 165,
  };

  const savedPlans: SavedPlan[] = [
    {
      id: 'plan-alex-tokyo',
      name: 'Plan A: Stay + Tokyo Trip',
      color: '#0ea5e9',
      enabledWhatIfIds: ['whatif-alex-tokyo'],
      weeklyVariableSpend: 165,
      createdAt: `${ref}T00:00:00.000Z`,
    },
    {
      id: 'plan-alex-upgrade',
      name: 'Plan B: 1BR Upgrade + Visa Payoff',
      color: '#f59e0b',
      enabledWhatIfIds: ['whatif-alex-1br', 'whatif-alex-visa'],
      weeklyVariableSpend: 165,
      createdAt: `${ref}T00:00:00.000Z`,
    },
  ];

  const accounts: Account[] = [
    {
      id: 'acc-alex-checking',
      name: 'Primary Checking',
      type: 'checking',
      balance: 2080,
      isPrimary: true,
    },
    {
      id: 'acc-alex-savings',
      name: 'High-Yield Savings',
      type: 'savings',
      balance: 4850,
      apy: 4.25,
    },
    {
      id: 'acc-alex-visa',
      name: 'Everyday Rewards Visa',
      type: 'credit',
      balance: 4200,
      apr: 24.9,
      creditLimit: 8500,
      dueDay: 15,
    },
  ];

  return {
    settings,
    transactions: builder.build(),
    recurringRules,
    whatIfItems,
    priceHikes,
    savedPlans,
    accounts,
  };
}

/* -------------------------------------------------------------------------- */
/*  Persona 2: Sam — Freelancer Buffer                                        */
/* -------------------------------------------------------------------------- */

function buildSamPersona(ref: IsoDate): FullAppState {
  const rng = mulberry32(99173);
  const builder = createTxBuilder('sam', 'checking-sam');
  const nextRent = nextMonthlyDayIso(ref, 1);

  // Reliable monthly anchor retainer
  for (const date of recentMonthlyDates(ref, 5, 5)) {
    builder.add({
      date,
      amount: 2600,
      rawDescription: 'ACH DEPOSIT NORTHSTAR DESIGN',
      merchant: 'Northstar Design',
      category: 'Income',
    });
  }

  // Irregular freelance client invoice payouts over 5 months
  const invoices = [
    { dayBack: 141, amt: 3200, raw: 'STRIPE PAYOUT KINETIC LABS', merchant: 'Kinetic Labs' },
    { dayBack: 123, amt: 1850, raw: 'WIRE HARBOR STUDIO LLC', merchant: 'Harbor Studio' },
    { dayBack: 106, amt: 4100, raw: 'ACH MERIDIAN DIGITAL INC', merchant: 'Meridian Digital' },
    { dayBack: 88, amt: 2400, raw: 'STRIPE PAYOUT PINECONE CO', merchant: 'Pinecone Co' },
    { dayBack: 74, amt: 2950, raw: 'STRIPE PAYOUT KINETIC LABS', merchant: 'Kinetic Labs' },
    { dayBack: 58, amt: 1650, raw: 'WIRE HARBOR STUDIO LLC', merchant: 'Harbor Studio' },
    { dayBack: 41, amt: 3750, raw: 'ACH MERIDIAN DIGITAL INC', merchant: 'Meridian Digital' },
    { dayBack: 27, amt: 2100, raw: 'STRIPE PAYOUT PINECONE CO', merchant: 'Pinecone Co' },
    { dayBack: 11, amt: 3400, raw: 'STRIPE PAYOUT KINETIC LABS', merchant: 'Kinetic Labs' },
  ];
  for (const inv of invoices) {
    builder.add({
      date: addDaysIso(ref, -inv.dayBack),
      amount: inv.amt,
      rawDescription: inv.raw,
      merchant: inv.merchant,
      category: 'Income',
    });
  }

  // Quarterly IRS Estimated Tax (2 historical occurrences ~91 days apart, next in 24 days)
  const nextTaxDate = addDaysIso(ref, 24);
  const pastTaxDates = [addDaysIso(nextTaxDate, -182), addDaysIso(nextTaxDate, -91)].filter(
    (d) => d <= ref,
  );
  for (const date of pastTaxDates) {
    builder.add({
      date,
      amount: -2150,
      rawDescription: 'IRS EFTPS ESTIMATED TAX',
      merchant: 'IRS Estimated Tax',
      category: 'Taxes',
    });
  }

  // Studio + apartment rent
  for (const date of recentMonthlyDates(ref, 1, 5)) {
    builder.add({
      date,
      amount: -2200,
      rawDescription: 'LOFTWORKS STUDIO RENT ACH',
      merchant: 'Loftworks Studio',
      category: 'Housing',
    });
  }

  // Health insurance
  for (const date of recentMonthlyDates(ref, 4, 5)) {
    builder.add({
      date,
      amount: -415,
      rawDescription: 'OSCAR HEALTH PLAN ACH',
      merchant: 'Oscar Health',
      category: 'Healthcare',
    });
  }

  // Business internet
  for (const date of recentMonthlyDates(ref, 12, 5)) {
    builder.add({
      date,
      amount: -95,
      rawDescription: 'COMCAST BUSINESS FIBER',
      merchant: 'Comcast Business',
      category: 'Utilities',
    });
  }

  // Software subscriptions
  for (const date of recentMonthlyDates(ref, 7, 5)) {
    builder.add({
      date,
      amount: -15,
      rawDescription: 'FIGMA PROFESSIONAL PLAN',
      merchant: 'Figma',
      category: 'Software',
    });
  }

  for (const date of recentMonthlyDates(ref, 19, 5)) {
    builder.add({
      date,
      amount: -20,
      rawDescription: 'VERCEL PRO TEAM PLAN',
      merchant: 'Vercel',
      category: 'Software',
    });
  }

  // Price Hike #1: Adobe Creative Cloud ($54.99 -> $64.99)
  const adobeDates = recentMonthlyDates(ref, 16, 5);
  adobeDates.forEach((date, i) => {
    builder.add({
      date,
      amount: i < 3 ? -54.99 : -64.99,
      rawDescription: 'ADOBE CREATIVE CLOUD',
      merchant: 'Adobe Creative Cloud',
      category: 'Software',
    });
  });

  // Variable spending (~62 txns)
  const samSpots = [
    { raw: 'TRADER JOES #209', merchant: "Trader Joe's", category: 'Groceries', min: 48, max: 98 },
    { raw: 'FARMERS MARKET CO-OP', merchant: 'Farmers Market', category: 'Groceries', min: 28, max: 62 },
    { raw: 'STUMPTOWN COFFEE ROASTERS', merchant: 'Stumptown Coffee', category: 'Dining', min: 7, max: 18 },
    { raw: 'CLIENT LUNCH BISTRO', merchant: 'Bistro Local', category: 'Dining', min: 32, max: 68 },
    { raw: 'APPLE STORE ONLINE', merchant: 'Apple Store', category: 'Business Gear', min: 35, max: 129 },
    { raw: 'UBER TRIP DOWNTOWN', merchant: 'Uber', category: 'Transit', min: 16, max: 38 },
  ];
  for (let dayBack = 147; dayBack >= 2; dayBack -= 2) {
    if (rng() > 0.82) continue;
    const spot = samSpots[Math.floor(rng() * samSpots.length)];
    builder.add({
      date: addDaysIso(ref, -dayBack),
      amount: -(spot.min + rng() * (spot.max - spot.min)),
      rawDescription: spot.raw,
      merchant: spot.merchant,
      category: spot.category,
    });
  }

  const recurringRules: RecurringRule[] = [
    {
      id: 'rule-sam-retainer',
      merchant: 'Northstar Design',
      category: 'Income',
      amount: 2600,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 5),
      active: true,
      confidence: 0.98,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-sam-studio',
      merchant: 'Loftworks Studio',
      category: 'Housing',
      amount: -2200,
      cadence: 'monthly',
      nextDate: nextRent,
      active: true,
      confidence: 0.99,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-sam-tax',
      merchant: 'IRS Estimated Tax',
      category: 'Taxes',
      amount: -2150,
      cadence: 'quarterly',
      nextDate: nextTaxDate,
      active: true,
      confidence: 0.92,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-sam-health',
      merchant: 'Oscar Health',
      category: 'Healthcare',
      amount: -415,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 4),
      active: true,
      confidence: 0.98,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-sam-internet',
      merchant: 'Comcast Business',
      category: 'Utilities',
      amount: -95,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 12),
      active: true,
      confidence: 0.97,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-sam-adobe',
      merchant: 'Adobe Creative Cloud',
      category: 'Software',
      amount: -64.99,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 16),
      active: true,
      confidence: 0.95,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-sam-vercel',
      merchant: 'Vercel',
      category: 'Software',
      amount: -20,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 19),
      active: true,
      confidence: 0.98,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
    {
      id: 'rule-sam-figma',
      merchant: 'Figma',
      category: 'Software',
      amount: -15,
      cadence: 'monthly',
      nextDate: nextMonthlyDayIso(ref, 7),
      active: true,
      confidence: 0.98,
      isAutoDetected: true,
      dayShiftOverride: 0,
    },
  ];

  const priceHikes: PriceHikeAlert[] = [
    {
      id: 'hike-sam-adobe',
      merchant: 'Adobe Creative Cloud',
      previousAmount: 54.99,
      currentAmount: 64.99,
      deltaAmount: 10.0,
      deltaPercent: 18.19,
      detectedDate: adobeDates[3],
      annualizedImpact: 120.0,
    },
  ];

  const whatIfItems: WhatIfItem[] = [
    {
      id: 'whatif-sam-laptop',
      title: 'M4 Studio Laptop Upgrade',
      type: 'one_time',
      enabled: true,
      amount: -2499,
      startDate: addDaysIso(ref, 14),
      color: '#0ea5e9',
    },
    {
      id: 'whatif-sam-retainer',
      title: 'New Anchor Retainer Client',
      type: 'income_change',
      enabled: false,
      amount: 1800,
      cadence: 'monthly',
      startDate: addDaysIso(ref, 21),
      color: '#10b981',
    },
    {
      id: 'whatif-sam-tax-reserve',
      title: 'Monthly Tax Reserve Set-Aside',
      type: 'recurring',
      enabled: true,
      amount: -650,
      cadence: 'monthly',
      startDate: nextMonthlyDayIso(ref, 15),
      color: '#f59e0b',
    },
    {
      id: 'whatif-sam-amex',
      title: 'Pay Off Business Amex (21.9%)',
      type: 'debt_payoff',
      enabled: false,
      amount: 350,
      startDate: addDaysIso(ref, 10),
      debtBalance: 3800,
      debtApr: 21.9,
      debtMinPayment: 110,
      color: '#ef4444',
    },
  ];

  const settings: AppSettings = {
    startingBalance: 6450,
    balanceAsOfDate: ref,
    safetyBuffer: 2000,
    horizonDays: 90,
    currency: 'USD',
    activePersona: 'sam',
    theme: 'light',
    weeklyVariableSpend: 140,
  };

  const savedPlans: SavedPlan[] = [
    {
      id: 'plan-sam-macbook',
      name: 'Plan A: New MacBook',
      color: '#0ea5e9',
      enabledWhatIfIds: ['whatif-sam-laptop'],
      weeklyVariableSpend: 140,
      createdAt: `${ref}T00:00:00.000Z`,
    },
    {
      id: 'plan-sam-retainer',
      name: 'Plan B: Retainer + Tax Buffer',
      color: '#10b981',
      enabledWhatIfIds: ['whatif-sam-retainer', 'whatif-sam-tax-reserve'],
      weeklyVariableSpend: 140,
      createdAt: `${ref}T00:00:00.000Z`,
    },
  ];

  const accounts: Account[] = [
    {
      id: 'acc-sam-checking',
      name: 'Primary Checking',
      type: 'checking',
      balance: 6450,
      isPrimary: true,
    },
    {
      id: 'acc-sam-savings',
      name: 'Tax & Emergency Reserve',
      type: 'savings',
      balance: 8200,
      apy: 4.25,
    },
    {
      id: 'acc-sam-amex',
      name: 'Studio Amex',
      type: 'credit',
      balance: 1650,
      apr: 21.9,
      creditLimit: 10000,
      dueDay: 10,
    },
  ];

  return {
    settings,
    transactions: builder.build(),
    recurringRules,
    whatIfItems,
    priceHikes,
    savedPlans,
    accounts,
  };
}

export function getSamplePersona(
  personaId: SamplePersonaId,
  referenceDate: IsoDate = todayIso(),
): FullAppState {
  if (personaId === 'sam') {
    return buildSamPersona(referenceDate);
  }
  return buildAlexPersona(referenceDate);
}

/* -------------------------------------------------------------------------- */
/*  Downloadable CSV & OFX sample statement generators                        */
/* -------------------------------------------------------------------------- */

function getExtraFreshTransactions(
  personaId: SamplePersonaId,
  ref: IsoDate,
): Array<{ date: IsoDate; rawDescription: string; amount: number; category: string }> {
  if (personaId === 'sam') {
    return [
      {
        date: ref,
        rawDescription: 'STRIPE PAYOUT NORTHSTAR BONUS',
        amount: 950.0,
        category: 'Income',
      },
      {
        date: addDaysIso(ref, -1),
        rawDescription: 'STUMPTOWN COFFEE DOWNTOWN',
        amount: -9.45,
        category: 'Dining',
      },
      {
        date: addDaysIso(ref, -2),
        rawDescription: 'LINEAR APP SUBSCRIPTION',
        amount: -10.0,
        category: 'Software',
      },
    ];
  }
  return [
    {
      date: ref,
      rawDescription: 'TRADER JOES #104 EXPRESS',
      amount: -58.35,
      category: 'Groceries',
    },
    {
      date: ref,
      rawDescription: 'BLUE BOTTLE COFFEE POS',
      amount: -7.85,
      category: 'Dining',
    },
    {
      date: addDaysIso(ref, -1),
      rawDescription: 'VENMO CASHOUT FRIEND SPLIT',
      amount: 85.0,
      category: 'Income',
    },
  ];
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Generates a realistic bank CSV statement for `personaId`.
 * - `overlap` mode (default): last 30 days of existing transactions + 3 fresh transactions
 *   so users can immediately experience smart overlap deduplication.
 * - `full` mode: entire 5-month transaction history.
 */
export function generateSampleCsv(
  personaId: SamplePersonaId,
  referenceDate: IsoDate = todayIso(),
  mode: 'overlap' | 'full' = 'overlap',
): GeneratedStatementFile {
  const persona = getSamplePersona(personaId, referenceDate);
  const cutoff = addDaysIso(referenceDate, -30);

  const overlapRows =
    mode === 'full'
      ? persona.transactions
      : persona.transactions.filter((tx) => tx.date >= cutoff);

  const freshRows =
    mode === 'overlap' ? getExtraFreshTransactions(personaId, referenceDate) : [];

  const combined = [
    ...freshRows.map((tx) => ({
      date: tx.date,
      description: tx.rawDescription,
      amount: tx.amount,
      category: tx.category,
    })),
    ...overlapRows.map((tx) => ({
      date: tx.date,
      description: tx.rawDescription,
      amount: tx.amount,
      category: tx.category,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const lines = [
    'Date,Description,Amount,Category',
    ...combined.map(
      (row) =>
        `${row.date},${escapeCsvCell(row.description)},${row.amount.toFixed(2)},${escapeCsvCell(row.category)}`,
    ),
  ];

  return {
    fileName: `tideline-${personaId}-${mode}-statement.csv`,
    mimeType: 'text/csv;charset=utf-8',
    content: `${lines.join('\n')}\n`,
    overlapCount: overlapRows.length,
    newCount: freshRows.length,
  };
}

function toOfxDate(iso: IsoDate): string {
  return `${iso.replace(/-/g, '')}120000`;
}

function escapeOfxText(text: string): string {
  return text.replace(/[<>]/g, ' ').trim();
}

/**
 * Generates a standards-compliant OFX 1.02 bank statement for `personaId`.
 */
export function generateSampleOfx(
  personaId: SamplePersonaId,
  referenceDate: IsoDate = todayIso(),
  mode: 'overlap' | 'full' = 'overlap',
): GeneratedStatementFile {
  const persona = getSamplePersona(personaId, referenceDate);
  const cutoff = addDaysIso(referenceDate, -30);

  const overlapRows =
    mode === 'full'
      ? persona.transactions
      : persona.transactions.filter((tx) => tx.date >= cutoff);

  const freshRows =
    mode === 'overlap' ? getExtraFreshTransactions(personaId, referenceDate) : [];

  const combined = [
    ...freshRows.map((tx, idx) => ({
      fitid: `${personaId.toUpperCase()}-NEW-${idx + 1}-${tx.date.replace(/-/g, '')}`,
      date: tx.date,
      description: tx.rawDescription,
      amount: tx.amount,
    })),
    ...overlapRows.map((tx) => ({
      fitid: tx.id.toUpperCase(),
      date: tx.date,
      description: tx.rawDescription,
      amount: tx.amount,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const dtStart = combined.length > 0 ? toOfxDate(combined[combined.length - 1].date) : toOfxDate(referenceDate);
  const dtEnd = toOfxDate(referenceDate);

  const trnBlocks = combined
    .map((tx) => {
      const trnType = tx.amount >= 0 ? 'CREDIT' : 'DEBIT';
      const safeName = escapeOfxText(tx.description);
      return [
        '          <STMTTRN>',
        `            <TRNTYPE>${trnType}`,
        `            <DTPOSTED>${toOfxDate(tx.date)}`,
        `            <TRNAMT>${tx.amount.toFixed(2)}`,
        `            <FITID>${tx.fitid}`,
        `            <NAME>${safeName.slice(0, 32)}`,
        `            <MEMO>${safeName}`,
        '          </STMTTRN>',
      ].join('\n');
    })
    .join('\n');

  const content = [
    'OFXHEADER:100',
    'DATA:OFXSGML',
    'VERSION:102',
    'SECURITY:NONE',
    'ENCODING:USASCII',
    'CHARSET:1252',
    'COMPRESSION:NONE',
    'OLDFILEUID:NONE',
    'NEWFILEUID:NONE',
    '',
    '<OFX>',
    '  <SIGNONMSGSRSV1>',
    '    <SONRS>',
    '      <STATUS>',
    '        <CODE>0',
    '        <SEVERITY>INFO',
    '      </STATUS>',
    `      <DTSERVER>${dtEnd}`,
    '      <LANGUAGE>ENG',
    '    </SONRS>',
    '  </SIGNONMSGSRSV1>',
    '  <BANKMSGSRSV1>',
    '    <STMTTRNRS>',
    '      <TRNUID>1001',
    '      <STATUS>',
    '        <CODE>0',
    '        <SEVERITY>INFO',
    '      </STATUS>',
    '      <STMTRS>',
    '        <CURDEF>USD',
    '        <BANKACCTFROM>',
    '          <BANKID>021000021',
    `          <ACCTID>TIDELINE-${personaId.toUpperCase()}-001`,
    '          <ACCTTYPE>CHECKING',
    '        </BANKACCTFROM>',
    '        <BANKTRANLIST>',
    `          <DTSTART>${dtStart}`,
    `          <DTEND>${dtEnd}`,
    trnBlocks,
    '        </BANKTRANLIST>',
    '        <LEDGERBAL>',
    `          <BALAMT>${persona.settings.startingBalance.toFixed(2)}`,
    `          <DTASOF>${dtEnd}`,
    '        </LEDGERBAL>',
    '      </STMTRS>',
    '    </STMTTRNRS>',
    '  </BANKMSGSRSV1>',
    '</OFX>',
    '',
  ].join('\n');

  return {
    fileName: `tideline-${personaId}-${mode}-statement.ofx`,
    mimeType: 'application/x-ofx',
    content,
    overlapCount: overlapRows.length,
    newCount: freshRows.length,
  };
}
