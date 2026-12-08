import { describe, expect, it } from 'vitest';
import {
  canonicalizeMerchant,
  computeTransactionFingerprint,
  deduplicateTransactions,
  inferCsvMapping,
  parseCsvRaw,
  parseCsvWithMapping,
  parseOfx,
  parseStatementFile,
} from '../../src/ingest';
import {
  generateSampleCsv,
  generateSampleOfx,
  getSamplePersona,
} from '../../src/data/samples';

describe('src/ingest — CSV parsing & column inference', () => {
  it('parses RFC-4180 CSV with UTF-8 BOM, quoted commas, escaped quotes, embedded newlines, and CRLF', () => {
    const csv =
      '\uFEFFDate,Description,Amount\r\n' +
      '2026-05-01,"ACME ""PRIME"", INC.\nMEMO LINE",-42.50\r\n' +
      '\r\n' +
      '2026-05-02,"Coffee, Pastry",-9.75\r\n';

    const { rows, delimiter } = parseCsvRaw(csv);
    expect(delimiter).toBe(',');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual(['Date', 'Description', 'Amount']);
    expect(rows[1]).toEqual(['2026-05-01', 'ACME "PRIME", INC.\nMEMO LINE', '-42.50']);
    expect(rows[2]).toEqual(['2026-05-02', 'Coffee, Pastry', '-9.75']);
  });

  it('auto-detects semicolon and tab delimiters', () => {
    const semi = 'Date;Description;Amount\n2026-05-01;Bakery;-12,50\n2026-05-02;Salary;2500,00\n';
    const semiRes = parseCsvRaw(semi);
    expect(semiRes.delimiter).toBe(';');
    expect(semiRes.rows[1]).toEqual(['2026-05-01', 'Bakery', '-12,50']);

    const tsv = 'Date\tMerchant\tAmount\n2026-05-01\tMetro Transit\t-34.00\n2026-05-02\tPayroll\t2100.00\n';
    const tsvRes = parseCsvRaw(tsv);
    expect(tsvRes.delimiter).toBe('\t');
    expect(tsvRes.rows[2]).toEqual(['2026-05-02', 'Payroll', '2100.00']);
  });

  it('infers split debit/credit columns and excludes running balance columns', () => {
    const { rows } = parseCsvRaw(
      [
        'Posted Date,Description,Withdrawal,Deposit,Running Balance',
        '05/01/2026,ACH WEB RIVERSIDE APTS RENT,1850.00,,1230.00',
        '05/05/2026,DIRECT DEP ACME CORP PAYROLL,,2350.00,3580.00',
        '05/06/2026,BLUE BOTTLE COFFEE,$7.50,,3572.50',
      ].join('\n'),
    );

    const mapping = inferCsvMapping(rows);
    expect(mapping).toEqual({
      dateCol: 0,
      descriptionCol: 1,
      amountCol: null,
      debitCol: 2,
      creditCol: 3,
      hasHeader: true,
      invertSign: false,
    });

    const parsed = parseCsvWithMapping(rows, mapping);
    expect(parsed.warnings).toHaveLength(0);
    expect(parsed.transactions.map((t) => t.amount)).toEqual([-1850, 2350, -7.5]);
    expect(parsed.transactions[0].date).toBe('2026-05-01');
  });

  it('infers headerless CSV and credit-card positive-charge sign inversion', () => {
    const headerless = parseCsvRaw(
      '2026-05-01,SPOTIFY PREMIUM USA,-11.99\n2026-05-02,ACME PAYROLL,2350.00\n',
    );
    const map1 = inferCsvMapping(headerless.rows);
    expect(map1.hasHeader).toBe(false);
    expect(map1.dateCol).toBe(0);
    expect(map1.descriptionCol).toBe(1);
    expect(map1.amountCol).toBe(2);
    expect(map1.invertSign).toBe(false);

    const ccCsv = parseCsvRaw(
      [
        'Trans Date,Description,Amount',
        '05/01/2026,STARBUCKS COFFEE #1234,6.45',
        '05/02/2026,WHOLE FOODS MARKET,84.20',
        '05/03/2026,UBER TRIP DOWNTOWN,21.50',
        '05/04/2026,PAYMENT THANK YOU - AUTOPAY,-500.00',
      ].join('\n'),
    );
    const map2 = inferCsvMapping(ccCsv.rows);
    expect(map2.invertSign).toBe(true);
    const parsedCc = parseCsvWithMapping(ccCsv.rows, map2);
    expect(parsedCc.transactions.map((t) => t.amount)).toEqual([-6.45, -84.2, -21.5, 500]);
  });

  it('parses diverse date formats, currency formats, accounting parentheses, and emits warnings for bad rows', () => {
    const { rows } = parseCsvRaw(
      [
        'Date,Description,Amount',
        '2026-05-01,Netflix,"($15.99)"',
        '05/02/2026,Whole Foods,"-$1,234.56"',
        '5/3/26,Corner Cafe,"€12,45-"',
        '2026/05/04,UK Rail,"£45.00 DR"',
        '05-May-2026,Freelance Payout,"+$1,500.00"',
        'not-a-date,Broken Date,-10.00',
        '2026-05-06,Broken Amount,N/A',
      ].join('\n'),
    );

    const mapping = inferCsvMapping(rows);
    const { transactions, warnings } = parseCsvWithMapping(rows, mapping);

    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('invalid date');
    expect(warnings[1]).toContain('invalid amount');

    expect(transactions).toHaveLength(5);
    expect(transactions.map((t) => t.date)).toEqual([
      '2026-05-01',
      '2026-05-02',
      '2026-05-03',
      '2026-05-04',
      '2026-05-05',
    ]);
    expect(transactions.map((t) => t.amount)).toEqual([-15.99, -1234.56, -12.45, -45, 1500]);
  });
});

describe('src/ingest — OFX/QFX parsing', () => {
  it('parses OFX 1.x SGML with timezone dates and OFX 2.x XML with entities', () => {
    const sgml = `
OFXHEADER:100
DATA:OFXSGML
VERSION:102

<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>DEBIT
            <DTPOSTED>20260514120000[-5:EST]
            <TRNAMT>-19.99
            <FITID>TX-1
            <NAME>STREAMING PLUS MONTHLY
            <MEMO>STREAMING PLUS MONTHLY
          </STMTTRN>
          <STMTTRN>
            <TRNTYPE>CREDIT
            <DTPOSTED>20260515
            <TRNAMT>2350.00
            <FITID>TX-2
            <NAME>DIRECT DEP ACME CORP PAYROLL
          </STMTTRN>
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>`;

    const sgmlOut = parseOfx(sgml);
    expect(sgmlOut.warnings).toHaveLength(0);
    expect(sgmlOut.transactions).toHaveLength(2);
    expect(sgmlOut.transactions[0]).toMatchObject({
      date: '2026-05-14',
      amount: -19.99,
      merchant: 'Streaming Plus',
      category: 'Subscriptions',
    });
    expect(sgmlOut.transactions[1]).toMatchObject({
      date: '2026-05-15',
      amount: 2350,
      merchant: 'Acme Corp Payroll',
      category: 'Income',
    });

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<OFX>
  <BANKMSGSRSV1>
    <STMTTRNRS>
      <STMTRS>
        <BANKTRANLIST>
          <STMTTRN>
            <TRNTYPE>POS</TRNTYPE>
            <DTPOSTED>20260520083000[0:GMT]</DTPOSTED>
            <TRNAMT>-64.50</TRNAMT>
            <FITID>XML-1</FITID>
            <NAME>TRADER JOE&apos;S #104 &amp; CO</NAME>
          </STMTTRN>
        </BANKTRANLIST>
      </STMTRS>
    </STMTTRNRS>
  </BANKMSGSRSV1>
</OFX>`;

    const xmlOut = parseOfx(xml);
    expect(xmlOut.warnings).toHaveLength(0);
    expect(xmlOut.transactions).toHaveLength(1);
    expect(xmlOut.transactions[0]).toMatchObject({
      date: '2026-05-20',
      amount: -64.5,
      merchant: "Trader Joe's",
      category: 'Groceries',
    });
  });

  it('sniffs OFX content even when filename does not end in .ofx/.qfx', () => {
    const content = 'OFXHEADER:100\n<OFX><STMTTRN><DTPOSTED>20260501<TRNAMT>-12.00<NAME>SPOTIFY</STMTTRN></OFX>';
    const preview = parseStatementFile('export.txt', content);
    expect(preview.format).toBe('ofx');
    expect(preview.newCount).toBe(1);
  });
});

describe('src/ingest — merchant canonicalization & overlap deduplication', () => {
  it('strips bank boilerplate, store IDs, and city/state noise cleanly', () => {
    expect(canonicalizeMerchant('STREAMING PLUS #8841 SAN FRANCISCO CA')).toBe('Streaming Plus');
    expect(canonicalizeMerchant('ACH DEBIT PARKVIEW APTS RENT')).toBe('Parkview Apts');
    expect(canonicalizeMerchant('POS PURCHASE STARBUCKS #4421 SEATTLE WA')).toBe('Starbucks');
    expect(canonicalizeMerchant('SQ *BLUE BOTTLE COFFEE')).toBe('Blue Bottle Coffee');
    expect(canonicalizeMerchant('TST* SWEETGREEN 0042')).toBe('Sweetgreen');
    expect(canonicalizeMerchant('PAYPAL *NETFLIX.COM')).toBe('Netflix');
    expect(canonicalizeMerchant('AMZN MKTP US*8H42')).toBe('Amazon');
    expect(canonicalizeMerchant('CHECKCARD 0512 UBER *EATS CA')).toBe('Uber Eats');
    expect(canonicalizeMerchant('IRS EFTPS ESTIMATED TAX')).toBe('IRS Estimated Tax');
    expect(canonicalizeMerchant('CVS PHARMACY #0412')).toBe('CVS Pharmacy');
  });

  it('canonicalizes every Alex & Sam sample rawDescription to its exact persona merchant', () => {
    const refDate = '2026-05-24';
    for (const personaId of ['alex', 'sam'] as const) {
      const persona = getSamplePersona(personaId, refDate);
      for (const tx of persona.transactions) {
        expect(canonicalizeMerchant(tx.rawDescription)).toBe(tx.merchant);
      }
    }
  });

  it('preserves two identical same-day coffees on initial upload and deduplicates both on re-upload', () => {
    const csv = [
      'Date,Description,Amount',
      '2026-05-10,BLUE BOTTLE COFFEE,-5.50',
      '2026-05-10,BLUE BOTTLE COFFEE,-5.50',
      '2026-05-10,BLUE BOTTLE COFFEE,-5.50',
    ].join('\n');

    const firstImport = parseStatementFile('coffees.csv', csv, new Set());
    expect(firstImport.transactions).toHaveLength(3);
    expect(firstImport.newCount).toBe(3);
    expect(firstImport.duplicateCount).toBe(0);
    expect(firstImport.transactions[0].fingerprint).toBe('2026-05-10|-550|blue_bottle_coffee');
    expect(firstImport.transactions[1].fingerprint).toBe('2026-05-10|-550|blue_bottle_coffee#2');
    expect(firstImport.transactions[2].fingerprint).toBe('2026-05-10|-550|blue_bottle_coffee#3');

    const storedFingerprints = new Set(firstImport.transactions.map((t) => t.fingerprint));
    const reupload = parseStatementFile('coffees.csv', csv, storedFingerprints);
    expect(reupload.newCount).toBe(0);
    expect(reupload.duplicateCount).toBe(3);

    // Direct deduplicateTransactions call with unindexed identical same-day drafts
    const baseFp = computeTransactionFingerprint({
      date: '2026-05-11',
      amount: -5.5,
      merchant: 'Blue Bottle Coffee',
    });
    const rawPair = [
      {
        date: '2026-05-11',
        amount: -5.5,
        rawDescription: 'BLUE BOTTLE COFFEE',
        merchant: 'Blue Bottle Coffee',
        category: 'Dining',
        fingerprint: baseFp,
        source: 'import' as const,
      },
      {
        date: '2026-05-11',
        amount: -5.5,
        rawDescription: 'BLUE BOTTLE COFFEE',
        merchant: 'Blue Bottle Coffee',
        category: 'Dining',
        fingerprint: baseFp,
        source: 'import' as const,
      },
    ];
    const d1 = deduplicateTransactions(rawPair, new Set());
    expect(d1.unique).toHaveLength(2);
    expect(d1.unique[1].fingerprint).toBe(`${baseFp}#2`);

    const d2 = deduplicateTransactions(rawPair, new Set(d1.unique.map((t) => t.fingerprint)));
    expect(d2.unique).toHaveLength(0);
    expect(d2.duplicates).toHaveLength(2);
  });

  it('achieves exact overlap deduplication on Alex & Sam generated CSV and OFX statements', () => {
    const refDate = '2026-05-24';

    for (const personaId of ['alex', 'sam'] as const) {
      const persona = getSamplePersona(personaId, refDate);
      const existing = new Set(persona.transactions.map((t) => t.fingerprint));

      const csvFile = generateSampleCsv(personaId, refDate, 'overlap');
      const csvPreview = parseStatementFile(csvFile.fileName, csvFile.content, existing);
      expect(csvPreview.format).toBe('csv');
      expect(csvPreview.warnings).toHaveLength(0);
      expect(csvPreview.duplicateCount).toBe(csvFile.overlapCount);
      expect(csvPreview.newCount).toBe(csvFile.newCount);

      const ofxFile = generateSampleOfx(personaId, refDate, 'overlap');
      const ofxPreview = parseStatementFile(ofxFile.fileName, ofxFile.content, existing);
      expect(ofxPreview.format).toBe('ofx');
      expect(ofxPreview.warnings).toHaveLength(0);
      expect(ofxPreview.duplicateCount).toBe(ofxFile.overlapCount);
      expect(ofxPreview.newCount).toBe(ofxFile.newCount);
    }
  });
});
