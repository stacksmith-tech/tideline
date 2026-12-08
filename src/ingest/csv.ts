/**
 * RFC-4180 CSV/TSV/semicolon parser, column mapper inference, and transaction extractor.
 */

import type {
  CsvColumnMapping,
  ImportedTransactionDraft,
} from '../types/domain';
import type {
  ParsedTransactionsOutput,
  RawCsvResult,
} from '../types/contracts';
import { parseAmount, parseDateToIso, roundCents } from './datesAndAmounts';
import { canonicalizeMerchant, inferCategory } from './merchant';
import {
  assignStatementOccurrenceFingerprints,
  computeTransactionFingerprint,
} from './fingerprint';

const CANDIDATE_DELIMITERS = [',', '\t', ';'] as const;

/**
 * Counts delimiter occurrences per line (ignoring delimiters inside double quotes)
 * for the first ~20 non-empty lines to auto-detect `,`, `;`, or `\t`.
 */
function detectDelimiter(content: string): string {
  const sampleLines: string[] = [];
  let inQuotes = false;
  let currentLine = '';

  for (let i = 0; i < content.length && sampleLines.length < 20; i++) {
    const ch = content[i];
    if (ch === '"') {
      if (inQuotes && content[i + 1] === '"') {
        currentLine += '""';
        i++;
      } else {
        inQuotes = !inQuotes;
        currentLine += ch;
      }
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && content[i + 1] === '\n') i++;
      if (currentLine.trim().length > 0) {
        sampleLines.push(currentLine);
      }
      currentLine = '';
    } else {
      currentLine += ch;
    }
  }
  if (currentLine.trim().length > 0 && sampleLines.length < 20) {
    sampleLines.push(currentLine);
  }

  if (sampleLines.length === 0) return ',';

  let bestDelimiter = ',';
  let bestScore = -1;

  for (const delim of CANDIDATE_DELIMITERS) {
    const counts = sampleLines.map((line) => {
      let count = 0;
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (quoted && line[i + 1] === '"') {
            i++;
          } else {
            quoted = !quoted;
          }
        } else if (ch === delim && !quoted) {
          count++;
        }
      }
      return count;
    });

    const nonZero = counts.filter((c) => c > 0);
    if (nonZero.length === 0) continue;

    const mean = counts.reduce((acc, c) => acc + c, 0) / counts.length;
    const variance =
      counts.reduce((acc, c) => acc + (c - mean) ** 2, 0) / counts.length;
    const consistency = 1 / (1 + variance);
    const coverage = nonZero.length / counts.length;

    // Prefer consistent multi-column delimiters; slight tie-break preference for comma
    const tieBonus = delim === ',' ? 0.05 : delim === '\t' ? 0.02 : 0;
    const score = coverage * 50 + consistency * 40 + Math.min(mean, 12) + tieBonus;

    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = delim;
    }
  }

  return bestDelimiter;
}

/**
 * Full RFC-4180 CSV/TSV/semicolon parser:
 * - Strips UTF-8 BOM (`\uFEFF`)
 * - Auto-detects delimiter (`,`, `;`, `\t`)
 * - Handles quoted fields, escaped quotes `""`, embedded delimiters and newlines
 * - Handles CRLF (`\r\n`), LF (`\n`), and CR (`\r`)
 */
export function parseCsvRaw(content: string): RawCsvResult {
  const cleaned = content.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(cleaned);

  if (!cleaned.trim()) {
    return { rows: [], delimiter };
  }

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let fieldWasQuoted = false;

  const pushField = () => {
    currentRow.push(fieldWasQuoted ? currentField : currentField.trim());
    currentField = '';
    fieldWasQuoted = false;
  };

  const pushRow = () => {
    pushField();
    if (currentRow.some((cell) => cell.trim().length > 0)) {
      rows.push(currentRow);
    }
    currentRow = [];
  };

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"' && currentField.trim().length === 0) {
      inQuotes = true;
      fieldWasQuoted = true;
      currentField = '';
    } else if (ch === delimiter) {
      pushField();
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i++;
      pushRow();
    } else if (ch === '\n') {
      pushRow();
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    pushRow();
  }

  return { rows, delimiter };
}

/* -------------------------------------------------------------------------- */
/*  Header & Data-Shape Column Mapping Inference                              */
/* -------------------------------------------------------------------------- */

const HEADER_KEYWORDS =
  /\b(date|posted|posting|trans(action)?|description|merchant|payee|memo|name|narrative|details|amount|amt|debit|credit|withdrawal|deposit|outflow|inflow|balance|category|type|status|reference|check)\b/i;

const DATE_HEADER_RE =
  /^(?:trans(?:action)?\s*date|post(?:ed|ing)?\s*date|date|value\s*date|settlement\s*date)$/i;
const DESC_HEADER_RE =
  /^(?:description|merchant(?:\s*name)?|payee|name|memo|narrative|details|transaction\s*description|counterparty|vendor|particulars)$/i;
const AMOUNT_HEADER_RE =
  /^(?:amount|amt|transaction\s*amount|net\s*amount|value|sum|total)$/i;
const DEBIT_HEADER_RE =
  /^(?:debit|debits|withdrawal|withdrawals|outflow|outflows|charge|charges|money\s*out|paid\s*out|expense|expenses|dr)$/i;
const CREDIT_HEADER_RE =
  /^(?:credit|credits|deposit|deposits|inflow|inflows|money\s*in|paid\s*in|income|cr)$/i;
const BALANCE_HEADER_RE = /\b(balance|running|ending|available)\b/i;
const CATEGORY_HEADER_RE = /^(?:category|categories|group|tag)$/i;

function detectHasHeader(rows: string[][]): boolean {
  if (rows.length === 0) return false;
  const first = rows[0];
  if (rows.length === 1) {
    return first.some((cell) => HEADER_KEYWORDS.test(cell.trim()));
  }

  let headerMatches = 0;
  let validDates = 0;
  let validAmounts = 0;

  for (const cell of first) {
    const trimmed = cell.trim();
    if (!trimmed) continue;
    if (HEADER_KEYWORDS.test(trimmed)) headerMatches++;
    if (parseDateToIso(trimmed) !== null) validDates++;
    if (parseAmount(trimmed) !== null) validAmounts++;
  }

  // If row 0 looks like actual transaction data (has a date and an amount) with no header words
  if (validDates >= 1 && validAmounts >= 1 && headerMatches === 0) {
    return false;
  }
  if (headerMatches >= 2) {
    return true;
  }
  // If row 0 has 0 dates & 0 amounts, while row 1 has a date or amount, row 0 is a header
  const second = rows[1];
  const row1HasDateOrAmount = second.some(
    (c) => parseDateToIso(c) !== null || parseAmount(c) !== null,
  );
  if (validDates === 0 && validAmounts === 0 && row1HasDateOrAmount) {
    return true;
  }

  return headerMatches >= 1;
}

interface ColumnStats {
  index: number;
  header: string;
  nonEmptyCount: number;
  dateMatches: number;
  amountMatches: number;
  positiveCount: number;
  negativeCount: number;
  avgTextLen: number;
  distinctValues: number;
}

function analyzeColumns(rows: string[][], hasHeader: boolean): ColumnStats[] {
  const headerRow = hasHeader && rows.length > 0 ? rows[0] : [];
  const dataRows = rows.slice(hasHeader ? 1 : 0, hasHeader ? 31 : 30);
  const colCount = Math.max(
    headerRow.length,
    ...dataRows.map((r) => r.length),
    0,
  );

  const stats: ColumnStats[] = [];

  for (let col = 0; col < colCount; col++) {
    let nonEmptyCount = 0;
    let dateMatches = 0;
    let amountMatches = 0;
    let positiveCount = 0;
    let negativeCount = 0;
    let totalTextLen = 0;
    const distinct = new Set<string>();

    for (const row of dataRows) {
      const val = (row[col] ?? '').trim();
      if (!val) continue;
      nonEmptyCount++;
      distinct.add(val);

      const asDate = parseDateToIso(val);
      if (asDate !== null) {
        dateMatches++;
      } else {
        const asAmt = parseAmount(val);
        if (asAmt !== null) {
          amountMatches++;
          if (asAmt > 0) positiveCount++;
          else if (asAmt < 0) negativeCount++;
        } else {
          totalTextLen += val.length;
        }
      }
    }

    const textCount = Math.max(1, nonEmptyCount - dateMatches - amountMatches);
    stats.push({
      index: col,
      header: (headerRow[col] ?? '').trim(),
      nonEmptyCount,
      dateMatches,
      amountMatches,
      positiveCount,
      negativeCount,
      avgTextLen: totalTextLen / textCount,
      distinctValues: distinct.size,
    });
  }

  return stats;
}

/**
 * Infers CSV column mapping (date, description, single signed amount OR split debit/credit,
 * header presence, and sign inversion convention) from header names and data shape.
 */
export function inferCsvMapping(rows: string[][]): CsvColumnMapping {
  if (rows.length === 0) {
    return {
      dateCol: 0,
      descriptionCol: 1,
      amountCol: 2,
      debitCol: null,
      creditCol: null,
      hasHeader: true,
      invertSign: false,
    };
  }

  const hasHeader = detectHasHeader(rows);
  const stats = analyzeColumns(rows, hasHeader);
  const dataRows = rows.slice(hasHeader ? 1 : 0, hasHeader ? 31 : 30);

  // 1. Date column
  let dateCol = 0;
  let bestDateScore = -1;
  for (const s of stats) {
    const rate = s.nonEmptyCount > 0 ? s.dateMatches / s.nonEmptyCount : 0;
    let score = rate * 100;
    if (hasHeader && DATE_HEADER_RE.test(s.header)) {
      score += 50;
      if (/^date$|^trans/i.test(s.header)) score += 10;
    } else if (hasHeader && /date/i.test(s.header)) {
      score += 25;
    }
    if (score > bestDateScore) {
      bestDateScore = score;
      dateCol = s.index;
    }
  }

  // 2. Check for split Debit / Credit columns
  let debitCol: number | null = null;
  let creditCol: number | null = null;
  let amountCol: number | null = null;

  if (hasHeader) {
    for (const s of stats) {
      if (s.index === dateCol) continue;
      if (debitCol === null && DEBIT_HEADER_RE.test(s.header)) {
        debitCol = s.index;
      } else if (creditCol === null && CREDIT_HEADER_RE.test(s.header)) {
        creditCol = s.index;
      }
    }
  }

  // 3. Single amount column if split debit/credit not both found
  if (debitCol === null || creditCol === null) {
    debitCol = null;
    creditCol = null;

    let bestAmtScore = -1;
    const numericCandidates = stats.filter(
      (s) =>
        s.index !== dateCol &&
        !BALANCE_HEADER_RE.test(s.header) &&
        ((s.nonEmptyCount > 0 && s.amountMatches / s.nonEmptyCount >= 0.5) ||
          (hasHeader && AMOUNT_HEADER_RE.test(s.header))),
    );

    for (const s of numericCandidates) {
      const rate = s.nonEmptyCount > 0 ? s.amountMatches / s.nonEmptyCount : 0;
      let score = rate * 80;
      if (hasHeader && AMOUNT_HEADER_RE.test(s.header)) {
        score += 60;
      } else if (hasHeader && /amount|amt/i.test(s.header)) {
        score += 35;
      }
      // Prefer columns with mixed signs (true signed amounts vs always-positive running balances)
      if (s.positiveCount > 0 && s.negativeCount > 0) {
        score += 25;
      }
      // Slight preference for earlier numeric column if there are 2 numeric cols (amount usually precedes balance)
      score -= s.index * 0.5;

      if (score > bestAmtScore) {
        bestAmtScore = score;
        amountCol = s.index;
      }
    }

    // Fallback if no strong numeric column found
    if (amountCol === null && stats.length >= 3) {
      amountCol = stats.find((s) => s.index !== dateCol)?.index ?? 2;
    }
  }

  // 4. Description column
  const usedCols = new Set<number>([dateCol]);
  if (amountCol !== null) usedCols.add(amountCol);
  if (debitCol !== null) usedCols.add(debitCol);
  if (creditCol !== null) usedCols.add(creditCol);

  let descriptionCol = stats.length > 1 ? 1 : 0;
  let bestDescScore = -1;

  for (const s of stats) {
    if (usedCols.has(s.index)) continue;
    const textRatio =
      s.nonEmptyCount > 0
        ? (s.nonEmptyCount - s.dateMatches - s.amountMatches) / s.nonEmptyCount
        : 0;
    let score = textRatio * 60 + Math.min(s.avgTextLen, 40);
    if (hasHeader && DESC_HEADER_RE.test(s.header)) {
      score += 80;
    } else if (hasHeader && /desc|merch|payee|memo|name/i.test(s.header)) {
      score += 45;
    }
    if (hasHeader && CATEGORY_HEADER_RE.test(s.header)) {
      score -= 40;
    }
    if (score > bestDescScore) {
      bestDescScore = score;
      descriptionCol = s.index;
    }
  }

  // 5. Sign convention detection for single amount column (e.g. credit card CSVs where charges are positive)
  let invertSign = false;
  if (amountCol !== null) {
    const amtStats = stats[amountCol];
    if (amtStats) {
      if (hasHeader && /^(?:charge|charges|debit|expense|outflow)s?$/i.test(amtStats.header)) {
        invertSign = true;
      } else if (amtStats.amountMatches >= 3) {
        const posRatio = amtStats.positiveCount / amtStats.amountMatches;
        // Detect credit-card-style statements: most purchases positive, payments/credits negative
        let positiveExpenseHints = 0;
        let negativePaymentHints = 0;
        const expenseHintRe = /\b(coffee|market|grocery|restaurant|uber|lyft|amazon|target|netflix|spotify|rent|utility|store|bakery|pharmacy|cafe|bar|grill)\b/i;
        const paymentHintRe = /\b(payment\s+thank\s+you|autopay\s+payment|online\s+payment|credit\s+adjustment|refund|cashback)\b/i;

        for (const row of dataRows) {
          const desc = (row[descriptionCol] ?? '').trim();
          const amt = parseAmount(row[amountCol] ?? '');
          if (amt === null) continue;
          if (amt > 0 && expenseHintRe.test(desc)) positiveExpenseHints++;
          if (amt < 0 && paymentHintRe.test(desc)) negativePaymentHints++;
        }

        if (
          (posRatio >= 0.75 && positiveExpenseHints >= 2 && negativePaymentHints >= 1) ||
          (posRatio === 1 && positiveExpenseHints >= 3)
        ) {
          invertSign = true;
        }
      }
    }
  }

  return {
    dateCol,
    descriptionCol,
    amountCol,
    debitCol,
    creditCol,
    hasHeader,
    invertSign,
  };
}

/* -------------------------------------------------------------------------- */
/*  Row Extraction Using Mapping                                              */
/* -------------------------------------------------------------------------- */

function findCategoryColumn(rows: string[][], mapping: CsvColumnMapping): number | null {
  if (!mapping.hasHeader || rows.length === 0) return null;
  const header = rows[0];
  for (let i = 0; i < header.length; i++) {
    if (
      i !== mapping.dateCol &&
      i !== mapping.descriptionCol &&
      i !== mapping.amountCol &&
      i !== mapping.debitCol &&
      i !== mapping.creditCol &&
      CATEGORY_HEADER_RE.test(header[i].trim())
    ) {
      return i;
    }
  }
  return null;
}

/**
 * Parses raw CSV rows into `ImportedTransactionDraft[]` using `mapping`.
 * Emits descriptive warnings for skipped malformed rows and handles
 * same-day duplicate occurrence indexing (`#2`, `#3`).
 */
export function parseCsvWithMapping(
  rows: string[][],
  mapping: CsvColumnMapping,
): ParsedTransactionsOutput {
  const warnings: string[] = [];
  const drafts: ImportedTransactionDraft[] = [];

  if (rows.length === 0) {
    warnings.push('CSV file contains no rows.');
    return { transactions: [], warnings };
  }

  const hasAmountMode = mapping.amountCol !== null;
  const hasSplitMode = mapping.debitCol !== null || mapping.creditCol !== null;
  if (!hasAmountMode && !hasSplitMode) {
    warnings.push('Column mapping must specify either an amount column or debit/credit columns.');
    return { transactions: [], warnings };
  }

  const categoryCol = findCategoryColumn(rows, mapping);
  const startRow = mapping.hasHeader ? 1 : 0;

  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r];
    const rowNum = r + 1;

    if (!row || row.every((cell) => cell.trim().length === 0)) {
      continue;
    }

    const rawDate = (row[mapping.dateCol] ?? '').trim();
    const isoDate = parseDateToIso(rawDate);
    if (!isoDate) {
      warnings.push(`Row ${rowNum}: skipped due to invalid date "${rawDate}".`);
      continue;
    }

    let amount: number | null = null;

    if (mapping.amountCol !== null) {
      const rawAmt = (row[mapping.amountCol] ?? '').trim();
      amount = parseAmount(rawAmt);
      if (amount === null) {
        warnings.push(`Row ${rowNum}: skipped due to invalid amount "${rawAmt}".`);
        continue;
      }
      if (mapping.invertSign) {
        amount = roundCents(-amount);
      }
    } else {
      const rawDebit = mapping.debitCol !== null ? (row[mapping.debitCol] ?? '').trim() : '';
      const rawCredit = mapping.creditCol !== null ? (row[mapping.creditCol] ?? '').trim() : '';
      const parsedDebit = rawDebit ? parseAmount(rawDebit) : null;
      const parsedCredit = rawCredit ? parseAmount(rawCredit) : null;

      if (rawDebit && parsedDebit === null) {
        warnings.push(`Row ${rowNum}: skipped due to invalid debit "${rawDebit}".`);
        continue;
      }
      if (rawCredit && parsedCredit === null) {
        warnings.push(`Row ${rowNum}: skipped due to invalid credit "${rawCredit}".`);
        continue;
      }
      if (parsedDebit === null && parsedCredit === null) {
        warnings.push(`Row ${rowNum}: skipped due to empty debit and credit columns.`);
        continue;
      }

      const debitMag = parsedDebit !== null ? Math.abs(parsedDebit) : 0;
      const creditMag = parsedCredit !== null ? Math.abs(parsedCredit) : 0;
      amount = roundCents(creditMag - debitMag);

      if (mapping.invertSign) {
        amount = roundCents(-amount);
      }
    }

    const rawDescription =
      (row[mapping.descriptionCol] ?? '').replace(/\s+/g, ' ').trim() || 'Unknown Transaction';
    const merchant = canonicalizeMerchant(rawDescription);
    const csvCategory = categoryCol !== null ? (row[categoryCol] ?? '').trim() : '';
    const category = csvCategory || inferCategory(merchant, rawDescription, amount);

    const fingerprint = computeTransactionFingerprint({
      date: isoDate,
      amount,
      merchant,
      rawDescription,
    });

    drafts.push({
      date: isoDate,
      amount,
      rawDescription,
      merchant,
      category,
      fingerprint,
      source: 'import',
    });
  }

  return {
    transactions: assignStatementOccurrenceFingerprints(drafts),
    warnings,
  };
}
