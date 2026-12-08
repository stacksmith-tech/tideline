/**
 * Resilient Copy-Paste Bank Page Parser (`src/ingest/paste.ts`).
 *
 * Parses raw text highlighted and copied directly from bank/card websites
 * (Chase, BofA, Wells Fargo, Capital One, Ally, Amex, Apple Card, Mercury)
 * without requiring CSV/OFX downloads:
 * - Tab / multi-space / inline single-space table rows (ignoring trailing running balances)
 * - Multi-line bank card/list entries (Date -> Description -> [Noise] -> Amount -> [Balance])
 * - Date-section grouped lists (Today / Yesterday / Dec 4 -> 1+ Merchant+Amount entries)
 * - Mixed pastes combining multiple layouts
 */

import type { ImportedTransactionDraft, IsoDate } from '../types/domain';
import { addDays, diffDays, parseIsoParts, todayIsoDate } from '../engine/dates';
import { parseAmount, parseDateToIso, roundCents } from './datesAndAmounts';
import { canonicalizeMerchant, inferCategory } from './merchant';
import {
  assignStatementOccurrenceFingerprints,
  computeTransactionFingerprint,
  deduplicateTransactions,
} from './fingerprint';

export interface PasteParseOptions {
  /** Flip all signs after initial sign inference (default false). */
  invertSign?: boolean;
  /** Treat unsigned non-deposit amounts as negative outflows (default true). */
  treatUnsignedAsExpense?: boolean;
  /** YYYY-MM-DD anchor for resolving yearless dates ("Dec 4", "12/04", "Yesterday"). Defaults to today. */
  referenceDate?: IsoDate;
}

export interface PastedBankPreview {
  detectedLayout: 'table' | 'multiline' | 'grouped' | 'mixed' | 'empty';
  transactions: ImportedTransactionDraft[];
  newCount: number;
  duplicateCount: number;
  ignoredLineCount: number;
  warnings: string[];
}

/* -------------------------------------------------------------------------- */
/*  Date Parsing (Full, Yearless, and Relative)                               */
/* -------------------------------------------------------------------------- */

const MONTH_INDEX: Readonly<Record<string, number>> = {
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

const MONTH_NAMES_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const WEEKDAY_PREFIX_RE =
  /^(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)[.,]?\s+/i;

function isValidYmd(year: number, month: number, day: number): boolean {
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
  if (!isValidYmd(year, month, day)) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Resolves a yearless `(month, day)` against `referenceDate`.
 * If the date in `referenceDate`'s year would be >14 days in the future,
 * steps back one calendar year (e.g. pasting December items in January).
 */
function resolveYearlessDate(
  month: number,
  day: number,
  referenceDate: IsoDate,
): IsoDate | null {
  const { year: refYear } = parseIsoParts(referenceDate);

  // Handle Feb 29 in non-leap reference years
  if (month === 2 && day === 29 && !isValidYmd(refYear, 2, 29)) {
    for (let y = refYear - 1; y >= refYear - 4; y--) {
      const leap = formatYmd(y, 2, 29);
      if (leap) return leap;
    }
    return null;
  }

  const candidate = formatYmd(refYear, month, day);
  if (!candidate) return null;

  if (diffDays(referenceDate, candidate) > 14) {
    return formatYmd(refYear - 1, month, day) ?? candidate;
  }
  return candidate;
}

/**
 * Parses full dates (`2026-12-01`, `12/01/2026`, `Dec 01, 2026`, `01-Dec-2026`),
 * yearless dates (`Dec 4`, `Dec. 04`, `4 Dec`, `12/04`), and relative dates
 * (`Today`, `Yesterday`), with optional weekday prefixes (`Mon, Dec 4`).
 */
function parseFlexibleDate(raw: string, referenceDate: IsoDate): IsoDate | null {
  let s = raw.trim();
  if (!s) return null;

  // Strip optional weekday prefix ("Mon, Dec 4" -> "Dec 4")
  s = s.replace(WEEKDAY_PREFIX_RE, '').trim();

  // Relative dates ("Today", "Today, Dec 7", "Yesterday")
  if (/^today(?:\b.*)?$/i.test(s) && s.length <= 32) {
    return referenceDate;
  }
  if (/^yesterday(?:\b.*)?$/i.test(s) && s.length <= 36) {
    return addDays(referenceDate, -1);
  }

  // Strip abbreviated month period ("Dec. 4, 2026" -> "Dec 4, 2026")
  const dotNormalized = s.replace(/\b([A-Za-z]{3,4})\.\s+/g, '$1 ');

  // 1. Standard full dates via parseDateToIso
  const full = parseDateToIso(dotNormalized);
  if (full) return full;

  // 2. Yearless "MMM D" / "MMMM DD" (e.g. "Dec 4", "December 04", "Dec 4th")
  const mmmDay = /^([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?$/i.exec(dotNormalized);
  if (mmmDay) {
    const month = MONTH_INDEX[mmmDay[1].toLowerCase()];
    const day = Number(mmmDay[2]);
    if (month) {
      return resolveYearlessDate(month, day, referenceDate);
    }
  }

  // 3. Yearless "D MMM" / "DD MMMM" (e.g. "4 Dec", "04 December")
  const dayMmm = /^(\d{1,2})(?:st|nd|rd|th)?[-\s]+([A-Za-z]{3,9})$/i.exec(dotNormalized);
  if (dayMmm) {
    const day = Number(dayMmm[1]);
    const month = MONTH_INDEX[dayMmm[2].toLowerCase()];
    if (month) {
      return resolveYearlessDate(month, day, referenceDate);
    }
  }

  // 4. Yearless "MM/DD" or "M/D" or "MM-DD"
  const mdNumeric = /^(\d{1,2})[/-](\d{1,2})$/.exec(dotNormalized);
  if (mdNumeric) {
    const m = Number(mdNumeric[1]);
    const d = Number(mdNumeric[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return resolveYearlessDate(m, d, referenceDate);
    }
  }

  return null;
}

/**
 * Matches a standalone date header line (e.g. `Dec 4, 2026`, `Dec 4`, `Today`,
 * `Yesterday`, `Mon, Dec 4 · 2 transactions`).
 */
function parseStandaloneDateLine(line: string, referenceDate: IsoDate): IsoDate | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Direct standalone date
  const direct = parseFlexibleDate(trimmed, referenceDate);
  if (direct) return direct;

  // Date header with trailing count/separator noise like "Dec 4, 2026 · 3 transactions"
  const headerWithMeta = /^([^·|•(]+?)\s*(?:[·|•]|\(\d+\s*transactions?\)).*$/i.exec(trimmed);
  if (headerWithMeta) {
    return parseFlexibleDate(headerWithMeta[1].trim(), referenceDate);
  }

  return null;
}

/**
 * Matches a leading date token at the start of an inline single-space transaction line.
 */
const LEADING_DATE_PATTERNS: readonly RegExp[] = [
  // Optional weekday + Month D, YYYY or Month D
  /^(?:(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)[.,]?\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{2,4})?(?=\s)/i,
  // DD-MMM-YYYY or DD MMM YYYY or D MMM
  /^\d{1,2}[-\s](?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?:[-\s]\d{2,4})?(?=\s)/i,
  // YYYY-MM-DD or YYYY/MM/DD
  /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?=\s)/,
  // MM/DD/YYYY or M/D/YY or MM-DD-YYYY
  /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}(?=\s)/,
  // Yearless MM/DD or M/D
  /^\d{1,2}\/\d{1,2}(?=\s)/,
  // Relative Today / Yesterday
  /^(?:today|yesterday)(?=\s)/i,
];

function extractLeadingDate(
  line: string,
  referenceDate: IsoDate,
): { date: IsoDate; rest: string } | null {
  const trimmed = line.trim();
  for (const re of LEADING_DATE_PATTERNS) {
    const m = re.exec(trimmed);
    if (!m) continue;
    const token = m[0].trim();
    const date = parseFlexibleDate(token, referenceDate);
    if (date) {
      const rest = trimmed.slice(m[0].length).trim();
      if (rest.length > 0) {
        return { date, rest };
      }
    }
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Strict Pasted Amount Parsing & Sign Inference                             */
/* -------------------------------------------------------------------------- */

interface ParsedPastedAmount {
  value: number;
  hasExplicitSign: boolean;
}

/**
 * Strict amount parser for free-form pasted text so bare store numbers (`#8841`, `2026`)
 * are not confused with currency amounts.
 * Requires either a currency symbol (`$`, `€`, `£`, `¥`), explicit decimal cents (`.dd` / `,dd`),
 * accounting parentheses, or explicit `DR`/`CR` suffix.
 */
function parseStrictAmountToken(raw: string): ParsedPastedAmount | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject things like "#1234", dates, percentages, or text with stray letters
  if (/[#%]/.test(trimmed)) return null;
  if (/\d{1,2}\/\d{1,2}/.test(trimmed)) return null;

  const hasCurrency = /[$€£¥]|\b(?:USD|EUR|GBP|CAD|AUD)\b/i.test(trimmed);
  const hasDecimalCents = /[.,]\d{2}(?:\s*[-+)]|\s*(?:DR|DB|CR))?$/i.test(trimmed);
  const hasParens = /^\(.*\)$/.test(trimmed);
  const hasDrCr = /\b(?:DR|DB|CR)$/i.test(trimmed);

  if (!hasCurrency && !hasDecimalCents && !hasParens && !hasDrCr) {
    return null;
  }

  const parsed = parseAmount(trimmed);
  if (parsed === null) return null;

  const hasExplicitSign =
    /[-+\u2212]/.test(trimmed) || hasParens || hasDrCr;

  return { value: parsed, hasExplicitSign };
}

/**
 * Matches an individual currency/amount token at the end of a line.
 */
const TRAILING_AMOUNT_RE =
  /(?:^|\s)((?:\(\s*[$€£¥]?\s*\d[\d,]*(?:\.\d{2})?\s*\)|[-+\u2212]?\s*[$€£¥]\s*[-+\u2212]?\s*\d[\d.,]*(?:\s*[-+]|\s*(?:DR|DB|CR))?|[-+\u2212]?\d[\d,]*(?:\.\d{2})(?:\s*[-+]|\s*(?:DR|DB|CR))?|[-+\u2212]?\d[\d.]*,\d{2}(?:\s*[-+]|\s*(?:DR|DB|CR))?))$/i;

/**
 * Peels 1 or 2 trailing amount tokens off the right side of a text string.
 * Returns the remaining left-hand description plus the peeled amounts in left-to-right order.
 */
function peelTrailingAmounts(text: string): {
  leftText: string;
  amounts: ParsedPastedAmount[];
} {
  let cursor = text.trim();
  const reversed: ParsedPastedAmount[] = [];

  for (let i = 0; i < 3; i++) {
    const m = TRAILING_AMOUNT_RE.exec(cursor);
    if (!m) break;
    const token = m[1].trim();
    const parsed = parseStrictAmountToken(token);
    if (!parsed) break;
    reversed.push(parsed);
    cursor = cursor.slice(0, m.index).trim();
  }

  return {
    leftText: cursor,
    amounts: reversed.reverse(),
  };
}

const INFLOW_KEYWORD_RE =
  /\b(payroll|direct\s*dep(?:osit)?|ach\s+credit|deposit|refund|rebate|cash\s*back|cashback|interest\s+paid|interest\s+credit|dividend|venmo\s+cashout|zelle\s+(?:from|payment\s+from)|payment\s+received|payment\s+thank\s+you|salary|stripe\s+payout|payout|reimbursement|wire\s+in|credit\s+adjustment)\b/i;

const EXPLICIT_CREDIT_HINT_RE =
  /\b(ach[_\s]?credit|credit|deposit|inflow|direct[_\s]?dep(?:osit)?|refund)\b/i;

const EXPLICIT_DEBIT_HINT_RE =
  /\b(ach[_\s]?debit|debit|withdrawal|outflow|purchase|sale|pos|fee|check)\b/i;

function resolveSignedAmount(
  parsed: ParsedPastedAmount,
  rawDescription: string,
  options: Required<Pick<PasteParseOptions, 'invertSign' | 'treatUnsignedAsExpense'>>,
  columnSignHint?: 'inflow' | 'outflow' | null,
): number {
  let amount: number;

  if (parsed.hasExplicitSign) {
    amount = parsed.value;
  } else if (columnSignHint === 'inflow') {
    amount = Math.abs(parsed.value);
  } else if (columnSignHint === 'outflow') {
    amount = -Math.abs(parsed.value);
  } else if (options.treatUnsignedAsExpense) {
    amount = INFLOW_KEYWORD_RE.test(rawDescription)
      ? Math.abs(parsed.value)
      : -Math.abs(parsed.value);
  } else {
    amount = Math.abs(parsed.value);
  }

  if (options.invertSign) {
    amount = -amount;
  }

  return roundCents(amount);
}

/* -------------------------------------------------------------------------- */
/*  Noise, Status, Category & Header Classification                           */
/* -------------------------------------------------------------------------- */

const STANDALONE_NOISE_RE =
  /^(?:date|posted\s*date|trans(?:action)?\s*date|description|merchant(?:\s*name)?|payee|amount|balance|running\s*balance|ending\s*balance|available\s*balance|current\s*balance|statement\s*balance|status|type|category|pending|posted|cleared|completed|processing|authorized|download|export|print|filter|search|transactions?|recent\s+transactions?|posted\s+transactions?|pending\s+transactions?|account\s+activity|activity|view\s+all|load\s+more|show\s+more|details|memo|debit|credit|withdrawals?|deposits?|outflows?|inflows?|money\s+in|money\s+out|ach[_\s]?(?:debit|credit)|debit\s+card|credit\s+card|card\s+purchase|pos\s+purchase|online\s+transfer|sale|purchase|payment|check|fee|—|--|-)$/i;

const NOISE_BANNER_RE =
  /^(?:showing\s+\d+\s*[-–to]+\s*\d+|page\s+\d+\s+of\s+\d+|download\s+(?:csv|ofx|transactions|activity)|export\s+(?:csv|transactions)|available\s+balance\b|current\s+balance\b|statement\s+balance\b|total\s+(?:debits?|credits?|spending|deposits?)\b|filtered\s+by\b|sort\s+by\b|(?:checking|savings|everyday\s+checking|total\s+checking|sapphire|freedom|venture|amex|apple\s+card).*?(?:\*{2,}|\.{3})\d{4})/i;

const KNOWN_CATEGORIES_MAP: Readonly<Record<string, string>> = {
  income: 'Income',
  housing: 'Housing',
  rent: 'Housing',
  utilities: 'Utilities',
  subscriptions: 'Subscriptions',
  subscription: 'Subscriptions',
  groceries: 'Groceries',
  grocery: 'Groceries',
  dining: 'Dining',
  'food & drink': 'Dining',
  'food and drink': 'Dining',
  restaurants: 'Dining',
  transit: 'Transit',
  travel: 'Transit',
  transportation: 'Transit',
  shopping: 'Shopping',
  merchandise: 'Shopping',
  healthcare: 'Healthcare',
  'health & wellness': 'Health & Fitness',
  'health & fitness': 'Health & Fitness',
  software: 'Software',
  taxes: 'Taxes',
  'debt & credit': 'Debt & Credit',
  bills: 'Utilities',
  'bills & utilities': 'Utilities',
  entertainment: 'Subscriptions',
  general: 'General',
};

const CITY_STATE_ONLY_RE = /^[A-Za-z][A-Za-z\s.'-]+,\s*[A-Z]{2}$/;

function isNoiseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^[-=_•|·*]+$/.test(trimmed)) return true;
  if (STANDALONE_NOISE_RE.test(trimmed)) return true;
  if (NOISE_BANNER_RE.test(trimmed)) return true;
  return false;
}

interface TableHeaderSpec {
  colCount: number;
  dateCol: number | null;
  descCol: number | null;
  amountCol: number | null;
  debitCol: number | null;
  creditCol: number | null;
  balanceCol: number | null;
  typeCol: number | null;
  categoryCol: number | null;
}

const HEADER_CELL_RE =
  /^(?:trans(?:action)?\s*date|post(?:ed|ing)?\s*date|date|description|merchant(?:\s*name)?|payee|memo|details|name|amount|amt|debit|debits|withdrawal|withdrawals|outflow|credit|credits|deposit|deposits|inflow|balance|running\s*balance|ending\s*balance|status|type|category|reference)$/i;

function detectTableHeader(cells: readonly string[]): TableHeaderSpec | null {
  if (cells.length < 2) return null;
  const nonEmpty = cells.filter((c) => c.length > 0);
  if (nonEmpty.length < 2) return null;

  let headerHits = 0;
  let dateCol: number | null = null;
  let descCol: number | null = null;
  let amountCol: number | null = null;
  let debitCol: number | null = null;
  let creditCol: number | null = null;
  let balanceCol: number | null = null;
  let typeCol: number | null = null;
  let categoryCol: number | null = null;

  cells.forEach((rawCell, idx) => {
    const c = rawCell.trim();
    if (!c) return;
    if (HEADER_CELL_RE.test(c)) {
      headerHits++;
    }
    if (dateCol === null && /^(?:trans(?:action)?\s*date|post(?:ed|ing)?\s*date|date)$/i.test(c)) {
      dateCol = idx;
    } else if (descCol === null && /^(?:description|merchant(?:\s*name)?|payee|memo|details|name)$/i.test(c)) {
      descCol = idx;
    } else if (debitCol === null && /^(?:debit|debits|withdrawal|withdrawals|outflow|outflows|money\s*out)$/i.test(c)) {
      debitCol = idx;
    } else if (creditCol === null && /^(?:credit|credits|deposit|deposits|inflow|inflows|money\s*in)$/i.test(c)) {
      creditCol = idx;
    } else if (balanceCol === null && /\bbalance\b/i.test(c)) {
      balanceCol = idx;
    } else if (amountCol === null && /^(?:amount|amt|transaction\s*amount)$/i.test(c)) {
      amountCol = idx;
    } else if (typeCol === null && /^(?:type|status)$/i.test(c)) {
      typeCol = idx;
    } else if (categoryCol === null && /^category$/i.test(c)) {
      categoryCol = idx;
    }
  });

  if (headerHits >= 2 && (dateCol !== null || descCol !== null || amountCol !== null || debitCol !== null)) {
    return {
      colCount: cells.length,
      dateCol,
      descCol,
      amountCol,
      debitCol,
      creditCol,
      balanceCol,
      typeCol,
      categoryCol,
    };
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Inline Table Row Parsing                                                  */
/* -------------------------------------------------------------------------- */

interface RawParsedEntry {
  date: IsoDate;
  rawDescription: string;
  amount: number;
  categoryHint?: string;
  layoutTag: 'table' | 'multiline' | 'grouped';
  groupId?: number;
}

function splitRowCells(line: string): { cells: string[]; mode: 'tab' | 'spaces' } | null {
  if (line.includes('\t')) {
    return {
      cells: line.split('\t').map((c) => c.trim()),
      mode: 'tab',
    };
  }
  if (/\s{2,}/.test(line.trim())) {
    return {
      cells: line.trim().split(/\s{2,}/).map((c) => c.trim()),
      mode: 'spaces',
    };
  }
  return null;
}

function isStatusOrTypeToken(text: string): boolean {
  return /^(?:pending|posted|cleared|completed|ach[_\s]?(?:debit|credit)|debit|credit|debit\s+card|credit\s+card|pos|sale|purchase|payment|withdrawal|deposit|check|fee|atm|wire|transfer)$/i.test(
    text.trim(),
  );
}

function extractSignHintFromText(text: string): 'inflow' | 'outflow' | null {
  if (EXPLICIT_CREDIT_HINT_RE.test(text) && !EXPLICIT_DEBIT_HINT_RE.test(text)) {
    return 'inflow';
  }
  if (EXPLICIT_DEBIT_HINT_RE.test(text) && !EXPLICIT_CREDIT_HINT_RE.test(text)) {
    return 'outflow';
  }
  return null;
}

function tryParseInlineTableRow(
  line: string,
  header: TableHeaderSpec | null,
  referenceDate: IsoDate,
  signOpts: Required<Pick<PasteParseOptions, 'invertSign' | 'treatUnsignedAsExpense'>>,
): RawParsedEntry | null {
  const split = splitRowCells(line);

  if (split && split.cells.length >= 3) {
    const { cells, mode } = split;

    // 1. Header-guided extraction when tab columns align with header
    if (
      header &&
      mode === 'tab' &&
      Math.abs(cells.length - header.colCount) <= 1 &&
      header.dateCol !== null &&
      header.descCol !== null
    ) {
      const date = parseFlexibleDate(cells[header.dateCol] ?? '', referenceDate);
      const rawDesc = (cells[header.descCol] ?? '').trim();

      if (date && rawDesc && !isNoiseLine(rawDesc)) {
        const typeCell = header.typeCol !== null ? (cells[header.typeCol] ?? '') : '';
        const catCell = header.categoryCol !== null ? (cells[header.categoryCol] ?? '').trim() : '';
        const typeSignHint = extractSignHintFromText(typeCell);

        // Split Debit / Credit columns
        if (header.debitCol !== null && header.creditCol !== null) {
          const debitRaw = (cells[header.debitCol] ?? '').trim();
          const creditRaw = (cells[header.creditCol] ?? '').trim();
          const parsedDebit = debitRaw ? parseStrictAmountToken(debitRaw) : null;
          const parsedCredit = creditRaw ? parseStrictAmountToken(creditRaw) : null;

          if (parsedDebit || parsedCredit) {
            const debitMag = parsedDebit ? Math.abs(parsedDebit.value) : 0;
            const creditMag = parsedCredit ? Math.abs(parsedCredit.value) : 0;
            let amt = roundCents(creditMag - debitMag);
            if (signOpts.invertSign) amt = roundCents(-amt);
            return {
              date,
              rawDescription: rawDesc,
              amount: amt,
              categoryHint: catCell || undefined,
              layoutTag: 'table',
            };
          }
        }

        // Single Amount column (explicitly ignoring header.balanceCol)
        if (header.amountCol !== null) {
          const amtRaw = (cells[header.amountCol] ?? '').trim();
          const parsedAmt = parseStrictAmountToken(amtRaw);
          if (parsedAmt) {
            const amt = resolveSignedAmount(parsedAmt, rawDesc, signOpts, typeSignHint);
            return {
              date,
              rawDescription: rawDesc,
              amount: amt,
              categoryHint: catCell || undefined,
              layoutTag: 'table',
            };
          }
        }
      }
    }

    // 2. Heuristic column extraction (works for tab & multi-space tables with or without headers)
    let dateIdx = -1;
    let parsedDate: IsoDate | null = null;
    for (let i = 0; i < cells.length; i++) {
      const d = parseFlexibleDate(cells[i], referenceDate);
      if (d) {
        dateIdx = i;
        parsedDate = d;
        break;
      }
    }

    if (parsedDate && dateIdx >= 0) {
      const amountCells: Array<{ idx: number; parsed: ParsedPastedAmount }> = [];
      let typeSignHint: 'inflow' | 'outflow' | null = null;
      let categoryHint: string | undefined;
      const descCandidates: string[] = [];

      for (let i = 0; i < cells.length; i++) {
        if (i === dateIdx) continue;
        const cell = cells[i];
        if (!cell || cell === '—' || cell === '--' || cell === '-') continue;

        const parsedAmt = parseStrictAmountToken(cell);
        if (parsedAmt) {
          amountCells.push({ idx: i, parsed: parsedAmt });
          continue;
        }

        // Skip extra date columns (e.g. Post Date next to Trans Date)
        if (parseFlexibleDate(cell, referenceDate)) {
          continue;
        }

        if (isStatusOrTypeToken(cell)) {
          typeSignHint = typeSignHint ?? extractSignHintFromText(cell);
          continue;
        }

        const catMatch = KNOWN_CATEGORIES_MAP[cell.toLowerCase()];
        if (catMatch && descCandidates.length > 0) {
          categoryHint = catMatch;
          continue;
        }

        descCandidates.push(cell);
      }

      if (amountCells.length >= 1 && descCandidates.length >= 1) {
        // When 2+ amounts appear on the same row (e.g. Amount + Running Balance),
        // the first amount is the transaction amount and the trailing amount is the balance.
        const chosen = amountCells[0];
        const rawDescription = descCandidates[0];
        const amount = resolveSignedAmount(
          chosen.parsed,
          rawDescription,
          signOpts,
          typeSignHint,
        );

        return {
          date: parsedDate,
          rawDescription,
          amount,
          categoryHint,
          layoutTag: 'table',
        };
      }
    }
  }

  // 3. Single-space inline row: `DATE DESCRIPTION AMOUNT [BALANCE]`
  const leading = extractLeadingDate(line, referenceDate);
  if (leading) {
    const peeled = peelTrailingAmounts(leading.rest);
    if (peeled.amounts.length >= 1 && peeled.leftText.length > 0) {
      // Strip trailing status words between description and amount
      const cleanedDesc = peeled.leftText
        .replace(/\s+(?:pending|posted|cleared|completed|ach[_\s]?(?:debit|credit))$/i, '')
        .trim();

      if (cleanedDesc && !isNoiseLine(cleanedDesc)) {
        const typeHint = extractSignHintFromText(
          peeled.leftText.slice(cleanedDesc.length),
        );
        // When 2 trailing amounts exist, first is tx amount and last is running balance
        const chosenAmt = peeled.amounts[0];
        const amount = resolveSignedAmount(
          chosenAmt,
          cleanedDesc,
          signOpts,
          typeHint,
        );
        return {
          date: leading.date,
          rawDescription: cleanedDesc,
          amount,
          layoutTag: 'table',
        };
      }
    }
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/*  Grouped / Multi-Line Helpers                                              */
/* -------------------------------------------------------------------------- */

function tryParseMerchantAndAmountLine(
  line: string,
  currentDate: IsoDate,
  signOpts: Required<Pick<PasteParseOptions, 'invertSign' | 'treatUnsignedAsExpense'>>,
  groupId: number,
): RawParsedEntry | null {
  // Tab or multi-space split: `Merchant  [Category/Status]  Amount  [Balance]`
  const split = splitRowCells(line);
  if (split && split.cells.length >= 2) {
    const amountCells: ParsedPastedAmount[] = [];
    const textCells: string[] = [];
    let signHint: 'inflow' | 'outflow' | null = null;
    let categoryHint: string | undefined;

    for (const cell of split.cells) {
      if (!cell || cell === '—' || cell === '--') continue;
      const amt = parseStrictAmountToken(cell);
      if (amt) {
        amountCells.push(amt);
      } else if (isStatusOrTypeToken(cell)) {
        signHint = signHint ?? extractSignHintFromText(cell);
      } else if (KNOWN_CATEGORIES_MAP[cell.toLowerCase()] && textCells.length > 0) {
        categoryHint = KNOWN_CATEGORIES_MAP[cell.toLowerCase()];
      } else {
        textCells.push(cell);
      }
    }

    if (amountCells.length >= 1 && textCells.length >= 1 && !isNoiseLine(textCells[0])) {
      const rawDescription = textCells[0];
      const amount = resolveSignedAmount(amountCells[0], rawDescription, signOpts, signHint);
      return {
        date: currentDate,
        rawDescription,
        amount,
        categoryHint,
        layoutTag: 'grouped',
        groupId,
      };
    }
  }

  // Single-space line: `Merchant Name -$19.99 [$2,080.00]`
  const peeled = peelTrailingAmounts(line);
  if (peeled.amounts.length >= 1 && peeled.leftText.length > 0 && !isNoiseLine(peeled.leftText)) {
    const rawDescription = peeled.leftText;
    const amount = resolveSignedAmount(peeled.amounts[0], rawDescription, signOpts, null);
    return {
      date: currentDate,
      rawDescription,
      amount,
      layoutTag: 'grouped',
      groupId,
    };
  }

  return null;
}

function tryParseStandaloneAmountLine(line: string): ParsedPastedAmount | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const direct = parseStrictAmountToken(trimmed);
  if (direct) return direct;

  // Two amounts on one line (e.g. `-$1,850.00\t$2,080.00` or `-$1,850.00  $2,080.00`)
  const split = splitRowCells(trimmed);
  if (split && split.cells.length >= 2) {
    const nonEmpty = split.cells.filter((c) => c.length > 0 && c !== '—' && c !== '--');
    const parsed = nonEmpty.map((c) => parseStrictAmountToken(c));
    if (parsed.length >= 1 && parsed.every((p) => p !== null)) {
      return parsed[0];
    }
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/*  Public API                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Parses arbitrary copy-pasted bank website text into clean, deduplicated
 * `ImportedTransactionDraft[]` ready for TideLine import and recurring detection.
 */
export function parsePastedBankText(
  rawText: string,
  existingFingerprints: ReadonlySet<string> = new Set(),
  options: PasteParseOptions = {},
): PastedBankPreview {
  const referenceDate = options.referenceDate ?? todayIsoDate();
  const signOpts = {
    invertSign: options.invertSign ?? false,
    treatUnsignedAsExpense: options.treatUnsignedAsExpense ?? true,
  };

  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) {
    return {
      detectedLayout: 'empty',
      transactions: [],
      newCount: 0,
      duplicateCount: 0,
      ignoredLineCount: 0,
      warnings: [],
    };
  }

  // Trim only leading/trailing completely empty lines so EOF newline isn't counted as noise
  const rawLines = normalized.split('\n');
  let startIdx = 0;
  let endIdx = rawLines.length - 1;
  while (startIdx <= endIdx && rawLines[startIdx].trim() === '') startIdx++;
  while (endIdx >= startIdx && rawLines[endIdx].trim() === '') endIdx--;
  const lines = rawLines.slice(startIdx, endIdx + 1);

  const entries: RawParsedEntry[] = [];
  const warnings: string[] = [];
  let ignoredLineCount = 0;

  let activeTableHeader: TableHeaderSpec | null = null;
  let currentDate: IsoDate | null = null;
  let currentGroupId = 0;
  let dateEmittedCount = 0;
  let pendingDesc: string[] = [];
  let pendingCategoryHint: string | undefined;
  let pendingSignHint: 'inflow' | 'outflow' | null = null;

  const groupEmissionCounts = new Map<number, number>();

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    // 1. Blank lines
    if (!trimmed) {
      ignoredLineCount++;
      continue;
    }

    // 2. Check for multi-column table header line
    const splitForHeader = splitRowCells(rawLine);
    if (splitForHeader) {
      const detectedHeader = detectTableHeader(splitForHeader.cells);
      if (detectedHeader) {
        activeTableHeader = detectedHeader;
        ignoredLineCount++;
        continue;
      }
    }

    // 3. Try inline table row (contains Date + Description + Amount [+ optional Balance])
    const inlineRow = tryParseInlineTableRow(rawLine, activeTableHeader, referenceDate, signOpts);
    if (inlineRow) {
      entries.push(inlineRow);
      // Reset multi-line/grouped state when an explicit-date table row is seen
      currentDate = null;
      pendingDesc = [];
      pendingCategoryHint = undefined;
      pendingSignHint = null;
      dateEmittedCount = 0;
      continue;
    }

    // 4. Standalone Date Line (starts a multi-line card or grouped date section)
    const standaloneDate = parseStandaloneDateLine(trimmed, referenceDate);
    if (standaloneDate) {
      currentDate = standaloneDate;
      currentGroupId++;
      dateEmittedCount = 0;
      pendingDesc = [];
      pendingCategoryHint = undefined;
      pendingSignHint = null;
      continue;
    }

    // 5. Standalone Amount Line (completes pending multi-line card, OR is a trailing running balance)
    const standaloneAmt = tryParseStandaloneAmountLine(rawLine);
    if (standaloneAmt) {
      if (currentDate !== null && pendingDesc.length > 0) {
        const rawDescription = pendingDesc[0];
        const amount = resolveSignedAmount(
          standaloneAmt,
          rawDescription,
          signOpts,
          pendingSignHint,
        );
        dateEmittedCount++;
        groupEmissionCounts.set(currentGroupId, dateEmittedCount);

        entries.push({
          date: currentDate,
          rawDescription,
          amount,
          categoryHint: pendingCategoryHint,
          layoutTag: dateEmittedCount >= 2 ? 'grouped' : 'multiline',
          groupId: currentGroupId,
        });

        pendingDesc = [];
        pendingCategoryHint = undefined;
        pendingSignHint = null;
      } else {
        // Lone running balance line (e.g. line 4 after an emitted multi-line amount) or orphan amount
        ignoredLineCount++;
      }
      continue;
    }

    // 6. Noise / Status / Banner lines
    if (isNoiseLine(trimmed)) {
      if (currentDate !== null) {
        const hint = extractSignHintFromText(trimmed);
        if (hint && pendingSignHint === null) {
          pendingSignHint = hint;
        }
      }
      ignoredLineCount++;
      continue;
    }

    // 7. If under an active date header, check for inline `Merchant  Amount [Balance]`
    if (currentDate !== null && pendingDesc.length === 0) {
      const groupedInline = tryParseMerchantAndAmountLine(
        rawLine,
        currentDate,
        signOpts,
        currentGroupId,
      );
      if (groupedInline) {
        dateEmittedCount++;
        groupEmissionCounts.set(currentGroupId, dateEmittedCount);
        entries.push(groupedInline);
        continue;
      }
    }

    // 8. Candidate description / sub-label line under an active date
    if (currentDate !== null) {
      if (pendingDesc.length > 0) {
        // Secondary line on a card: category label or city/state location
        const mappedCat = KNOWN_CATEGORIES_MAP[trimmed.toLowerCase()];
        if (mappedCat) {
          pendingCategoryHint = mappedCat;
          ignoredLineCount++;
          continue;
        }
        if (CITY_STATE_ONLY_RE.test(trimmed)) {
          ignoredLineCount++;
          continue;
        }
        const hint = extractSignHintFromText(trimmed);
        if (hint && isStatusOrTypeToken(trimmed)) {
          pendingSignHint = pendingSignHint ?? hint;
          ignoredLineCount++;
          continue;
        }
        // Keep secondary line ignored if we already have a description? No, only keep first line as merchant
        // and count extra metadata line as ignored so descriptions stay crisp.
        ignoredLineCount++;
        continue;
      }

      pendingDesc.push(trimmed);
      continue;
    }

    // Unrecognized preamble/footer line before any date
    ignoredLineCount++;
  }

  // Upgrade multiline entries belonging to a date section that emitted >= 2 items into 'grouped'
  for (const entry of entries) {
    if (
      entry.layoutTag === 'multiline' &&
      entry.groupId !== undefined &&
      (groupEmissionCounts.get(entry.groupId) ?? 0) >= 2
    ) {
      entry.layoutTag = 'grouped';
    }
  }

  if (entries.length === 0) {
    warnings.push(
      'No transactions could be parsed from the pasted text. Try copying rows that include a date, merchant, and dollar amount.',
    );
    return {
      detectedLayout: 'empty',
      transactions: [],
      newCount: 0,
      duplicateCount: 0,
      ignoredLineCount,
      warnings,
    };
  }

  const layouts = new Set(entries.map((e) => e.layoutTag));
  const detectedLayout: PastedBankPreview['detectedLayout'] =
    layouts.size === 1 ? [...layouts][0] : 'mixed';

  const drafts: ImportedTransactionDraft[] = entries.map((entry) => {
    const merchant = canonicalizeMerchant(entry.rawDescription);
    const category =
      entry.categoryHint || inferCategory(merchant, entry.rawDescription, entry.amount);
    const fingerprint = computeTransactionFingerprint({
      date: entry.date,
      amount: entry.amount,
      merchant,
      rawDescription: entry.rawDescription,
    });

    return {
      date: entry.date,
      amount: entry.amount,
      rawDescription: entry.rawDescription,
      merchant,
      category,
      fingerprint,
      source: 'import',
    };
  });

  const indexed = assignStatementOccurrenceFingerprints(drafts);
  const { unique, duplicates } = deduplicateTransactions(indexed, existingFingerprints);

  return {
    detectedLayout,
    transactions: indexed,
    newCount: unique.length,
    duplicateCount: duplicates.length,
    ignoredLineCount,
    warnings,
  };
}

function formatReadableDate(iso: IsoDate): string {
  const { year, month, day } = parseIsoParts(iso);
  return `${MONTH_NAMES_SHORT[month - 1]} ${String(day).padStart(2, '0')}, ${year}`;
}

function formatYearlessDate(iso: IsoDate): string {
  const { month, day } = parseIsoParts(iso);
  return `${MONTH_NAMES_SHORT[month - 1]} ${day}`;
}

/**
 * Generates a realistic, slightly messy bank-page copy-paste anchored to `referenceDate`,
 * featuring table headers, running balances, multi-line & tabbed rows, payroll, rent,
 * utilities, and recurring subscriptions so users can test Copy-Paste Import in 1 click.
 */
export function getSamplePastedBankText(
  referenceDate: IsoDate = todayIsoDate(),
): string {
  const d0 = referenceDate;
  const d3 = addDays(referenceDate, -3);
  const d5 = addDays(referenceDate, -5);
  const d10 = addDays(referenceDate, -10);
  const d14 = addDays(referenceDate, -14);
  const d17 = addDays(referenceDate, -17);
  const d28 = addDays(referenceDate, -28);
  const d33 = addDays(referenceDate, -33);
  const d35 = addDays(referenceDate, -35);
  const d42 = addDays(referenceDate, -42);
  const d47 = addDays(referenceDate, -47);
  const d63 = addDays(referenceDate, -63);
  const d65 = addDays(referenceDate, -65);
  const d77 = addDays(referenceDate, -77);

  return [
    'Everyday Checking ...4821',
    'Showing 1-15 of 15 recent transactions',
    'Date\tDescription\tStatus\tAmount\tBalance',
    `${formatReadableDate(d0)}\tDIRECT DEP ACME CORP PAYROLL\tPosted\t+$2,350.00\t$4,430.00`,
    `Yesterday\tBLUE BOTTLE COFFEE #108 SAN FRANCISCO CA\tPending\t-$7.85\t$2,080.00`,
    `${formatReadableDate(d3)}\tSTREAMING PLUS MONTHLY\tPosted\t-$19.99\t$2,087.85`,
    `${formatReadableDate(d5)}\tACH WEB RIVERSIDE APTS RENT\tPosted\t-$1,850.00\t$2,107.84`,
    `${formatReadableDate(d10)}\tCON EDISON ELECTRIC AUTOPAY\tPosted\t-$126.90\t$3,957.84`,
    `${formatReadableDate(d14)}\tDIRECT DEP ACME CORP PAYROLL\tPosted\t+$2,350.00\t$4,084.74`,
    `${formatReadableDate(d17)}\tSONIC FIBER INTERNET MONTHLY\tPosted\t-$69.99\t$1,734.74`,
    `${formatReadableDate(d28)}\tDIRECT DEP ACME CORP PAYROLL\tPosted\t+$2,350.00\t$1,804.73`,
    '',
    formatYearlessDate(d33),
    'STREAMING PLUS MONTHLY',
    'Subscriptions',
    '-$19.99',
    '$1,454.73',
    '',
    formatYearlessDate(d35),
    'ACH WEB RIVERSIDE APTS RENT',
    'Posted',
    '-$1,850.00',
    '$1,474.72',
    '',
    `${formatReadableDate(d42)}\tDIRECT DEP ACME CORP PAYROLL\tPosted\t+$2,350.00\t$3,324.72`,
    `${formatReadableDate(d47)}\tSONIC FIBER INTERNET MONTHLY\tPosted\t-$69.99\t$974.72`,
    `${formatReadableDate(d63)}\tSTREAMING PLUS MONTHLY\tPosted\t-$15.99\t$1,044.71`,
    `${formatReadableDate(d65)}\tACH WEB RIVERSIDE APTS RENT\tPosted\t-$1,850.00\t$1,060.70`,
    `${formatReadableDate(d77)}\tSONIC FIBER INTERNET MONTHLY\tPosted\t-$69.99\t$2,910.70`,
  ].join('\n');
}
