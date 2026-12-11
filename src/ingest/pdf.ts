/**
 * 100% Local In-Browser PDF Bank Statement Parser (`src/ingest/pdf.ts`).
 *
 * Uses lazy-loaded `pdfjs-dist` with a strictly same-origin local worker
 * (`/pdf.worker.min.mjs`, zero CDN / zero server uploads):
 * - Reconstructs 2D visual table lines by clustering `TextItem`s on `y` (±3.5 pt)
 *   and inserting `\t` across column gaps (>10 pt).
 * - Detects statement period / closing date so yearless PDF dates (`11/14`, `Nov 14`)
 *   resolve to the exact statement year.
 * - Detects Deposits/Credits vs. Withdrawals/Debits sections, skips Account Summary
 *   and Daily Ending Balance tables, and extracts `detectedEndingBalance`.
 * - Reuses `parsePastedBankText`, merchant canonicalization, category inference,
 *   and same-day `#2`/`#3` deduplication.
 */

import type { ImportedTransactionDraft, IsoDate } from '../types/domain';
import { parseIsoParts, todayIsoDate } from '../engine/dates';
import { parseAmount, parseDateToIso } from './datesAndAmounts';
import {
  parsePastedBankText,
  type PastedBankPreview,
} from './paste';

export class PdfPasswordRequiredError extends Error {
  readonly reason: 'need_password' | 'incorrect_password';

  constructor(
    reason: 'need_password' | 'incorrect_password',
    message?: string,
  ) {
    super(
      message ??
        (reason === 'incorrect_password'
          ? 'Incorrect PDF password. Please try again.'
          : 'This PDF is password-protected. Enter the password to unlock it locally.'),
    );
    this.name = 'PdfPasswordRequiredError';
    this.reason = reason;
  }
}

export interface PdfParseOptions {
  /** Flip all signs after initial sign inference (default false). */
  invertSign?: boolean;
  /** Treat unsigned non-deposit amounts as negative outflows (default true). */
  treatUnsignedAsExpense?: boolean;
  /** Password for encrypted/protected bank statement PDFs. */
  password?: string;
  /** Explicit YYYY-MM-DD reference date override for yearless dates. */
  referenceDate?: IsoDate;
  /** Optional progress callback invoked per page (1-indexed). */
  onProgress?: (page: number, totalPages: number) => void;
}

export interface ParsedPdfPreview {
  format: 'pdf';
  pageCount: number;
  statementYear?: number;
  detectedEndingBalance?: number;
  detectedLayout: PastedBankPreview['detectedLayout'];
  transactions: ImportedTransactionDraft[];
  newCount: number;
  duplicateCount: number;
  ignoredLineCount: number;
  warnings: string[];
  extractedText: string;
  isScannedImagePdf: boolean;
}

/* -------------------------------------------------------------------------- */
/*  2D PDF Text-Item Line Reconstruction                                      */
/* -------------------------------------------------------------------------- */

interface PositionedSpan {
  str: string;
  x: number;
  y: number;
  width: number;
}

interface VisualLine {
  anchorY: number;
  spans: PositionedSpan[];
}

const Y_CLUSTER_TOLERANCE = 3.5;
const COLUMN_GAP_THRESHOLD = 10;
const SCANNED_MIN_NON_WS_CHARS = 20;

interface RawPdfTextItem {
  str?: string;
  transform?: number[];
  width?: number;
}

function reconstructPageLines(items: readonly RawPdfTextItem[]): string[] {
  const spans: PositionedSpan[] = [];

  for (const item of items) {
    if (typeof item.str !== 'string' || item.str.trim().length === 0) continue;
    if (!Array.isArray(item.transform) || item.transform.length < 6) continue;

    const x = Number(item.transform[4]);
    const y = Number(item.transform[5]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

    const fontScale = Math.max(
      4,
      Math.hypot(Number(item.transform[0]) || 0, Number(item.transform[1]) || 0),
    );
    const width =
      typeof item.width === 'number' && Number.isFinite(item.width) && item.width > 0
        ? item.width
        : item.str.length * fontScale * 0.52;

    spans.push({ str: item.str, x, y, width });
  }

  if (spans.length === 0) return [];

  // Sort top-to-bottom (y descending in PDF user space), then left-to-right (x ascending)
  spans.sort((a, b) => {
    if (Math.abs(b.y - a.y) > Y_CLUSTER_TOLERANCE) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  const visualLines: VisualLine[] = [];

  for (const span of spans) {
    let matched: VisualLine | null = null;
    for (const line of visualLines) {
      if (Math.abs(span.y - line.anchorY) <= Y_CLUSTER_TOLERANCE) {
        matched = line;
        break;
      }
    }

    if (matched) {
      const count = matched.spans.length;
      matched.anchorY = (matched.anchorY * count + span.y) / (count + 1);
      matched.spans.push(span);
    } else {
      visualLines.push({ anchorY: span.y, spans: [span] });
    }
  }

  // Final sort top-to-bottom
  visualLines.sort((a, b) => b.anchorY - a.anchorY);

  const outputLines: string[] = [];

  for (const line of visualLines) {
    line.spans.sort((a, b) => a.x - b.x);

    let text = '';
    for (let i = 0; i < line.spans.length; i++) {
      const curr = line.spans[i];
      if (i === 0) {
        text = curr.str.trimStart();
        continue;
      }
      const prev = line.spans[i - 1];
      const gap = curr.x - (prev.x + prev.width);

      if (gap > COLUMN_GAP_THRESHOLD) {
        text = `${text.trimEnd()}\t${curr.str.trimStart()}`;
      } else if (gap > 1.5) {
        if (!text.endsWith(' ') && !curr.str.startsWith(' ')) {
          text += ` ${curr.str}`;
        } else {
          text += curr.str;
        }
      } else {
        text += curr.str;
      }
    }

    const trimmed = text.trim();
    if (trimmed.length > 0) {
      outputLines.push(trimmed);
    }
  }

  return outputLines;
}

/* -------------------------------------------------------------------------- */
/*  Statement Metadata Extraction (Period Date & Ending Balance)              */
/* -------------------------------------------------------------------------- */

const FULL_DATE_IN_LINE_RE =
  /(?:\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},?\s+\d{4}\b|\b\d{1,2}[/-]\d{1,2}[/-](?:\d{4}|\d{2})\b|\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b|\b\d{1,2}[-\s](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[-\s]\d{4}\b)/gi;

const STATEMENT_DATE_LABEL_RE =
  /\b(?:statement\s+(?:period|date|closing\s+date)|closing\s+date|period\s+(?:ending|covered|from)|billing\s+(?:period|cycle)|through|as\s+of)\b/i;

function extractAllFullDates(line: string): IsoDate[] {
  const matches = line.match(FULL_DATE_IN_LINE_RE);
  if (!matches) return [];
  const dates: IsoDate[] = [];
  for (const token of matches) {
    const cleaned = token.replace(/\b([A-Za-z]{3,4})\.\s+/g, '$1 ');
    const iso = parseDateToIso(cleaned);
    if (iso) dates.push(iso);
  }
  return dates;
}

function detectStatementDate(lines: readonly string[]): IsoDate | null {
  // Pass 1: Explicitly labeled statement period / closing date lines (prefer end date of range)
  for (const line of lines.slice(0, 80)) {
    if (!STATEMENT_DATE_LABEL_RE.test(line)) continue;
    const dates = extractAllFullDates(line);
    if (dates.length > 0) {
      return dates[dates.length - 1];
    }
  }

  // Pass 2: Any full date range "Date1 - Date2" or "Date1 through Date2" in header area
  for (const line of lines.slice(0, 40)) {
    if (/(?:\s[-–—]\s|\bthrough\b|\bto\b)/i.test(line)) {
      const dates = extractAllFullDates(line);
      if (dates.length >= 2) {
        return dates[dates.length - 1];
      }
    }
  }

  // Pass 3: Fallback to first explicit full date with 4-digit year near top of document
  for (const line of lines.slice(0, 30)) {
    const dates = extractAllFullDates(line);
    if (dates.length > 0) {
      return dates[dates.length - 1];
    }
  }

  return null;
}

const ENDING_BALANCE_LABEL_RE =
  /\b(?:ending\s+balance|closing\s+balance|new\s+balance|current\s+ending\s+balance)\b/i;
const EXCLUDED_BALANCE_LABEL_RE =
  /\b(?:beginning|opening|previous|prior|daily\s+ending|average\s+daily|minimum)\s+balance\b/i;

const CURRENCY_TOKEN_GLOBAL_RE =
  /(?:\(\s*[$€£¥]?\s*\d[\d,]*(?:\.\d{2})?\s*\)|[-+\u2212]?\s*[$€£¥]\s*[-+\u2212]?\s*\d[\d,]*(?:\.\d{2})?(?:\s*[-+])?|[-+\u2212]?\d[\d,]*\.\d{2}(?:\s*[-+])?)/g;

function detectEndingBalance(lines: readonly string[]): number | undefined {
  for (const line of lines) {
    if (!ENDING_BALANCE_LABEL_RE.test(line)) continue;
    if (EXCLUDED_BALANCE_LABEL_RE.test(line)) continue;

    // Look only after the matched label so "Beginning Balance $1,000 Ending Balance $2,080" grabs $2,080
    const match = ENDING_BALANCE_LABEL_RE.exec(line);
    const tail = match ? line.slice(match.index + match[0].length) : line;
    const tokens = tail.match(CURRENCY_TOKEN_GLOBAL_RE);
    if (!tokens || tokens.length === 0) continue;

    const val = parseAmount(tokens[0]);
    if (val !== null) {
      return val;
    }
  }
  return undefined;
}

/* -------------------------------------------------------------------------- */
/*  Multi-Section Bank Statement Pre-Processor                                */
/* -------------------------------------------------------------------------- */

type SectionMode = 'neutral' | 'credit' | 'debit' | 'skip';

const SKIP_SECTION_RE =
  /^(?:account\s+summary|checking\s+summary|savings\s+summary|statement\s+summary|balance\s+summary|summary\s+of\s+(?:account|activity|balances?)|daily\s+ending\s+balance|daily\s+balance(?:\s+summary)?|daily\s+balances?|interest\s+(?:rate\s+)?summary|fee\s+summary|overdraft\s+summary|year[- ]to[- ]date\s+(?:summary|totals?)|account\s+information|important\s+information)\b/i;

const CREDIT_SECTION_RE =
  /^(?:deposits?\s+(?:and|&)\s+(?:additions?|other\s+credits?|credits?)|deposits?|credits?|payments?\s+(?:and|&)\s+(?:other\s+)?credits?|additions?|electronic\s+deposits?|other\s+credits?|direct\s+deposits?)\b/i;

const DEBIT_SECTION_RE =
  /^(?:atm\s*(?:&|and)\s*debit\s+card(?:\s+(?:withdrawals?|purchases?))?|electronic\s+withdrawals?|withdrawals?\s+(?:and|&)\s+(?:debits?|subtractions?|other\s+debits?)|withdrawals?|checks?\s+paid|purchases?(?:\s+(?:and|&)\s+(?:adjustments?|charges?))?|charges?|fees?(?:\s+(?:and|&)\s+(?:charges?|service\s+charges?))?|debits?|other\s+(?:withdrawals?|subtractions?|debits?)|card\s+purchases?|bill\s+payments?)\b/i;

const NEUTRAL_SECTION_RE =
  /^(?:transaction\s+(?:detail|history|summary)|account\s+activity|all\s+transactions|checking\s+activity|activity\s+detail|transactions?)\b/i;

const SUMMARY_OR_FOOTER_LINE_RE =
  /^(?:total\s+(?:deposits?|additions?|withdrawals?|debits?|credits?|checks?|fees?|purchases?|electronic|atm|payments?|charges?|for\s+this)|beginning\s+balance|opening\s+balance|previous\s+balance|ending\s+balance|closing\s+balance|new\s+balance|statement\s+period|closing\s+date|statement\s+date|account\s+number|page\s+\d+\s+of\s+\d+|continued\s+(?:on|from)\s+(?:next|previous)\s+page)/i;

const LINE_STARTS_WITH_DATE_RE =
  /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z.]*\s+\d{1,2}|\d{1,2}[-\s](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))\b/i;

function isSectionHeaderCandidate(line: string): boolean {
  if (LINE_STARTS_WITH_DATE_RE.test(line)) return false;
  // Section headers don't carry dollar figures (unlike "Deposits and Additions  $4,700.00" in Account Summary!)
  const amountTokens = line.match(CURRENCY_TOKEN_GLOBAL_RE);
  if (amountTokens && amountTokens.length > 0) return false;
  return line.length <= 90;
}

const STRICT_AMOUNT_CELL_RE =
  /^(?:\(\s*[$€£¥]?\s*\d[\d,]*(?:\.\d{2})?\s*\)|[-+\u2212]?\s*[$€£¥]\s*[-+\u2212]?\s*\d[\d,]*(?:\.\d{2})?(?:\s*[-+]|\s*(?:DR|DB|CR))?|[-+\u2212]?\d[\d,]*\.\d{2}(?:\s*[-+]|\s*(?:DR|DB|CR))?)$/i;

function hasExplicitSign(token: string): boolean {
  return /[-+\u2212]/.test(token) || /^\(.*\)$/.test(token) || /\b(?:DR|DB|CR)$/i.test(token);
}

/**
 * Applies an explicit `+` (credit section) or `-` (debit section) prefix to the
 * primary transaction amount on a line when that amount is unsigned, while leaving
 * trailing running balance columns and already-signed amounts untouched.
 */
function applySectionSignToLine(line: string, mode: 'credit' | 'debit'): string {
  const prefix = mode === 'credit' ? '+' : '-';

  // Tab-delimited row (standard output of our 2D column-gap reconstructor)
  if (line.includes('\t')) {
    const cells = line.split('\t');
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i].trim();
      if (!cell || !STRICT_AMOUNT_CELL_RE.test(cell)) continue;
      // First amount cell on the row is the transaction amount (later amount cells are balances)
      if (!hasExplicitSign(cell)) {
        cells[i] = `${prefix}${cell}`;
      }
      return cells.join('\t');
    }
    return line;
  }

  // Fallback for non-tabbed single-line rows: find trailing amounts and sign the first one
  const matches = [...line.matchAll(CURRENCY_TOKEN_GLOBAL_RE)];
  if (matches.length === 0) return line;

  // If 2+ trailing amounts, pick the second-to-last (tx amount before running balance); else the last
  const target = matches.length >= 2 ? matches[matches.length - 2] : matches[matches.length - 1];
  const token = target[0].trim();
  if (hasExplicitSign(token) || target.index === undefined) {
    return line;
  }

  return `${line.slice(0, target.index)}${prefix}${token}${line.slice(target.index + target[0].length)}`;
}

function preprocessPdfLines(lines: readonly string[]): {
  filteredText: string;
  extraIgnoredLines: number;
} {
  let mode: SectionMode = 'neutral';
  const kept: string[] = [];
  let extraIgnoredLines = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      extraIgnoredLines++;
      continue;
    }

    // Check section transitions (only on non-dated, non-dollar header lines)
    if (isSectionHeaderCandidate(line)) {
      if (SKIP_SECTION_RE.test(line)) {
        mode = 'skip';
        extraIgnoredLines++;
        continue;
      }
      if (CREDIT_SECTION_RE.test(line)) {
        mode = 'credit';
        extraIgnoredLines++;
        continue;
      }
      if (DEBIT_SECTION_RE.test(line)) {
        mode = 'debit';
        extraIgnoredLines++;
        continue;
      }
      if (NEUTRAL_SECTION_RE.test(line)) {
        mode = 'neutral';
        extraIgnoredLines++;
        continue;
      }
    }

    // Skip explicit summary/total/footer lines everywhere; reset section on "Total ..."
    if (SUMMARY_OR_FOOTER_LINE_RE.test(line)) {
      if (/^total\b/i.test(line) && (mode === 'credit' || mode === 'debit')) {
        mode = 'neutral';
      }
      extraIgnoredLines++;
      continue;
    }

    if (mode === 'skip') {
      extraIgnoredLines++;
      continue;
    }

    if (mode === 'credit' || mode === 'debit') {
      kept.push(applySectionSignToLine(line, mode));
    } else {
      kept.push(line);
    }
  }

  return {
    filteredText: kept.join('\n'),
    extraIgnoredLines,
  };
}

/* -------------------------------------------------------------------------- */
/*  Public Async PDF Statement Parser                                         */
/* -------------------------------------------------------------------------- */

function isPasswordException(err: unknown): { code?: number } | null {
  if (!err || typeof err !== 'object') return null;
  const record = err as { name?: unknown; code?: unknown };
  if (record.name === 'PasswordException') {
    return { code: typeof record.code === 'number' ? record.code : undefined };
  }
  return null;
}

/**
 * Parses a digital PDF bank or credit-card statement 100% locally in-browser
 * (or Node/Vitest) via dynamically imported `pdfjs-dist` and local worker
 * `/pdf.worker.min.mjs`.
 */
export async function parsePdfBankStatement(
  input: ArrayBuffer | Uint8Array,
  existingFingerprints: ReadonlySet<string> = new Set(),
  options: PdfParseOptions = {},
): Promise<ParsedPdfPreview> {
  // Clone bytes so pdfjs transferring the ArrayBuffer to a Web Worker never detaches caller's buffer
  const data =
    input instanceof Uint8Array
      ? new Uint8Array(input)
      : new Uint8Array(input.slice(0));

  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');

  const isBrowser = typeof window !== 'undefined';
  if (isBrowser) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  }

  const loadingTask = pdfjsLib.getDocument({
    data,
    password: options.password,
    useWorkerFetch: false,
    disableFontFace: !isBrowser,
    verbosity: 0,
  });

  let doc: Awaited<typeof loadingTask.promise> | null = null;

  try {
    doc = await loadingTask.promise;
  } catch (err) {
    const pwErr = isPasswordException(err);
    if (pwErr) {
      const reason =
        pwErr.code === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD
          ? 'incorrect_password'
          : 'need_password';
      throw new PdfPasswordRequiredError(reason);
    }
    throw err;
  }

  try {
    const pageCount = doc.numPages;
    const allLines: string[] = [];
    const pageTexts: string[] = [];

    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      options.onProgress?.(pageNum, pageCount);
      const page = await doc.getPage(pageNum);
      try {
        const textContent = await page.getTextContent();
        const pageLines = reconstructPageLines(
          textContent.items as readonly RawPdfTextItem[],
        );
        if (pageLines.length > 0) {
          allLines.push(...pageLines);
          pageTexts.push(pageLines.join('\n'));
        }
      } finally {
        page.cleanup();
      }
    }

    const extractedText = pageTexts.join('\n\n');
    const nonWhitespaceCount = extractedText.replace(/\s+/g, '').length;

    if (nonWhitespaceCount < SCANNED_MIN_NON_WS_CHARS) {
      return {
        format: 'pdf',
        pageCount,
        detectedLayout: 'empty',
        transactions: [],
        newCount: 0,
        duplicateCount: 0,
        ignoredLineCount: allLines.length,
        warnings: [
          'This PDF looks like a scanned image without selectable text. Download the digital PDF from your bank website or copy-paste your transactions.',
        ],
        extractedText,
        isScannedImagePdf: true,
      };
    }

    const detectedStatementDate = detectStatementDate(allLines);
    const statementYear = detectedStatementDate
      ? parseIsoParts(detectedStatementDate).year
      : undefined;
    const effectiveReferenceDate =
      options.referenceDate ?? detectedStatementDate ?? todayIsoDate();
    const detectedEndingBalance = detectEndingBalance(allLines);

    const { filteredText, extraIgnoredLines } = preprocessPdfLines(allLines);
    const pastedPreview = parsePastedBankText(
      filteredText,
      existingFingerprints,
      {
        invertSign: options.invertSign,
        treatUnsignedAsExpense: options.treatUnsignedAsExpense,
        referenceDate: effectiveReferenceDate,
      },
    );

    return {
      format: 'pdf',
      pageCount,
      statementYear,
      detectedEndingBalance,
      detectedLayout: pastedPreview.detectedLayout,
      transactions: pastedPreview.transactions,
      newCount: pastedPreview.newCount,
      duplicateCount: pastedPreview.duplicateCount,
      ignoredLineCount: pastedPreview.ignoredLineCount + extraIgnoredLines,
      warnings: pastedPreview.warnings,
      extractedText,
      isScannedImagePdf: false,
    };
  } finally {
    await loadingTask.destroy();
  }
}
