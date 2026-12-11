import { describe, expect, it } from 'vitest';
import {
  PdfPasswordRequiredError,
  parsePdfBankStatement,
} from '../../src/ingest';
import { detectRecurringAndHikes } from '../../src/engine';
import type { Transaction } from '../../src/types/domain';

interface PdfTextPlacement {
  x: number;
  y: number;
  text: string;
  size?: number;
}

function escapePdfString(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Generates a valid, standards-compliant multi-page binary `%PDF-1.4` document
 * with exact `xref` byte offsets and 2D positioned Helvetica text spans.
 */
function buildSyntheticPdf(pages: ReadonlyArray<readonly PdfTextPlacement[]>): Uint8Array {
  const objects: string[] = [];

  // Object 1: Catalog
  // Object 2: Pages
  // Object 3: Font (Helvetica)
  // Objects 4..(4 + 2*N - 1): Page + Content stream pairs
  const pageObjectIds: number[] = [];
  const pageObjects: string[] = [];

  pages.forEach((placements, idx) => {
    const pageObjId = 4 + idx * 2;
    const contentObjId = pageObjId + 1;
    pageObjectIds.push(pageObjId);

    const streamLines = placements.map((p) => {
      const size = p.size ?? 10;
      return `BT /F1 ${size} Tf 1 0 0 1 ${p.x} ${p.y} Tm (${escapePdfString(p.text)}) Tj ET`;
    });
    const streamBody = streamLines.join('\n');
    const streamByteLen = new TextEncoder().encode(streamBody).byteLength;

    pageObjects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`,
      `${contentObjId} 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    );
  });

  objects.push(
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjectIds.length} >>\nendobj\n`,
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`,
    ...pageObjects,
  );

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // Object 0 free entry
  let byteOffset = 0;

  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    byteOffset += bytes.byteLength;
  };

  pushStr('%PDF-1.4\n');

  for (const obj of objects) {
    offsets.push(byteOffset);
    pushStr(obj);
  }

  const xrefOffset = byteOffset;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

function buildRealisticBankStatementPdf(): Uint8Array {
  const page1: PdfTextPlacement[] = [
    // Bank header & statement period
    { x: 50, y: 740, text: 'FIRST NATIONAL CHECKING', size: 14 },
    { x: 50, y: 722, text: 'Statement Period: Nov 1, 2025 - Nov 30, 2025', size: 10 },
    { x: 400, y: 722, text: 'Account Number: ****4821', size: 10 },

    // Account Summary (must be skipped for transactions, but Ending Balance extracted!)
    { x: 50, y: 690, text: 'ACCOUNT SUMMARY', size: 11 },
    { x: 50, y: 672, text: 'Beginning Balance' },
    { x: 420, y: 672, text: '$1,500.00' },
    { x: 50, y: 656, text: 'Deposits and Additions' },
    { x: 420, y: 656, text: '$5,150.00' },
    { x: 50, y: 640, text: 'Withdrawals and Debits' },
    { x: 420, y: 640, text: '-$4,570.00' },
    { x: 50, y: 624, text: 'Ending Balance' },
    { x: 420, y: 624, text: '$2,080.00' },

    // Section 1: Deposits & Additions (unsigned amounts -> positive!)
    { x: 50, y: 586, text: 'DEPOSITS AND ADDITIONS', size: 11 },
    { x: 50, y: 568, text: 'Date' },
    { x: 120, y: 568, text: 'Description' },
    { x: 370, y: 568, text: 'Amount' },
    { x: 470, y: 568, text: 'Balance' },

    { x: 50, y: 550, text: '11/05' },
    { x: 120, y: 550, text: 'DIRECT DEP ACME CORP PAYROLL' },
    { x: 370, y: 550, text: '2,350.00' },
    { x: 470, y: 550, text: '3,850.00' },

    { x: 50, y: 534, text: '11/12' },
    { x: 120, y: 534, text: 'NORTHSTAR DESIGN STUDIO' }, // No "PAYROLL" keyword, relies on credit section!
    { x: 370, y: 534, text: '450.00' },
    { x: 470, y: 534, text: '4,300.00' },

    { x: 50, y: 518, text: '11/19' },
    { x: 120, y: 518, text: 'DIRECT DEP ACME CORP PAYROLL' },
    { x: 370, y: 518, text: '2,350.00' },
    { x: 470, y: 518, text: '6,650.00' },

    { x: 50, y: 498, text: 'Total Deposits and Additions' },
    { x: 370, y: 498, text: '$5,150.00' },

    // Section 2: Withdrawals (unsigned amounts -> negative!)
    { x: 50, y: 460, text: 'ATM & DEBIT CARD WITHDRAWALS', size: 11 },
    { x: 50, y: 442, text: 'Date' },
    { x: 120, y: 442, text: 'Description' },
    { x: 370, y: 442, text: 'Amount' },
    { x: 470, y: 442, text: 'Balance' },

    { x: 50, y: 424, text: '11/01' },
    { x: 120, y: 424, text: 'ACH WEB RIVERSIDE APTS RENT' },
    { x: 370, y: 424, text: '1,850.00' },
    { x: 470, y: 424, text: '2,000.00' },

    { x: 50, y: 408, text: '11/14' },
    { x: 120, y: 408, text: 'STREAMING PLUS #8841 SAN FRANCISCO CA' },
    { x: 370, y: 408, text: '19.99' },
    { x: 470, y: 408, text: '1,980.01' },

    // Same-day duplicate coffees!
    { x: 50, y: 392, text: '11/15' },
    { x: 120, y: 392, text: 'BLUE BOTTLE COFFEE' },
    { x: 370, y: 392, text: '5.50' },
    { x: 470, y: 392, text: '1,974.51' },

    { x: 50, y: 376, text: '11/15' },
    { x: 120, y: 376, text: 'BLUE BOTTLE COFFEE' },
    { x: 370, y: 376, text: '5.50' },
    { x: 470, y: 376, text: '1,969.01' },

    { x: 50, y: 356, text: 'Page 1 of 2' },
  ];

  const page2: PdfTextPlacement[] = [
    { x: 50, y: 740, text: 'ELECTRONIC WITHDRAWALS', size: 11 },
    { x: 50, y: 722, text: 'Date' },
    { x: 120, y: 722, text: 'Description' },
    { x: 370, y: 722, text: 'Amount' },
    { x: 470, y: 722, text: 'Balance' },

    { x: 50, y: 704, text: 'Nov 20' },
    { x: 120, y: 704, text: 'CON EDISON ELECTRIC AUTOPAY' },
    { x: 370, y: 704, text: '126.90' },
    { x: 470, y: 704, text: '2,080.00' },

    { x: 50, y: 684, text: 'Total Electronic Withdrawals' },
    { x: 370, y: 684, text: '$126.90' },

    // Daily Ending Balance table (must be completely ignored!)
    { x: 50, y: 640, text: 'DAILY ENDING BALANCE', size: 11 },
    { x: 50, y: 622, text: '11/01' },
    { x: 120, y: 622, text: '2,000.00' },
    { x: 220, y: 622, text: '11/05' },
    { x: 290, y: 622, text: '3,850.00' },
    { x: 50, y: 606, text: '11/14' },
    { x: 120, y: 606, text: '1,980.01' },
    { x: 220, y: 606, text: '11/30' },
    { x: 290, y: 606, text: '2,080.00' },

    { x: 50, y: 560, text: 'Page 2 of 2' },
  ];

  return buildSyntheticPdf([page1, page2]);
}

describe('src/ingest — parsePdfBankStatement (real binary PDF parsing)', () => {
  it('parses a multi-page digital bank PDF with Deposits/Withdrawals sections, statement year, ending balance, running balance exclusion, and progress callbacks', async () => {
    const pdfBytes = buildRealisticBankStatementPdf();
    const progressCalls: Array<[number, number]> = [];

    const preview = await parsePdfBankStatement(pdfBytes, new Set(), {
      onProgress: (page, total) => progressCalls.push([page, total]),
    });

    expect(preview.format).toBe('pdf');
    expect(preview.pageCount).toBe(2);
    expect(preview.isScannedImagePdf).toBe(false);
    expect(preview.statementYear).toBe(2025);
    expect(preview.detectedEndingBalance).toBe(2080);
    expect(preview.detectedLayout).toBe('table');
    expect(preview.warnings).toHaveLength(0);
    expect(progressCalls).toEqual([
      [1, 2],
      [2, 2],
    ]);

    // Exact 8 transactions (Account Summary & Daily Ending Balance completely skipped!)
    expect(preview.transactions).toHaveLength(8);
    expect(preview.newCount).toBe(8);
    expect(preview.duplicateCount).toBe(0);
    expect(preview.ignoredLineCount).toBeGreaterThanOrEqual(10);

    expect(
      preview.transactions.map((t) => ({
        date: t.date,
        merchant: t.merchant,
        amount: t.amount,
        category: t.category,
      })),
    ).toEqual([
      { date: '2025-11-05', merchant: 'Acme Corp Payroll', amount: 2350, category: 'Income' },
      { date: '2025-11-12', merchant: 'Northstar Design Studio', amount: 450, category: 'Income' },
      { date: '2025-11-19', merchant: 'Acme Corp Payroll', amount: 2350, category: 'Income' },
      { date: '2025-11-01', merchant: 'Riverside Apts', amount: -1850, category: 'Housing' },
      { date: '2025-11-14', merchant: 'Streaming Plus', amount: -19.99, category: 'Subscriptions' },
      { date: '2025-11-15', merchant: 'Blue Bottle Coffee', amount: -5.5, category: 'Dining' },
      { date: '2025-11-15', merchant: 'Blue Bottle Coffee', amount: -5.5, category: 'Dining' },
      { date: '2025-11-20', merchant: 'Con Edison', amount: -126.9, category: 'Utilities' },
    ]);

    // Same-day duplicate coffees received distinct #1 / #2 fingerprints
    expect(preview.transactions[5].fingerprint).toBe('2025-11-15|-550|blue_bottle_coffee');
    expect(preview.transactions[6].fingerprint).toBe('2025-11-15|-550|blue_bottle_coffee#2');

    // Re-importing the exact same PDF deduplicates 100% cleanly (including both coffees!)
    const existing = new Set(preview.transactions.map((t) => t.fingerprint));
    const reimport = await parsePdfBankStatement(pdfBytes, existing);
    expect(reimport.newCount).toBe(0);
    expect(reimport.duplicateCount).toBe(8);
  });

  it('supports invertSign and ArrayBuffer input cleanly', async () => {
    const pdfBytes = buildRealisticBankStatementPdf();
    const arrayBuffer = pdfBytes.buffer.slice(
      pdfBytes.byteOffset,
      pdfBytes.byteOffset + pdfBytes.byteLength,
    );

    const inverted = await parsePdfBankStatement(arrayBuffer, new Set(), {
      invertSign: true,
    });
    expect(inverted.transactions[0].amount).toBe(-2350);
    expect(inverted.transactions[3].amount).toBe(1850);
  });

  it('detects scanned/blank image-only PDFs with a clear actionable warning', async () => {
    const blankPdf = buildSyntheticPdf([[]]);
    const preview = await parsePdfBankStatement(blankPdf);

    expect(preview.format).toBe('pdf');
    expect(preview.pageCount).toBe(1);
    expect(preview.isScannedImagePdf).toBe(true);
    expect(preview.detectedLayout).toBe('empty');
    expect(preview.transactions).toHaveLength(0);
    expect(preview.warnings).toHaveLength(1);
    expect(preview.warnings[0]).toMatch(/scanned image/i);
  });

  it('integrates parsed PDF transactions cleanly into detectRecurringAndHikes', async () => {
    const multiMonthPdf = buildSyntheticPdf([
      [
        { x: 50, y: 740, text: 'Statement Period: Sep 1, 2026 - Nov 30, 2026' },
        { x: 50, y: 710, text: 'WITHDRAWALS' },
        { x: 50, y: 690, text: '09/14' },
        { x: 120, y: 690, text: 'STREAMING PLUS MONTHLY' },
        { x: 370, y: 690, text: '15.99' },
        { x: 50, y: 672, text: '10/14' },
        { x: 120, y: 672, text: 'STREAMING PLUS MONTHLY' },
        { x: 370, y: 672, text: '15.99' },
        { x: 50, y: 654, text: '11/14' },
        { x: 120, y: 654, text: 'STREAMING PLUS MONTHLY' },
        { x: 370, y: 654, text: '19.99' },
      ],
    ]);

    const parsed = await parsePdfBankStatement(multiMonthPdf);
    expect(parsed.transactions).toHaveLength(3);

    const txs: Transaction[] = parsed.transactions.map((d, i) => ({
      ...d,
      id: `pdf-${i}`,
      accountId: 'acc-pdf',
    }));
    const { rules, priceHikes } = detectRecurringAndHikes(txs, '2026-11-30');
    expect(rules.some((r) => r.merchant === 'Streaming Plus' && r.cadence === 'monthly')).toBe(true);
    expect(priceHikes.some((h) => h.merchant === 'Streaming Plus' && h.deltaAmount === 4)).toBe(true);
  });

  it('constructs PdfPasswordRequiredError cleanly for both need_password and incorrect_password', () => {
    const needErr = new PdfPasswordRequiredError('need_password');
    expect(needErr).toBeInstanceOf(Error);
    expect(needErr.name).toBe('PdfPasswordRequiredError');
    expect(needErr.reason).toBe('need_password');
    expect(needErr.message).toMatch(/password-protected/i);

    const badErr = new PdfPasswordRequiredError('incorrect_password');
    expect(badErr.reason).toBe('incorrect_password');
    expect(badErr.message).toMatch(/incorrect/i);
  });
});
