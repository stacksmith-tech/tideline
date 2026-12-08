/**
 * Recurring transaction cadence classifier & subscription price-hike detector.
 */

import type {
  Cadence,
  IsoDate,
  PriceHikeAlert,
  RecurringRule,
  Transaction,
} from '../types/domain';
import type { RecurringDetectionResult } from '../types/contracts';
import {
  addDays,
  diffDays,
  parseIsoParts,
  parseIsoUtc,
  periodsPerYear,
  roundCents,
  stepCadence,
  todayIsoDate,
} from './dates';

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function stdDev(values: readonly number[]): number {
  if (values.length <= 1) return 0;
  const avg = mean(values);
  const variance = values.reduce((acc, v) => acc + (v - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

interface CadenceSpec {
  cadence: Cadence;
  targetDays: number;
  minDays: number;
  maxDays: number;
  maxStdDev: number;
  minCount: number;
}

const CADENCE_SPECS: readonly CadenceSpec[] = [
  { cadence: 'weekly', targetDays: 7, minDays: 6, maxDays: 8, maxStdDev: 1.5, minCount: 3 },
  { cadence: 'biweekly', targetDays: 14, minDays: 12, maxDays: 16, maxStdDev: 2.0, minCount: 3 },
  { cadence: 'semimonthly', targetDays: 15.2, minDays: 12, maxDays: 18, maxStdDev: 2.6, minCount: 3 },
  { cadence: 'monthly', targetDays: 30.44, minDays: 26, maxDays: 34, maxStdDev: 3.5, minCount: 2 },
  { cadence: 'quarterly', targetDays: 91.25, minDays: 82, maxDays: 100, maxStdDev: 6.0, minCount: 2 },
  { cadence: 'annual', targetDays: 365.25, minDays: 350, maxDays: 380, maxStdDev: 10.0, minCount: 2 },
];

const NOISY_CATEGORIES = new Set([
  'groceries',
  'dining',
  'shopping',
  'transit',
  'business gear',
  'general',
  'entertainment',
]);

function isSemimonthlyPattern(dates: readonly IsoDate[]): boolean {
  if (dates.length < 3) return false;
  const daysOfMonth = dates.map((d) => parseIsoParts(d).day);
  const weekdays = dates.map((d) => parseIsoUtc(d).getUTCDay());

  // Biweekly hits the same weekday consistently; semimonthly shifts across weekdays
  const weekdayCounts = new Map<number, number>();
  for (const wd of weekdays) {
    weekdayCounts.set(wd, (weekdayCounts.get(wd) ?? 0) + 1);
  }
  const maxWeekdayShare = Math.max(...weekdayCounts.values()) / weekdays.length;

  // Check if day-of-month clusters tightly around two anchor days ~14-16 days apart
  const sortedDom = [...daysOfMonth].sort((a, b) => a - b);
  const lowCluster = sortedDom.filter((d) => d <= 16);
  const highCluster = sortedDom.filter((d) => d >= 14);

  // Classic 1st & 15th:
  const near1 = daysOfMonth.filter((d) => d <= 3 || d >= 29).length;
  const near15 = daysOfMonth.filter((d) => d >= 13 && d <= 17).length;
  const is1And15 =
    near1 >= 1 &&
    near15 >= 1 &&
    near1 + near15 >= Math.ceil(dates.length * 0.85);

  // Classic 15th & end-of-month (28-31):
  const nearEnd = daysOfMonth.filter((d) => d >= 27).length;
  const is15AndEnd =
    near15 >= 1 &&
    nearEnd >= 1 &&
    near15 + nearEnd >= Math.ceil(dates.length * 0.85);

  if ((is1And15 || is15AndEnd) && maxWeekdayShare < 0.8) {
    return true;
  }

  // Fallback: gaps include 15-17 days and weekday varies significantly
  if (lowCluster.length > 0 && highCluster.length > 0 && maxWeekdayShare < 0.65) {
    const gaps: number[] = [];
    for (let i = 1; i < dates.length; i++) {
      gaps.push(diffDays(dates[i - 1], dates[i]));
    }
    const avgGap = mean(gaps);
    if (avgGap >= 14.6 && avgGap <= 16.5) {
      return true;
    }
  }

  return false;
}

/**
 * Evaluates whether a series of absolute amounts is stable or cleanly piecewise-constant
 * (allowing for a single subscription price hike without penalizing amount stability).
 */
function computeAmountStabilityScore(absAmounts: readonly number[]): {
  cv: number;
  score: number;
  isPiecewiseStable: boolean;
} {
  const avg = mean(absAmounts);
  if (avg <= 0) {
    return { cv: 1, score: 0, isPiecewiseStable: false };
  }
  const cv = stdDev(absAmounts) / avg;

  // Check if amounts are nearly identical overall
  if (cv <= 0.02) {
    return { cv, score: 1.0, isPiecewiseStable: true };
  }

  // Check piecewise-constant (e.g. $15.99 x3 then $19.99 x2)
  if (absAmounts.length >= 3) {
    for (let k = 1; k < absAmounts.length; k++) {
      const left = absAmounts.slice(0, k);
      const right = absAmounts.slice(k);
      const leftAvg = mean(left);
      const rightAvg = mean(right);
      const leftStable = left.every((v) => Math.abs(v - leftAvg) <= Math.max(0.5, leftAvg * 0.03));
      const rightStable = right.every((v) => Math.abs(v - rightAvg) <= Math.max(0.5, rightAvg * 0.03));
      if (leftStable && rightStable) {
        return { cv, score: 0.96, isPiecewiseStable: true };
      }
    }
  }

  const score = Math.max(0.3, Math.min(1, 1 - cv * 1.4));
  return { cv, score, isPiecewiseStable: false };
}

interface CadenceMatch {
  cadence: Cadence;
  confidence: number;
  anchorDay: number;
}

function classifySeries(txs: readonly Transaction[]): CadenceMatch | null {
  const n = txs.length;
  if (n < 2) return null;

  const dates = txs.map((t) => t.date);
  const absAmounts = txs.map((t) => Math.abs(t.amount));
  const gaps: number[] = [];
  for (let i = 1; i < n; i++) {
    gaps.push(diffDays(dates[i - 1], dates[i]));
  }

  // Filter out 0-day duplicates only for gap analysis? No: if a merchant has many 0-day gaps,
  // it's noisy retail/dining, not a clean recurring bill.
  if (gaps.some((g) => g <= 0)) {
    return null;
  }

  const categoryLower = (txs[n - 1].category || '').toLowerCase();
  const isNoisyCategory = NOISY_CATEGORIES.has(categoryLower);

  // Noisy categories (dining, groceries, shopping, transit) require >= 3 observations
  // AND very tight amount & interval consistency to ever be treated as recurring.
  if (isNoisyCategory && n < 3) {
    return null;
  }

  const medianGap = median(gaps);
  const gapSd = stdDev(gaps);
  const amountStats = computeAmountStabilityScore(absAmounts);

  // Reject wildly varying amounts (unless piecewise-stable like a price hike)
  const maxAllowedCv = isNoisyCategory ? 0.08 : 0.35;
  if (!amountStats.isPiecewiseStable && amountStats.cv > maxAllowedCv) {
    return null;
  }

  // Evaluate candidate cadences
  let bestMatch: CadenceMatch | null = null;
  const semimonthlyHint = isSemimonthlyPattern(dates);

  for (const spec of CADENCE_SPECS) {
    if (n < spec.minCount) continue;

    // Disambiguate biweekly vs semimonthly
    if (spec.cadence === 'biweekly' && semimonthlyHint) continue;
    if (spec.cadence === 'semimonthly' && !semimonthlyHint) continue;

    // Check median gap falls inside cadence window
    if (medianGap < spec.minDays || medianGap > spec.maxDays) {
      continue;
    }

    const inWindowCount = gaps.filter(
      (g) => g >= spec.minDays && g <= spec.maxDays,
    ).length;
    const matchRatio = inWindowCount / gaps.length;

    if (n === 2) {
      // Strict bar for 2-observation rules (monthly, quarterly, annual)
      const singleGap = gaps[0];
      const relAmtDiff =
        Math.abs(absAmounts[1] - absAmounts[0]) /
        Math.max(absAmounts[0], absAmounts[1], 0.01);

      if (spec.cadence === 'monthly') {
        const d1 = parseIsoParts(dates[0]).day;
        const d2 = parseIsoParts(dates[1]).day;
        if (singleGap < 28 || singleGap > 32 || Math.abs(d1 - d2) > 2 || relAmtDiff > 0.05) {
          continue;
        }
      } else if (spec.cadence === 'quarterly') {
        if (singleGap < 85 || singleGap > 98 || relAmtDiff > 0.12) {
          continue;
        }
      } else if (spec.cadence === 'annual') {
        if (singleGap < 355 || singleGap > 376 || relAmtDiff > 0.15) {
          continue;
        }
      }
    } else {
      const requiredMatchRatio = isNoisyCategory ? 0.85 : 0.7;
      if (matchRatio < requiredMatchRatio) continue;
      if (gapSd > spec.maxStdDev) continue;
    }

    // Interval regularity score (0..1)
    const normalizedJitter = Math.min(1, gapSd / Math.max(spec.maxStdDev, 1));
    const targetDeviation = Math.abs(medianGap - spec.targetDays) / spec.targetDays;
    const intervalScore = Math.max(
      0,
      Math.min(1, matchRatio * 0.65 + (1 - normalizedJitter) * 0.25 + Math.max(0, 1 - targetDeviation * 4) * 0.1),
    );

    // Observation count score (0..1)
    const countScore =
      n >= 5 ? 0.99 : n === 4 ? 0.94 : n === 3 ? 0.86 : 0.78;

    const rawConfidence =
      0.45 * intervalScore + 0.30 * amountStats.score + 0.25 * countScore;
    const confidence = Math.round(Math.max(0, Math.min(0.99, rawConfidence)) * 100) / 100;

    const minConfidence = isNoisyCategory ? 0.85 : 0.65;
    if (confidence < minConfidence) continue;

    // Anchor day-of-month (median of observed days)
    const anchorDay = Math.round(median(dates.map((d) => parseIsoParts(d).day)));

    if (!bestMatch || confidence > bestMatch.confidence) {
      bestMatch = {
        cadence: spec.cadence,
        confidence,
        anchorDay,
      };
    }
  }

  return bestMatch;
}

/**
 * Computes the next expected occurrence strictly on or after `referenceDate`
 * by stepping forward from the last observed transaction date according to `cadence`.
 */
function computeNextDate(
  lastObservedDate: IsoDate,
  cadence: Cadence,
  referenceDate: IsoDate,
  anchorDay: number,
  observedDates: readonly IsoDate[],
): IsoDate {
  // For semimonthly 1st & 15th schedules, step between the two observed anchor days
  if (cadence === 'semimonthly') {
    const doms = observedDates.map((d) => parseIsoParts(d).day);
    const hasEarly = doms.some((d) => d <= 3);
    const hasMid = doms.some((d) => d >= 13 && d <= 17);
    if (hasEarly && hasMid) {
      // Explicit 1st & 15th stepper
      let current = lastObservedDate;
      for (let i = 0; i < 240; i++) {
        const { year, month, day } = parseIsoParts(current);
        const nextCandidate =
          day < 15
            ? `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-15`
            : stepCadence(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`, 'monthly', 1, 1);
        current = nextCandidate;
        if (current >= referenceDate) {
          return current;
        }
      }
    }
  }

  // For quarterly anchored on exact ~91-day spacing vs monthly day-of-month:
  // If observed dates all share the same day-of-month (within ±1), use calendar month stepping;
  // otherwise for exact 91-day intervals (e.g. quarterly tax), step by calendar 3 months
  // or 91 days cleanly. Using stepCadence handles both cleanly!
  let step = 1;
  const useAnchorDay =
    cadence === 'monthly' || cadence === 'quarterly' || cadence === 'annual'
      ? anchorDay
      : undefined;

  // Check if quarterly dates have exact 91-day spacing vs fixed day-of-month
  if (cadence === 'quarterly' && observedDates.length >= 2) {
    const lastGap = diffDays(
      observedDates[observedDates.length - 2],
      observedDates[observedDates.length - 1],
    );
    const domDiff = Math.abs(
      parseIsoParts(observedDates[observedDates.length - 2]).day -
        parseIsoParts(observedDates[observedDates.length - 1]).day,
    );
    if (lastGap === 91 && domDiff > 0) {
      let candidate = addDays(lastObservedDate, 91);
      while (candidate < referenceDate) {
        candidate = addDays(candidate, 91);
      }
      return candidate;
    }
  }

  let candidate = stepCadence(lastObservedDate, cadence, step, useAnchorDay);
  while (candidate < referenceDate && step < 2000) {
    step++;
    candidate = stepCadence(lastObservedDate, cadence, step, useAnchorDay);
  }
  return candidate;
}

/**
 * Detects a sustained price hike on a recurring outflow series with >= 3 observations.
 * Flags when recent charge(s) jumped >= 5% AND >= $1.00 above a stable prior baseline.
 */
function detectPriceHike(
  txs: readonly Transaction[],
  merchant: string,
  cadence: Cadence,
): PriceHikeAlert | null {
  const n = txs.length;
  if (n < 3) return null;

  // Only detect price hikes on outflows
  if (txs[n - 1].amount >= 0) return null;

  const amounts = txs.map((t) => roundCents(Math.abs(t.amount)));

  let bestSplit: {
    index: number;
    previousAmount: number;
    currentAmount: number;
    deltaAmount: number;
    deltaPercent: number;
    varianceScore: number;
  } | null = null;

  // Try split points k where:
  // prior = trailing window before k (2..4 items, or 1 item if recent has >= 2 items)
  // recent = amounts[k..n-1]
  for (let k = n - 1; k >= 1; k--) {
    const recent = amounts.slice(k);
    const priorStart = Math.max(0, k - 4);
    const prior = amounts.slice(priorStart, k);

    // Require at least 2 baseline observations if only 1 recent observation,
    // or at least 1 baseline observation if >= 2 stable recent observations.
    if (recent.length === 1 && prior.length < 2) continue;
    if (prior.length < 1) continue;

    const priorMed = roundCents(median(prior));
    const recentMed = roundCents(median(recent));
    if (priorMed <= 0) continue;

    // Both prior and recent segments must be internally stable (within ±3% or ±$0.50)
    const priorTolerance = Math.max(0.5, priorMed * 0.03);
    const recentTolerance = Math.max(0.5, recentMed * 0.03);

    const priorStable = prior.every((v) => Math.abs(v - priorMed) <= priorTolerance);
    const recentStable = recent.every((v) => Math.abs(v - recentMed) <= recentTolerance);
    if (!priorStable || !recentStable) continue;

    // Every recent observation must be strictly higher than the prior max
    const priorMax = Math.max(...prior);
    if (!recent.every((v) => v > priorMax + 0.005)) continue;

    const deltaAmount = roundCents(recentMed - priorMed);
    const deltaPercent = roundCents((deltaAmount / priorMed) * 100);

    if (deltaAmount >= 1.0 && deltaPercent >= 5.0) {
      const varianceScore = stdDev(prior) + stdDev(recent);
      if (
        !bestSplit ||
        varianceScore < bestSplit.varianceScore - 1e-6 ||
        (Math.abs(varianceScore - bestSplit.varianceScore) <= 1e-6 && k > bestSplit.index)
      ) {
        bestSplit = {
          index: k,
          previousAmount: priorMed,
          currentAmount: recentMed,
          deltaAmount,
          deltaPercent,
          varianceScore,
        };
      }
    }
  }

  if (!bestSplit) return null;

  const detectedDate = txs[bestSplit.index].date;
  const annualizedImpact = roundCents(bestSplit.deltaAmount * periodsPerYear(cadence));

  return {
    id: `hike-${slugify(merchant)}-${detectedDate}`,
    merchant,
    previousAmount: bestSplit.previousAmount,
    currentAmount: bestSplit.currentAmount,
    deltaAmount: bestSplit.deltaAmount,
    deltaPercent: bestSplit.deltaPercent,
    detectedDate,
    annualizedImpact,
  };
}

/**
 * Analyzes transaction history to detect recurring income & bills and flag
 * subscription / recurring bill price hikes.
 */
export function detectRecurringAndHikes(
  transactions: readonly Transaction[],
  referenceDate: IsoDate = todayIsoDate(),
): RecurringDetectionResult {
  const groups = new Map<string, Transaction[]>();

  for (const tx of transactions) {
    if (!tx.date || tx.amount === 0) continue;
    const merchantKey = (tx.merchant || tx.rawDescription || '').trim().toLowerCase();
    if (!merchantKey) continue;
    const dir = tx.amount > 0 ? 'in' : 'out';
    const key = `${merchantKey}|${dir}`;
    const list = groups.get(key);
    if (list) {
      list.push(tx);
    } else {
      groups.set(key, [tx]);
    }
  }

  const rules: RecurringRule[] = [];
  const priceHikes: PriceHikeAlert[] = [];

  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => a.date.localeCompare(b.date));
    const match = classifySeries(sorted);
    if (!match) continue;

    const latest = sorted[sorted.length - 1];
    const merchant = latest.merchant.trim() || latest.rawDescription.trim();
    const category = latest.category || (latest.amount > 0 ? 'Income' : 'General');
    const amount = roundCents(latest.amount);
    const nextDate = computeNextDate(
      latest.date,
      match.cadence,
      referenceDate,
      match.anchorDay,
      sorted.map((t) => t.date),
    );

    rules.push({
      id: `rule-auto-${slugify(merchant)}-${amount > 0 ? 'in' : 'out'}`,
      merchant,
      category,
      amount,
      cadence: match.cadence,
      nextDate,
      active: true,
      confidence: match.confidence,
      isAutoDetected: true,
      dayShiftOverride: 0,
    });

    if (amount < 0 && sorted.length >= 3) {
      const hike = detectPriceHike(sorted, merchant, match.cadence);
      if (hike) {
        priceHikes.push(hike);
      }
    }
  }

  // Deterministic ordering: income first, then largest absolute monthly-equivalent impact
  rules.sort((a, b) => {
    const aIncome = a.amount > 0 ? 0 : 1;
    const bIncome = b.amount > 0 ? 0 : 1;
    if (aIncome !== bIncome) return aIncome - bIncome;
    const aImpact = Math.abs(a.amount) * periodsPerYear(a.cadence);
    const bImpact = Math.abs(b.amount) * periodsPerYear(b.cadence);
    if (bImpact !== aImpact) return bImpact - aImpact;
    return a.merchant.localeCompare(b.merchant);
  });

  priceHikes.sort((a, b) => {
    if (b.annualizedImpact !== a.annualizedImpact) {
      return b.annualizedImpact - a.annualizedImpact;
    }
    return a.merchant.localeCompare(b.merchant);
  });

  return { rules, priceHikes };
}
