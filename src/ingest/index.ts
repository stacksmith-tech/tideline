/**
 * Placeholder stub for `src/ingest/index.ts`.
 * Will be replaced by the `engine` worker with the full CSV/OFX parser,
 * merchant canonicalizer, and deduplication engine.
 */

import type {
  CsvColumnMapping,
  ImportedTransactionDraft,
  ParsedImportPreview,
} from '../types/domain';
import type {
  DeduplicationResult,
  FingerprintInput,
  IngestModuleContract,
  ParsedTransactionsOutput,
  RawCsvResult,
} from '../types/contracts';

export function canonicalizeMerchant(rawDescription: string): string {
  const cleaned = rawDescription
    .replace(/\b(POS|ACH|DEBIT|CREDIT|CARD|PURCHASE|AUTOPAY|DIRECT DEP|WEB PMTS?)\b/gi, ' ')
    .replace(/[#*0-9]{4,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || rawDescription.trim() || 'Unknown Merchant';
}

export function computeTransactionFingerprint(tx: FingerprintInput): string {
  const cents = Math.round(tx.amount * 100);
  const label = (tx.merchant || canonicalizeMerchant(tx.rawDescription ?? ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `${tx.date}|${cents}|${label}`;
}

export function deduplicateTransactions(
  incoming: readonly ImportedTransactionDraft[],
  existingFingerprints: ReadonlySet<string>,
): DeduplicationResult {
  const seen = new Set(existingFingerprints);
  const unique: ImportedTransactionDraft[] = [];
  const duplicates: ImportedTransactionDraft[] = [];

  for (const tx of incoming) {
    if (seen.has(tx.fingerprint)) {
      duplicates.push(tx);
    } else {
      seen.add(tx.fingerprint);
      unique.push(tx);
    }
  }
  return { unique, duplicates };
}

export function parseCsvRaw(content: string): RawCsvResult {
  const lines = content
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim().length > 0);
  const rows = lines.map((line) => line.split(',').map((cell) => cell.trim()));
  return { rows, delimiter: ',' };
}

export function inferCsvMapping(rows: string[][]): CsvColumnMapping {
  return {
    dateCol: 0,
    descriptionCol: rows[0] && rows[0].length > 1 ? 1 : 0,
    amountCol: rows[0] && rows[0].length > 2 ? 2 : null,
    debitCol: null,
    creditCol: null,
    hasHeader: true,
    invertSign: false,
  };
}

export function parseCsvWithMapping(
  _rows: string[][],
  _mapping: CsvColumnMapping,
): ParsedTransactionsOutput {
  return { transactions: [], warnings: ['Ingest stub active'] };
}

export function parseOfx(_content: string): ParsedTransactionsOutput {
  return { transactions: [], warnings: ['OFX stub active'] };
}

export function parseStatementFile(
  fileName: string,
  content: string,
  existingFingerprints: ReadonlySet<string> = new Set(),
  mappingOverride?: CsvColumnMapping,
): ParsedImportPreview {
  const isOfx = /\.(ofx|qfx)$/i.test(fileName) || /<OFX>/i.test(content);
  if (isOfx) {
    const parsed = parseOfx(content);
    const { unique, duplicates } = deduplicateTransactions(
      parsed.transactions,
      existingFingerprints,
    );
    return {
      format: 'ofx',
      headers: [],
      sampleRows: [],
      transactions: parsed.transactions,
      newCount: unique.length,
      duplicateCount: duplicates.length,
      warnings: parsed.warnings,
    };
  }
  const { rows } = parseCsvRaw(content);
  const suggestedMapping = mappingOverride ?? inferCsvMapping(rows);
  const parsed = parseCsvWithMapping(rows, suggestedMapping);
  const { unique, duplicates } = deduplicateTransactions(
    parsed.transactions,
    existingFingerprints,
  );
  return {
    format: 'csv',
    headers: suggestedMapping.hasHeader && rows.length > 0 ? rows[0] : [],
    sampleRows: rows.slice(suggestedMapping.hasHeader ? 1 : 0, 6),
    suggestedMapping,
    transactions: parsed.transactions,
    newCount: unique.length,
    duplicateCount: duplicates.length,
    warnings: parsed.warnings,
  };
}

// Type-level verification that exports satisfy IngestModuleContract
export const _ingestContractCheck: IngestModuleContract = {
  parseCsvRaw,
  inferCsvMapping,
  parseCsvWithMapping,
  parseOfx,
  parseStatementFile,
  canonicalizeMerchant,
  computeTransactionFingerprint,
  deduplicateTransactions,
};
