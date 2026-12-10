import type { Cadence, IsoDate } from '../types/domain';

const currencyFormatterCache = new Map<string, Intl.NumberFormat>();

function getCurrencyFormatter(
  currency: string,
  fractionDigits: number,
): Intl.NumberFormat {
  const key = `${currency}:${fractionDigits}`;
  let fmt = currencyFormatterCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
    currencyFormatterCache.set(key, fmt);
  }
  return fmt;
}

export function formatCurrency(
  value: number,
  currency = 'USD',
  opts?: { decimals?: number },
): string {
  const decimals = opts?.decimals ?? (Math.abs(value) >= 1000 ? 0 : 2);
  const safe = Object.is(value, -0) ? 0 : value;
  return getCurrencyFormatter(currency, decimals).format(safe);
}

export function formatCurrencyExact(value: number, currency = 'USD'): string {
  const safe = Object.is(value, -0) ? 0 : value;
  return getCurrencyFormatter(currency, 2).format(safe);
}

export function formatSignedCurrency(
  value: number,
  currency = 'USD',
  opts?: { decimals?: number },
): string {
  if (Math.abs(value) < 0.005) {
    return formatCurrency(0, currency, opts);
  }
  const sign = value > 0 ? '+' : '-';
  return `${sign}${formatCurrency(Math.abs(value), currency, opts)}`;
}

export function formatCompactCurrency(value: number, currency = 'USD'): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  const symbol = currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$';
  if (abs >= 1_000_000) {
    return `${sign}${symbol}${(abs / 1_000_000).toFixed(1)}M`;
  }
  if (abs >= 10_000) {
    return `${sign}${symbol}${(abs / 1_000).toFixed(1)}k`;
  }
  if (abs >= 1_000) {
    const k = abs / 1_000;
    return `${sign}${symbol}${Number.isInteger(k) ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return `${sign}${symbol}${Math.round(abs)}`;
}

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

export function nextMonthlyDayIso(referenceIso: IsoDate, dayOfMonth: number): IsoDate {
  const ref = parseIsoUtc(referenceIso);
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  const daysInThisMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const clampedThis = Math.min(Math.max(1, dayOfMonth), daysInThisMonth);
  const thisMonth = formatIsoUtc(new Date(Date.UTC(y, m, clampedThis)));
  if (thisMonth > referenceIso) {
    return thisMonth;
  }
  const nextMonthStart = new Date(Date.UTC(y, m + 1, 1));
  const ny = nextMonthStart.getUTCFullYear();
  const nm = nextMonthStart.getUTCMonth();
  const daysInNextMonth = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const clampedNext = Math.min(Math.max(1, dayOfMonth), daysInNextMonth);
  return formatIsoUtc(new Date(Date.UTC(ny, nm, clampedNext)));
}

function parseIsoLocal(iso: IsoDate): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

const shortDateFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});

const fullDateFmt = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const monthYearFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
});

export function formatShortDate(iso: IsoDate): string {
  if (!iso) return '—';
  return shortDateFmt.format(parseIsoLocal(iso));
}

export function formatFullDate(iso: IsoDate): string {
  if (!iso) return '—';
  return fullDateFmt.format(parseIsoLocal(iso));
}

export function formatMonthYear(iso: IsoDate): string {
  if (!iso) return '—';
  return monthYearFmt.format(parseIsoLocal(iso));
}

export function diffDaysIso(fromIso: IsoDate, toIso: IsoDate): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const a = Date.UTC(fy, (fm || 1) - 1, fd || 1);
  const b = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.round((b - a) / 86_400_000);
}

export function formatRelativeDay(targetIso: IsoDate, referenceIso: IsoDate): string {
  const diff = diffDaysIso(referenceIso, targetIso);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1) return `in ${diff}d`;
  return `${Math.abs(diff)}d ago`;
}

export const CADENCE_LABELS: Record<Cadence, string> = {
  weekly: 'Weekly',
  biweekly: 'Biweekly',
  semimonthly: 'Twice / mo',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annual: 'Annual',
};

export function getCategoryTone(category: string): string {
  const normalized = category.toLowerCase();
  if (normalized.includes('income') || normalized.includes('payroll') || normalized.includes('salary')) {
    return 'bg-teal-50 text-teal-700 border-teal-200/80 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/70';
  }
  if (normalized.includes('housing') || normalized.includes('rent')) {
    return 'bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/70';
  }
  if (normalized.includes('sub') || normalized.includes('software') || normalized.includes('cloud')) {
    return 'bg-violet-50 text-violet-700 border-violet-200/80 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/70';
  }
  if (normalized.includes('debt') || normalized.includes('credit') || normalized.includes('tax')) {
    return 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70';
  }
  if (normalized.includes('utilit') || normalized.includes('internet') || normalized.includes('phone')) {
    return 'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70';
  }
  if (normalized.includes('grocer') || normalized.includes('dining') || normalized.includes('food')) {
    return 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700/70';
}
