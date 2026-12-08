/**
 * SGML (OFX 1.x) and XML (OFX 2.x) / QFX bank statement parser.
 */

import type { ImportedTransactionDraft } from '../types/domain';
import type { ParsedTransactionsOutput } from '../types/contracts';
import { parseAmount, parseOfxDateToIso } from './datesAndAmounts';
import { canonicalizeMerchant, inferCategory } from './merchant';
import {
  assignStatementOccurrenceFingerprints,
  computeTransactionFingerprint,
} from './fingerprint';

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * Extracts a leaf tag value from an OFX `<STMTTRN>` block.
 * Works for both SGML unclosed tags (`<TAG>value\n`) and XML closed tags (`<TAG>value</TAG>`).
 */
function extractOfxTag(block: string, tagName: string): string | null {
  const closedRegex = new RegExp(`<${tagName}>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const closedMatch = closedRegex.exec(block);
  if (closedMatch) {
    return decodeXmlEntities(closedMatch[1]).replace(/\s+/g, ' ').trim();
  }

  const sgmlRegex = new RegExp(`<${tagName}>([^<\\r\\n]+)`, 'i');
  const sgmlMatch = sgmlRegex.exec(block);
  if (sgmlMatch) {
    return decodeXmlEntities(sgmlMatch[1]).replace(/\s+/g, ' ').trim();
  }

  return null;
}

/**
 * Extracts all `<STMTTRN>` blocks from SGML or XML OFX/QFX content.
 */
function extractStatementBlocks(content: string): string[] {
  const blocks: string[] = [];
  const closedRe = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi;
  let match: RegExpExecArray | null;

  while ((match = closedRe.exec(content)) !== null) {
    blocks.push(match[1]);
  }

  if (blocks.length > 0) {
    return blocks;
  }

  // Fallback for rare SGML files without closing </STMTTRN> tags
  const parts = content.split(/<STMTTRN>/i);
  for (let i = 1; i < parts.length; i++) {
    const endIdx = parts[i].search(/<\/(?:BANKTRANLIST|CCSTMTTRNRS|STMTRS|OFX)>/i);
    blocks.push(endIdx >= 0 ? parts[i].slice(0, endIdx) : parts[i]);
  }

  return blocks;
}

function buildOfxDescription(
  name: string | null,
  memo: string | null,
  trnType: string | null,
): string {
  const cleanName = (name ?? '').trim();
  const cleanMemo = (memo ?? '').trim();

  if (cleanName && cleanMemo) {
    const lowerName = cleanName.toLowerCase();
    const lowerMemo = cleanMemo.toLowerCase();
    if (lowerMemo.includes(lowerName)) {
      return cleanMemo;
    }
    if (lowerName.includes(lowerMemo)) {
      return cleanName;
    }
    return `${cleanName} - ${cleanMemo}`;
  }

  return cleanName || cleanMemo || trnType || 'Unknown Transaction';
}

/**
 * Parses SGML (OFX 1.x) and XML (OFX 2.x / QFX) bank & credit card statements.
 */
export function parseOfx(content: string): ParsedTransactionsOutput {
  const cleaned = content.replace(/^\uFEFF/, '');
  const warnings: string[] = [];
  const drafts: ImportedTransactionDraft[] = [];

  if (!cleaned.trim()) {
    warnings.push('OFX file is empty.');
    return { transactions: [], warnings };
  }

  const blocks = extractStatementBlocks(cleaned);
  if (blocks.length === 0) {
    warnings.push('No <STMTTRN> transaction blocks found in OFX file.');
    return { transactions: [], warnings };
  }

  blocks.forEach((block, index) => {
    const idx = index + 1;
    const rawDate = extractOfxTag(block, 'DTPOSTED');
    const rawAmt = extractOfxTag(block, 'TRNAMT');
    const name = extractOfxTag(block, 'NAME');
    const memo = extractOfxTag(block, 'MEMO');
    const trnType = extractOfxTag(block, 'TRNTYPE');

    if (!rawDate) {
      warnings.push(`OFX transaction #${idx}: skipped because <DTPOSTED> is missing.`);
      return;
    }
    const isoDate = parseOfxDateToIso(rawDate);
    if (!isoDate) {
      warnings.push(`OFX transaction #${idx}: skipped due to invalid <DTPOSTED> "${rawDate}".`);
      return;
    }

    if (!rawAmt) {
      warnings.push(`OFX transaction #${idx}: skipped because <TRNAMT> is missing.`);
      return;
    }
    const amount = parseAmount(rawAmt);
    if (amount === null) {
      warnings.push(`OFX transaction #${idx}: skipped due to invalid <TRNAMT> "${rawAmt}".`);
      return;
    }

    const rawDescription = buildOfxDescription(name, memo, trnType);
    const merchant = canonicalizeMerchant(rawDescription);
    const category = inferCategory(merchant, rawDescription, amount);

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
  });

  return {
    transactions: assignStatementOccurrenceFingerprints(drafts),
    warnings,
  };
}
