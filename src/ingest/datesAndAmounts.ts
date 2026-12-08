/**
 * Date and currency amount parsing utilities for CSV & OFX statement ingestion.
 */

import type { IsoDate } from '../types/domain';

const MONTH_MAP: Readonly<Record<string, number>> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2199 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function formatYmd(year: number, month: number, day: number): IsoDate | null {
  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function expandTwoDigitYear(yy: number): number {
  return yy <= 69 ? 2000 + yy : 1900 + yy;
}

/**
 * Parses common bank statement date formats into canonical `YYYY-MM-DD`:
 * - `YYYY-MM-DD` (and ISO datetime prefixes `YYYY-MM-DDTHH:mm...` / `YYYY-MM-DD HH:mm...`)
 * - `YYYY/MM/DD`
 * - `MM/DD/YYYY`, `M/D/YYYY`, `MM/DD/YY`, `M/D/YY`
 * - `MM-DD-YYYY`, `M-D-YYYY`, `MM-DD-YY`
 * - `DD-MMM-YYYY`, `D-MMM-YYYY`, `DD MMM YYYY`, `DD-MMM-YY`
 * - `MMM DD, YYYY`, `MMM D YYYY`
 */
export function parseDateToIso(raw: string): IsoDate | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1. YYYY-MM-DD or YYYY/MM/DD (with optional trailing timestamp)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  if (isoMatch) {
    return formatYmd(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  // 2. MM/DD/YYYY or M/D/YY (also supports MM-DD-YYYY / MM-DD-YY)
  const usMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?$/i.exec(
    trimmed,
  );
  if (usMatch) {
    const first = Number(usMatch[1]);
    const second = Number(usMatch[2]);
    const rawYear = Number(usMatch[3]);
    const year = usMatch[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    // Standard US M/D/Y first; if month > 12 and day <= 12, accept D/M/Y fallback
    if (first <= 12) {
      return formatYmd(year, first, second);
    }
    if (second <= 12) {
      return formatYmd(year, second, first);
    }
    return null;
  }

  // 3. DD-MMM-YYYY or DD MMM YYYY or DD-MMM-YY
  const dmyTextMatch = /^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s,](\d{2}|\d{4})$/.exec(trimmed);
  if (dmyTextMatch) {
    const day = Number(dmyTextMatch[1]);
    const month = MONTH_MAP[dmyTextMatch[2].toLowerCase()];
    const rawYear = Number(dmyTextMatch[3]);
    const year = dmyTextMatch[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    if (month) {
      return formatYmd(year, month, day);
    }
  }

  // 4. MMM DD, YYYY or MMM D YYYY
  const mdyTextMatch = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2}|\d{4})$/.exec(trimmed);
  if (mdyTextMatch) {
    const month = MONTH_MAP[mdyTextMatch[1].toLowerCase()];
    const day = Number(mdyTextMatch[2]);
    const rawYear = Number(mdyTextMatch[3]);
    const year = mdyTextMatch[3].length === 2 ? expandTwoDigitYear(rawYear) : rawYear;
    if (month) {
      return formatYmd(year, month, day);
    }
  }

  return null;
}

/**
 * Parses OFX/QFX `DTPOSTED` values such as `20260524`, `20260524120000`,
 * `20260524120000.000[-5:EST]`, or `20260524000000[0:GMT]`.
 */
export function parseOfxDateToIso(raw: string): IsoDate | null {
  const trimmed = raw.trim();
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(trimmed);
  if (!match) return null;
  return formatYmd(Number(match[1]), Number(match[2]), Number(match[3]));
}

export function roundCents(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Parses currency strings with symbols (`$`, `€`, `£`, `¥`), commas, European decimals,
 * leading/trailing `-`, accounting parentheses `($45.00)`, or `DR`/`CR` suffixes.
 */
export function parseAmount(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;

  // Replace unicode minus with ASCII hyphen
  s = s.replace(/\u2212/g, '-');

  let negative = false;

  // Accounting parentheses e.g. ($45.00) or ( 1,234.56 )
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1).trim();
  }

  // Trailing DR / DB / CR indicators
  if (/\b(DR|DB)$/i.test(s)) {
    negative = true;
    s = s.replace(/\b(DR|DB)$/i, '').trim();
  } else if (/\bCR$/i.test(s)) {
    s = s.replace(/\bCR$/i, '').trim();
  }

  // Strip currency codes and symbols
  s = s.replace(/[$€£¥]/g, '').replace(/\b(USD|EUR|GBP|CAD|AUD|JPY)\b/gi, '').trim();

  // Leading or trailing signs
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }

  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1).trim();
  } else if (s.endsWith('+')) {
    s = s.slice(0, -1).trim();
  }

  // Remove internal whitespace (e.g., "1 234.56" or "- 45.00")
  s = s.replace(/\s+/g, '');
  if (!s) return null;

  // Handle decimal & thousands separators:
  // Case A: Both `.` and `,` present -> whichever appears last is the decimal separator
  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      // European: 1.234,56 -> 1234.56
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // US/UK: 1,234.56 -> 1234.56
      s = s.replace(/,/g, '');
    }
  } else if (s.includes(',')) {
    // Only comma(s) present: check if single comma with 1-2 trailing digits (European decimal like 45,99)
    // vs thousands separator (1,200 or 1,200,000)
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length >= 1 && parts[1].length <= 2) {
      s = `${parts[0]}.${parts[1]}`;
    } else if (parts.every((p, idx) => (idx === 0 ? p.length >= 1 && p.length <= 3 : p.length === 3))) {
      s = parts.join('');
    } else {
      return null;
    }
  }

  // Validate strict numeric shape
  if (!/^\d+(?:\.\d+)?$/.test(s)) {
    return null;
  }

  const parsed = Number(s);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  return roundCents(negative ? -parsed : parsed);
}
