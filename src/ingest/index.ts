/**
 * TideLine Statement Ingestion Module (`src/ingest/index.ts`).
 *
 * Implements `IngestModuleContract`:
 * - RFC-4180 CSV/TSV/semicolon parsing & smart column mapping inference
 * - SGML & XML OFX/QFX parsing
 * - Merchant canonicalization & category heuristics
 * - Collision-resistant fingerprinting & same-day-aware overlap deduplication
 */

import type { CsvColumnMapping, ParsedImportPreview } from '../types/domain';
import type { IngestModuleContract } from '../types/contracts';
import { parseCsvRaw, inferCsvMapping, parseCsvWithMapping } from './csv';
import { parseOfx } from './ofx';
import { canonicalizeMerchant, inferCategory } from './merchant';
import {
  computeTransactionFingerprint,
  deduplicateTransactions,
} from './fingerprint';
import {
  parsePastedBankText,
  getSamplePastedBankText,
  type PasteParseOptions,
  type PastedBankPreview,
} from './paste';
import {
  parsePdfBankStatement,
  PdfPasswordRequiredError,
  type PdfParseOptions,
  type ParsedPdfPreview,
} from './pdf';

export {
  parseCsvRaw,
  inferCsvMapping,
  parseCsvWithMapping,
  parseOfx,
  canonicalizeMerchant,
  inferCategory,
  computeTransactionFingerprint,
  deduplicateTransactions,
  parsePastedBankText,
  getSamplePastedBankText,
  parsePdfBankStatement,
  PdfPasswordRequiredError,
};

export type {
  PasteParseOptions,
  PastedBankPreview,
  PdfParseOptions,
  ParsedPdfPreview,
};

function isOfxContent(fileName: string, content: string): boolean {
  if (/\.(ofx|qfx)$/i.test(fileName.trim())) {
    return true;
  }
  const head = content.slice(0, 2048);
  return /<OFX[\s>]/i.test(head) || /^\s*OFXHEADER\s*:/im.test(head);
}

/**
 * Auto-detects OFX/QFX vs CSV/TSV/semicolon statement files, parses transactions,
 * computes overlap deduplication stats against `existingFingerprints`, and returns
 * a complete `ParsedImportPreview`.
 */
export function parseStatementFile(
  fileName: string,
  content: string,
  existingFingerprints: ReadonlySet<string> = new Set(),
  mappingOverride?: CsvColumnMapping,
): ParsedImportPreview {
  if (isOfxContent(fileName, content)) {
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

  const headers = suggestedMapping.hasHeader && rows.length > 0 ? rows[0] : [];
  const sampleStart = suggestedMapping.hasHeader ? 1 : 0;
  const sampleRows = rows.slice(sampleStart, sampleStart + 5);

  return {
    format: 'csv',
    headers,
    sampleRows,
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
