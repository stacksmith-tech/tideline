/**
 * Historical weekly variable spending estimator.
 *
 * Computes baseline day-to-day discretionary/variable outflow (groceries, dining,
 * transit, shopping, etc.) by excluding active recurring bills and large one-off
 * anomalies over the trailing 90-day window.
 */

import type {
  IsoDate,
  RecurringRule,
  Transaction,
  VariableSpendEstimate,
} from '../types/domain';
import { addDays, diffDays, roundCents, todayIsoDate } from './dates';

const MAX_WINDOW_DAYS = 90;
const MIN_SAMPLE_DAYS = 14;
const ONE_OFF_ANOMALY_THRESHOLD = 1500;

function normalizeMerchantKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Estimates weekly variable spending from historical transactions by excluding
 * active recurring rule merchants and large one-off outflows (> $1,500).
 */
export function estimateWeeklyVariableSpend(
  transactions: readonly Transaction[],
  recurringRules: readonly RecurringRule[],
  referenceDate?: IsoDate,
): VariableSpendEstimate {
  if (transactions.length === 0) {
    return {
      weeklyAverage: 0,
      monthlyAverage: 0,
      sampleDays: 0,
      excludedRecurringCount: 0,
      byCategory: [],
    };
  }

  let latestTxDate = transactions[0].date;
  for (const tx of transactions) {
    if (tx.date > latestTxDate) {
      latestTxDate = tx.date;
    }
  }

  let windowEnd: IsoDate = referenceDate ?? latestTxDate ?? todayIsoDate();
  let windowStart: IsoDate = addDays(windowEnd, -(MAX_WINDOW_DAYS - 1));

  let inWindow = transactions.filter(
    (tx) => tx.date >= windowStart && tx.date <= windowEnd,
  );

  // If caller passed a referenceDate far ahead of an older uploaded statement,
  // gracefully fall back to the 90-day window ending at the statement's latest date.
  if (inWindow.length === 0 && referenceDate && latestTxDate < windowStart) {
    windowEnd = latestTxDate;
    windowStart = addDays(windowEnd, -(MAX_WINDOW_DAYS - 1));
    inWindow = transactions.filter(
      (tx) => tx.date >= windowStart && tx.date <= windowEnd,
    );
  }

  if (inWindow.length === 0) {
    return {
      weeklyAverage: 0,
      monthlyAverage: 0,
      sampleDays: 0,
      excludedRecurringCount: 0,
      byCategory: [],
    };
  }

  const activeRecurringMerchants = new Set<string>();
  for (const rule of recurringRules) {
    if (!rule.active) continue;
    const key = normalizeMerchantKey(rule.merchant);
    if (key) activeRecurringMerchants.add(key);
  }

  let earliestInWindow = inWindow[0].date;
  let excludedRecurringCount = 0;
  let totalVariableOutflow = 0;
  const categoryTotals = new Map<string, number>();

  for (const tx of inWindow) {
    if (tx.date < earliestInWindow) {
      earliestInWindow = tx.date;
    }

    if (tx.amount >= 0) continue;

    const merchantKey = normalizeMerchantKey(tx.merchant || tx.rawDescription);
    if (activeRecurringMerchants.has(merchantKey)) {
      excludedRecurringCount++;
      continue;
    }

    const magnitude = Math.abs(tx.amount);
    if (magnitude > ONE_OFF_ANOMALY_THRESHOLD) {
      continue;
    }

    totalVariableOutflow += magnitude;
    const cat = tx.category?.trim() || 'General';
    categoryTotals.set(cat, (categoryTotals.get(cat) ?? 0) + magnitude);
  }

  const rawSpan = diffDays(earliestInWindow, windowEnd) + 1;
  const sampleDays = Math.max(MIN_SAMPLE_DAYS, Math.min(MAX_WINDOW_DAYS, rawSpan));
  const weeks = sampleDays / 7;

  const rawWeekly = totalVariableOutflow / weeks;
  const weeklyAverage = Math.round(rawWeekly / 5) * 5;
  const monthlyAverage = roundCents((weeklyAverage * 52) / 12);

  const byCategory = [...categoryTotals.entries()]
    .map(([category, total]) => ({
      category,
      weeklyAverage: roundCents(total / weeks),
    }))
    .filter((entry) => entry.weeklyAverage > 0)
    .sort((a, b) => {
      if (b.weeklyAverage !== a.weeklyAverage) {
        return b.weeklyAverage - a.weeklyAverage;
      }
      return a.category.localeCompare(b.category);
    });

  return {
    weeklyAverage,
    monthlyAverage,
    sampleDays,
    excludedRecurringCount,
    byCategory,
  };
}
