/**
 * Pure, timezone-safe UTC calendar date helpers for the simulation engine.
 */

import type { Cadence, IsoDate } from '../types/domain';

export function roundCents(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function todayIsoDate(now: Date = new Date()): IsoDate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoParts(iso: IsoDate): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return {
    year: Number.isFinite(y) ? y : 1970,
    month: Number.isFinite(m) ? m : 1,
    day: Number.isFinite(d) ? d : 1,
  };
}

export function parseIsoUtc(iso: IsoDate): Date {
  const { year, month, day } = parseIsoParts(iso);
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatIsoUtc(date: Date): IsoDate {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysInMonthUtc(year: number, monthIndexZero: number): number {
  return new Date(Date.UTC(year, monthIndexZero + 1, 0)).getUTCDate();
}

export function makeClampedIsoDate(
  year: number,
  monthIndexZero: number,
  day: number,
): IsoDate {
  const normalized = new Date(Date.UTC(year, monthIndexZero, 1));
  const y = normalized.getUTCFullYear();
  const m = normalized.getUTCMonth();
  const clampedDay = Math.min(Math.max(1, day), daysInMonthUtc(y, m));
  return formatIsoUtc(new Date(Date.UTC(y, m, clampedDay)));
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  const dt = parseIsoUtc(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatIsoUtc(dt);
}

/**
 * Signed integer day difference `b - a`.
 */
export function diffDays(a: IsoDate, b: IsoDate): number {
  const msPerDay = 86_400_000;
  return Math.round((parseIsoUtc(b).getTime() - parseIsoUtc(a).getTime()) / msPerDay);
}

/**
 * Adds `months` calendar months to `iso`, clamping day-of-month to the target
 * month's length (e.g. Jan 31 + 1 month -> Feb 28/29, + 2 months -> Mar 31).
 */
export function addMonthsClamped(
  iso: IsoDate,
  months: number,
  anchorDayOverride?: number,
): IsoDate {
  const { year, month, day } = parseIsoParts(iso);
  const targetDay = anchorDayOverride ?? day;
  return makeClampedIsoDate(year, month - 1 + months, targetDay);
}

/**
 * Advances a semimonthly schedule by `steps` half-month cycles from `anchorIso`.
 *
 * Pair convention based on `anchorDay`:
 * - `1..14`: alternates `(d, d + 14)` (e.g., 1st & 15th)
 * - `15`: alternates `(15, month-end)` (15th & 28/29/30/31)
 * - `16..31`: alternates `(d - 15, d)` (e.g., 30th -> 15th -> 30th)
 */
export function addSemimonthlySteps(anchorIso: IsoDate, steps: number): IsoDate {
  if (steps === 0) return anchorIso;
  const { year, month, day } = parseIsoParts(anchorIso);
  const baseMonthIndex = month - 1;

  let firstDay: number;
  let secondDay: number;
  let startsOnSecond: boolean;

  if (day <= 14) {
    firstDay = day;
    secondDay = day + 14;
    startsOnSecond = false;
  } else if (day === 15) {
    firstDay = 15;
    secondDay = 31; // clamped to last day of month
    startsOnSecond = false;
  } else {
    firstDay = day - 15;
    secondDay = day;
    startsOnSecond = true;
  }

  const startSlot = startsOnSecond ? 1 : 0;
  const totalSlots = startSlot + steps;
  const monthDelta = Math.floor(totalSlots / 2);
  const slot = ((totalSlots % 2) + 2) % 2;
  const targetDay = slot === 0 ? firstDay : secondDay;

  return makeClampedIsoDate(year, baseMonthIndex + monthDelta, targetDay);
}

/**
 * Steps `anchorIso` forward by `stepIndex` cadence periods without cumulative
 * month-end drift.
 */
export function stepCadence(
  anchorIso: IsoDate,
  cadence: Cadence,
  stepIndex: number,
  anchorDayOverride?: number,
): IsoDate {
  switch (cadence) {
    case 'weekly':
      return addDays(anchorIso, stepIndex * 7);
    case 'biweekly':
      return addDays(anchorIso, stepIndex * 14);
    case 'semimonthly':
      return addSemimonthlySteps(anchorIso, stepIndex);
    case 'monthly':
      return addMonthsClamped(anchorIso, stepIndex, anchorDayOverride);
    case 'quarterly':
      return addMonthsClamped(anchorIso, stepIndex * 3, anchorDayOverride);
    case 'annual':
      return addMonthsClamped(anchorIso, stepIndex * 12, anchorDayOverride);
  }
}

export function periodsPerYear(cadence: Cadence): number {
  switch (cadence) {
    case 'weekly':
      return 52;
    case 'biweekly':
      return 26;
    case 'semimonthly':
      return 24;
    case 'monthly':
      return 12;
    case 'quarterly':
      return 4;
    case 'annual':
      return 1;
  }
}
