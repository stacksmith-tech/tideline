import { describe, expect, it } from 'vitest';
import {
  getSamplePastedBankText,
  parsePastedBankText,
} from '../../src/ingest';
import { detectRecurringAndHikes } from '../../src/engine';
import type { Transaction } from '../../src/types/domain';

describe('src/ingest — parsePastedBankText', () => {
  it('parses tab & multi-space bank tables and ignores trailing running balance columns', () => {
    const chaseTable = [
      'Showing 1-4 of 4 transactions',
      'Date\tDescription\tType\tAmount\tBalance',
      'Dec 05, 2026\tDIRECT DEP ACME CORP PAYROLL\tACH_CREDIT\t$2,350.00\t$4,430.00',
      'Dec 01, 2026\tPARKVIEW APTS RENT\tACH_DEBIT\t-$1,850.00\t$2,080.00',
      'Nov 29, 2026\tTRADER JOES #104\tDebit Card\t($64.25)\t$3,930.00',
      'Nov 28, 2026   SPOTIFY PREMIUM USA   -$11.99   $3,994.25',
    ].join('\n');

    const res = parsePastedBankText(chaseTable, new Set(), {
      referenceDate: '2026-12-07',
    });

    expect(res.detectedLayout).toBe('table');
    expect(res.warnings).toHaveLength(0);
    expect(res.ignoredLineCount).toBe(2);
    expect(res.newCount).toBe(4);
    expect(res.duplicateCount).toBe(0);

    expect(res.transactions.map((t) => ({
      date: t.date,
      merchant: t.merchant,
      amount: t.amount,
      category: t.category,
    }))).toEqual([
      { date: '2026-12-05', merchant: 'Acme Corp Payroll', amount: 2350, category: 'Income' },
      { date: '2026-12-01', merchant: 'Parkview Apts', amount: -1850, category: 'Housing' },
      { date: '2026-11-29', merchant: "Trader Joe's", amount: -64.25, category: 'Groceries' },
      { date: '2026-11-28', merchant: 'Spotify', amount: -11.99, category: 'Subscriptions' },
    ]);
  });

  it('parses split Withdrawals / Deposits / Balance tables cleanly', () => {
    const splitTable = [
      'Date\tDescription\tWithdrawals\tDeposits\tBalance',
      '12/01/2026\tACH WEB RIVERSIDE APTS RENT\t$1,850.00\t\t$2,080.00',
      '12/05/2026\tNORTHSTAR DESIGN\t\t$2,600.00\t$4,680.00',
    ].join('\n');

    const res = parsePastedBankText(splitTable, new Set(), {
      referenceDate: '2026-12-07',
    });

    expect(res.detectedLayout).toBe('table');
    expect(res.transactions).toHaveLength(2);
    expect(res.transactions[0]).toMatchObject({
      date: '2026-12-01',
      merchant: 'Riverside Apts',
      amount: -1850,
    });
    expect(res.transactions[1]).toMatchObject({
      date: '2026-12-05',
      merchant: 'Northstar Design',
      amount: 2600,
    });
  });

  it('parses multi-line bank card/list pastes and skips noise & lone running balances', () => {
    const allyCards = [
      'Recent Transactions',
      'Download',
      '',
      'Dec 05, 2026',
      'DIRECT DEP ACME CORP PAYROLL',
      'Posted',
      '+$2,350.00',
      '$4,430.00',
      '',
      'Dec 03, 2026',
      'STREAMING PLUS #8841 SAN FRANCISCO CA',
      'Subscriptions',
      'Pending',
      '-$19.99',
      '$2,080.00',
      '',
      'Dec 01, 2026',
      'CON EDISON ELECTRIC AUTOPAY',
      'Utilities',
      '$126.90',
      '$2,099.99',
    ].join('\n');

    const res = parsePastedBankText(allyCards, new Set(), {
      referenceDate: '2026-12-07',
    });

    expect(res.detectedLayout).toBe('multiline');
    expect(res.warnings).toHaveLength(0);
    expect(res.ignoredLineCount).toBeGreaterThanOrEqual(8);
    expect(res.transactions).toHaveLength(3);
    expect(res.transactions[0]).toMatchObject({
      date: '2026-12-05',
      merchant: 'Acme Corp Payroll',
      amount: 2350,
    });
    expect(res.transactions[1]).toMatchObject({
      date: '2026-12-03',
      merchant: 'Streaming Plus',
      amount: -19.99,
      category: 'Subscriptions',
    });
    expect(res.transactions[2]).toMatchObject({
      date: '2026-12-01',
      merchant: 'Con Edison',
      amount: -126.9,
      category: 'Utilities',
    });
  });

  it('parses date-section grouped lists (Today, Yesterday, yearless dates, inline & stacked entries)', () => {
    const appleCard = [
      'Today',
      'BLUE BOTTLE COFFEE\t$7.85',
      'TRADER JOES #104\t$58.35',
      '',
      'Yesterday',
      'SPOTIFY PREMIUM USA   -$11.99',
      '',
      'Dec 4',
      'Whole Foods Market',
      'San Francisco, CA',
      '$82.40',
      'Zelle From Alex Roommate',
      '$450.00',
    ].join('\n');

    const res = parsePastedBankText(appleCard, new Set(), {
      referenceDate: '2026-12-07',
    });

    expect(res.detectedLayout).toBe('grouped');
    expect(res.transactions).toHaveLength(5);
    expect(res.transactions.map((t) => ({
      date: t.date,
      merchant: t.merchant,
      amount: t.amount,
    }))).toEqual([
      { date: '2026-12-07', merchant: 'Blue Bottle Coffee', amount: -7.85 },
      { date: '2026-12-07', merchant: "Trader Joe's", amount: -58.35 },
      { date: '2026-12-06', merchant: 'Spotify', amount: -11.99 },
      { date: '2026-12-04', merchant: 'Whole Foods', amount: -82.4 },
      { date: '2026-12-04', merchant: 'Zelle From Alex Roommate', amount: 450 },
    ]);
  });

  it('infers prior year when yearless dates would be >14 days in the future (January pasting December)', () => {
    const janPaste = [
      'Dec 28\tSTARBUCKS #4421\t$6.50',
      '12/30\tDIRECT DEPOSIT SALARY\t$2,400.00',
      '2 Jan\tWHOLE FOODS MARKET\t$71.20',
      'Jan 10\tRENT PRE-AUTH\t$1,800.00',
    ].join('\n');

    const res = parsePastedBankText(janPaste, new Set(), {
      referenceDate: '2026-01-05',
    });

    expect(res.transactions.map((t) => t.date)).toEqual([
      '2025-12-28',
      '2025-12-30',
      '2026-01-02',
      '2026-01-10', // +5 days <= 14 -> stays in 2026
    ]);
    expect(res.transactions[1].amount).toBe(2400);
  });

  it('respects smart sign inference, treatUnsignedAsExpense=false, and invertSign=true', () => {
    const raw = [
      '2026-12-01\tTARGET STORE #2184\t$45.00',
      '2026-12-02\tVENMO CASHOUT FRIEND SPLIT\t$85.00',
      '2026-12-03\tINTEREST PAID\t$12.40',
      '2026-12-04\tREFUND AMAZON\t$29.99',
      '2026-12-05\tNETFLIX\t-$15.99',
      '2026-12-06\tBANK FEE\t15.00 DR',
      '2026-12-07\tCASHBACK\t10.00 CR',
    ].join('\n');

    const defaultRes = parsePastedBankText(raw, new Set(), {
      referenceDate: '2026-12-07',
    });
    expect(defaultRes.transactions.map((t) => t.amount)).toEqual([
      -45,
      85,
      12.4,
      29.99,
      -15.99,
      -15,
      10,
    ]);

    const unsignedPositive = parsePastedBankText(raw, new Set(), {
      referenceDate: '2026-12-07',
      treatUnsignedAsExpense: false,
    });
    expect(unsignedPositive.transactions[0].amount).toBe(45);
    expect(unsignedPositive.transactions[4].amount).toBe(-15.99);

    const inverted = parsePastedBankText(raw, new Set(), {
      referenceDate: '2026-12-07',
      invertSign: true,
    });
    expect(inverted.transactions.map((t) => t.amount)).toEqual([
      45,
      -85,
      -12.4,
      -29.99,
      15.99,
      15,
      -10,
    ]);
  });

  it('preserves same-day duplicate charges and deduplicates cleanly against existingFingerprints', () => {
    const paste = [
      'Dec 4, 2026',
      'BLUE BOTTLE COFFEE\t-$5.50',
      'BLUE BOTTLE COFFEE\t-$5.50',
      'SPOTIFY PREMIUM USA\t-$11.99',
    ].join('\n');

    const first = parsePastedBankText(paste, new Set(), {
      referenceDate: '2026-12-07',
    });
    expect(first.newCount).toBe(3);
    expect(first.duplicateCount).toBe(0);
    expect(first.transactions[0].fingerprint).toBe('2026-12-04|-550|blue_bottle_coffee');
    expect(first.transactions[1].fingerprint).toBe('2026-12-04|-550|blue_bottle_coffee#2');

    const existing = new Set(first.transactions.slice(0, 2).map((t) => t.fingerprint));
    const second = parsePastedBankText(paste, existing, {
      referenceDate: '2026-12-07',
    });
    expect(second.duplicateCount).toBe(2);
    expect(second.newCount).toBe(1);
  });

  it('returns empty layout cleanly for blank or non-transactional input', () => {
    const blank = parsePastedBankText('   \n\n  ');
    expect(blank.detectedLayout).toBe('empty');
    expect(blank.transactions).toHaveLength(0);
    expect(blank.warnings).toHaveLength(0);

    const junk = parsePastedBankText('Date\tDescription\tAmount\nShowing 1-0 of 0\nPending');
    expect(junk.detectedLayout).toBe('empty');
    expect(junk.transactions).toHaveLength(0);
    expect(junk.ignoredLineCount).toBe(3);
    expect(junk.warnings).toHaveLength(1);
  });

  it('generates realistic sample pasted bank text that parses cleanly and feeds recurring & hike detection', () => {
    const refDate = '2026-12-07';
    const sample = getSamplePastedBankText(refDate);
    const preview = parsePastedBankText(sample, new Set(), { referenceDate: refDate });

    expect(preview.detectedLayout).toBe('mixed');
    expect(preview.warnings).toHaveLength(0);
    expect(preview.ignoredLineCount).toBeGreaterThan(0);
    expect(preview.transactions).toHaveLength(15);
    expect(preview.newCount).toBe(15);

    // Feed parsed drafts directly into detectRecurringAndHikes
    const asTxs: Transaction[] = preview.transactions.map((d, i) => ({
      ...d,
      id: `pasted-${i}`,
      accountId: 'acc-pasted',
    }));
    const { rules, priceHikes } = detectRecurringAndHikes(asTxs, refDate);

    expect(rules.some((r) => r.merchant === 'Acme Corp Payroll' && r.cadence === 'biweekly')).toBe(true);
    expect(rules.some((r) => r.merchant === 'Riverside Apts' && r.cadence === 'monthly')).toBe(true);
    expect(rules.some((r) => r.merchant === 'Sonic Fiber' && r.cadence === 'monthly')).toBe(true);
    expect(rules.some((r) => r.merchant === 'Streaming Plus' && r.cadence === 'monthly')).toBe(true);
    expect(priceHikes.some((h) => h.merchant === 'Streaming Plus' && h.deltaAmount === 4)).toBe(true);
  });

  it('handles single-space inline rows with balances, tight multiline cards, and Jan year-boundary sample paste', () => {
    const singleSpace = [
      '12/05/2026 DIRECT DEP ACME CORP PAYROLL +$2,350.00 $4,430.00',
      '12/01/2026 PARKVIEW APTS RENT -1,850.00 2,080.00',
    ].join('\n');
    const sRes = parsePastedBankText(singleSpace, new Set(), { referenceDate: '2026-12-07' });
    expect(sRes.detectedLayout).toBe('table');
    expect(sRes.transactions.map((t) => t.amount)).toEqual([2350, -1850]);

    const tightCards = [
      'Dec 05, 2026',
      'DIRECT DEP ACME CORP PAYROLL',
      '+$2,350.00',
      '$4,430.00',
      'Dec 01, 2026',
      'ACH WEB RIVERSIDE APTS RENT',
      '-$1,850.00',
      '$2,080.00',
    ].join('\n');
    const tRes = parsePastedBankText(tightCards, new Set(), { referenceDate: '2026-12-07' });
    expect(tRes.detectedLayout).toBe('multiline');
    expect(tRes.transactions).toHaveLength(2);
    expect(tRes.ignoredLineCount).toBe(2);

    const janSample = getSamplePastedBankText('2026-01-05');
    const janPreview = parsePastedBankText(janSample, new Set(), { referenceDate: '2026-01-05' });
    expect(janPreview.transactions).toHaveLength(15);
    expect(janPreview.transactions.every((t) => t.date <= '2026-01-05')).toBe(true);
  });
});
