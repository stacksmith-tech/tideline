import { describe, expect, it } from 'vitest';
import { detectRecurringAndHikes } from '../../src/engine';
import { getSamplePersona } from '../../src/data/samples';
import type { Transaction } from '../../src/types/domain';

function makeTx(
  id: string,
  date: string,
  amount: number,
  merchant: string,
  category = 'General',
): Transaction {
  return {
    id,
    date,
    amount,
    rawDescription: merchant.toUpperCase(),
    merchant,
    category,
    accountId: 'acc-1',
    fingerprint: `${date}|${Math.round(amount * 100)}|${merchant.toLowerCase()}`,
    source: 'import',
  };
}

describe('src/engine — detectRecurringAndHikes (synthetic cadences & hikes)', () => {
  it('classifies weekly, biweekly, semimonthly, monthly, quarterly, and annual cadences accurately', () => {
    const txs: Transaction[] = [
      // Weekly ($45 meal prep every Monday)
      makeTx('w1', '2026-04-06', -45, 'Meal Prep Box', 'Subscriptions'),
      makeTx('w2', '2026-04-13', -45, 'Meal Prep Box', 'Subscriptions'),
      makeTx('w3', '2026-04-20', -45, 'Meal Prep Box', 'Subscriptions'),
      makeTx('w4', '2026-04-27', -45, 'Meal Prep Box', 'Subscriptions'),

      // Biweekly ($2,100 payroll every 14 days on Fridays)
      makeTx('b1', '2026-03-06', 2100, 'TechCo Payroll', 'Income'),
      makeTx('b2', '2026-03-20', 2100, 'TechCo Payroll', 'Income'),
      makeTx('b3', '2026-04-03', 2100, 'TechCo Payroll', 'Income'),
      makeTx('b4', '2026-04-17', 2100, 'TechCo Payroll', 'Income'),
      makeTx('b5', '2026-05-01', 2100, 'TechCo Payroll', 'Income'),

      // Semimonthly (1st & 15th)
      makeTx('s1', '2026-03-01', 3000, 'Advisory Retainer', 'Income'),
      makeTx('s2', '2026-03-15', 3000, 'Advisory Retainer', 'Income'),
      makeTx('s3', '2026-04-01', 3000, 'Advisory Retainer', 'Income'),
      makeTx('s4', '2026-04-15', 3000, 'Advisory Retainer', 'Income'),
      makeTx('s5', '2026-05-01', 3000, 'Advisory Retainer', 'Income'),

      // Monthly (2 observations, exact match)
      makeTx('m1', '2026-04-01', -1600, 'Oakwood Apts', 'Housing'),
      makeTx('m2', '2026-05-01', -1600, 'Oakwood Apts', 'Housing'),

      // Quarterly (2 observations)
      makeTx('q1', '2026-01-15', -1800, 'State Tax Board', 'Taxes'),
      makeTx('q2', '2026-04-15', -1800, 'State Tax Board', 'Taxes'),

      // Annual (2 observations)
      makeTx('a1', '2025-05-10', -139, 'Prime Annual', 'Subscriptions'),
      makeTx('a2', '2026-05-10', -139, 'Prime Annual', 'Subscriptions'),

      // Noisy one-off dining/shopping (must NOT be detected)
      makeTx('n1', '2026-03-04', -14.2, 'Random Cafe', 'Dining'),
      makeTx('n2', '2026-03-19', -28.9, 'Random Cafe', 'Dining'),
      makeTx('n3', '2026-04-02', -7.5, 'Random Cafe', 'Dining'),
      makeTx('n4', '2026-04-28', -41.1, 'Random Cafe', 'Dining'),
      makeTx('n5', '2026-05-09', -11.0, 'Random Cafe', 'Dining'),
    ];

    const refDate = '2026-05-24';
    const { rules } = detectRecurringAndHikes(txs, refDate);
    const byMerchant = new Map(rules.map((r) => [r.merchant, r]));

    expect(byMerchant.get('Meal Prep Box')?.cadence).toBe('weekly');
    expect(byMerchant.get('Meal Prep Box')?.nextDate).toBe('2026-05-25');

    expect(byMerchant.get('TechCo Payroll')?.cadence).toBe('biweekly');
    expect(byMerchant.get('TechCo Payroll')?.nextDate).toBe('2026-05-29');

    expect(byMerchant.get('Advisory Retainer')?.cadence).toBe('semimonthly');
    expect(byMerchant.get('Advisory Retainer')?.nextDate).toBe('2026-06-01');

    expect(byMerchant.get('Oakwood Apts')?.cadence).toBe('monthly');
    expect(byMerchant.get('Oakwood Apts')?.nextDate).toBe('2026-06-01');

    expect(byMerchant.get('State Tax Board')?.cadence).toBe('quarterly');
    expect(byMerchant.get('State Tax Board')?.nextDate).toBe('2026-07-15');

    expect(byMerchant.get('Prime Annual')?.cadence).toBe('annual');
    expect(byMerchant.get('Prime Annual')?.nextDate).toBe('2027-05-10');

    expect(byMerchant.has('Random Cafe')).toBe(false);

    // Every rule's nextDate is strictly >= refDate
    for (const rule of rules) {
      expect(rule.nextDate >= refDate).toBe(true);
      expect(rule.confidence).toBeGreaterThanOrEqual(0.65);
      expect(rule.confidence).toBeLessThanOrEqual(1);
    }
  });

  it('detects true price hikes (>=5% and >=$1) and ignores small bumps, drops, and noisy utilities', () => {
    const txs: Transaction[] = [
      // True hike on latest charge: $15.99 x3 -> $19.99 x1
      makeTx('h1', '2026-02-10', -15.99, 'StreamMax', 'Subscriptions'),
      makeTx('h2', '2026-03-10', -15.99, 'StreamMax', 'Subscriptions'),
      makeTx('h3', '2026-04-10', -15.99, 'StreamMax', 'Subscriptions'),
      makeTx('h4', '2026-05-10', -19.99, 'StreamMax', 'Subscriptions'),

      // Too small in dollars (< $1.00): $5.00 -> $5.50 (+10%, +$0.50)
      makeTx('s1', '2026-02-12', -5.0, 'Tiny App', 'Subscriptions'),
      makeTx('s2', '2026-03-12', -5.0, 'Tiny App', 'Subscriptions'),
      makeTx('s3', '2026-04-12', -5.5, 'Tiny App', 'Subscriptions'),
      makeTx('s4', '2026-05-12', -5.5, 'Tiny App', 'Subscriptions'),

      // Too small in percent (< 5%): $100.00 -> $103.00 (+3%, +$3.00)
      makeTx('p1', '2026-02-15', -100.0, 'Fiber Net', 'Utilities'),
      makeTx('p2', '2026-03-15', -100.0, 'Fiber Net', 'Utilities'),
      makeTx('p3', '2026-04-15', -103.0, 'Fiber Net', 'Utilities'),
      makeTx('p4', '2026-05-15', -103.0, 'Fiber Net', 'Utilities'),

      // Fluctuating utility (no stable baseline hike)
      makeTx('u1', '2026-01-11', -124.4, 'City Electric', 'Utilities'),
      makeTx('u2', '2026-02-11', -131.85, 'City Electric', 'Utilities'),
      makeTx('u3', '2026-03-11', -119.6, 'City Electric', 'Utilities'),
      makeTx('u4', '2026-04-11', -128.2, 'City Electric', 'Utilities'),
      makeTx('u5', '2026-05-11', -126.9, 'City Electric', 'Utilities'),

      // Price decrease ($20 -> $15) must NOT trigger hike
      makeTx('d1', '2026-02-18', -20, 'Gym Lite', 'Health & Fitness'),
      makeTx('d2', '2026-03-18', -20, 'Gym Lite', 'Health & Fitness'),
      makeTx('d3', '2026-04-18', -15, 'Gym Lite', 'Health & Fitness'),
      makeTx('d4', '2026-05-18', -15, 'Gym Lite', 'Health & Fitness'),
    ];

    const { priceHikes } = detectRecurringAndHikes(txs, '2026-05-24');
    expect(priceHikes).toHaveLength(1);
    expect(priceHikes[0]).toMatchObject({
      merchant: 'StreamMax',
      previousAmount: 15.99,
      currentAmount: 19.99,
      deltaAmount: 4.0,
      deltaPercent: 25.02,
      detectedDate: '2026-05-10',
      annualizedImpact: 48.0,
    });
  });
});

describe('src/engine — detectRecurringAndHikes on Alex & Sam sample personas', () => {
  const refDate = '2026-05-24';

  it('detects all Alex recurring bills/payroll and BOTH exact price hikes with zero false positives', () => {
    const alex = getSamplePersona('alex', refDate);
    const { rules, priceHikes } = detectRecurringAndHikes(alex.transactions, refDate);
    const byMerchant = new Map(rules.map((r) => [r.merchant, r]));

    // All 10 expected recurring rules detected with right cadences & amounts
    const expectedMerchants: Array<[string, string, number]> = [
      ['Acme Corp Payroll', 'biweekly', 2350],
      ['Riverside Apts', 'monthly', -1850],
      ['Chase Visa', 'monthly', -620],
      ['Con Edison', 'monthly', -126.9],
      ['Sonic Fiber', 'monthly', -69.99],
      ['T-Mobile', 'monthly', -65],
      ['City Gym', 'monthly', -54],
      ['Streaming Plus', 'monthly', -19.99],
      ['Cloud Storage Pro', 'monthly', -12.99],
      ['Spotify', 'monthly', -11.99],
    ];

    for (const [merchant, cadence, amount] of expectedMerchants) {
      const rule = byMerchant.get(merchant);
      expect(rule, `Expected rule for ${merchant}`).toBeDefined();
      expect(rule?.cadence).toBe(cadence);
      expect(rule?.amount).toBe(amount);
      expect(rule!.nextDate >= refDate).toBe(true);
    }

    // No noisy grocery/dining/shopping/transit false positives
    expect(byMerchant.has("Trader Joe's")).toBe(false);
    expect(byMerchant.has('Whole Foods')).toBe(false);
    expect(byMerchant.has('Blue Bottle Coffee')).toBe(false);
    expect(byMerchant.has('Sweetgreen')).toBe(false);
    expect(byMerchant.has('Target')).toBe(false);
    expect(byMerchant.has('Amazon')).toBe(false);
    expect(byMerchant.has('Lyft')).toBe(false);
    expect(byMerchant.has('Metro Transit')).toBe(false);

    // Exact 2 price hikes
    expect(priceHikes).toHaveLength(2);
    const streamingHike = priceHikes.find((h) => h.merchant === 'Streaming Plus');
    const cloudHike = priceHikes.find((h) => h.merchant === 'Cloud Storage Pro');

    expect(streamingHike).toMatchObject({
      previousAmount: 15.99,
      currentAmount: 19.99,
      deltaAmount: 4.0,
      deltaPercent: 25.02,
      annualizedImpact: 48.0,
    });
    expect(cloudHike).toMatchObject({
      previousAmount: 9.99,
      currentAmount: 12.99,
      deltaAmount: 3.0,
      deltaPercent: 30.03,
      annualizedImpact: 36.0,
    });
  });

  it('detects all Sam recurring bills (including quarterly IRS tax) and Adobe price hike', () => {
    const sam = getSamplePersona('sam', refDate);
    const { rules, priceHikes } = detectRecurringAndHikes(sam.transactions, refDate);
    const byMerchant = new Map(rules.map((r) => [r.merchant, r]));

    const expectedMerchants: Array<[string, string, number]> = [
      ['Northstar Design', 'monthly', 2600],
      ['Loftworks Studio', 'monthly', -2200],
      ['IRS Estimated Tax', 'quarterly', -2150],
      ['Oscar Health', 'monthly', -415],
      ['Comcast Business', 'monthly', -95],
      ['Adobe Creative Cloud', 'monthly', -64.99],
      ['Vercel', 'monthly', -20],
      ['Figma', 'monthly', -15],
    ];

    for (const [merchant, cadence, amount] of expectedMerchants) {
      const rule = byMerchant.get(merchant);
      expect(rule, `Expected rule for ${merchant}`).toBeDefined();
      expect(rule?.cadence).toBe(cadence);
      expect(rule?.amount).toBe(amount);
      expect(rule!.nextDate >= refDate).toBe(true);
    }

    // Irregular client payouts must NOT be flagged as recurring
    expect(byMerchant.has('Kinetic Labs')).toBe(false);
    expect(byMerchant.has('Harbor Studio')).toBe(false);
    expect(byMerchant.has('Meridian Digital')).toBe(false);
    expect(byMerchant.has('Pinecone Co')).toBe(false);
    expect(byMerchant.has("Trader Joe's")).toBe(false);
    expect(byMerchant.has('Uber')).toBe(false);

    // Exact 1 price hike
    expect(priceHikes).toHaveLength(1);
    expect(priceHikes[0]).toMatchObject({
      merchant: 'Adobe Creative Cloud',
      previousAmount: 54.99,
      currentAmount: 64.99,
      deltaAmount: 10.0,
      deltaPercent: 18.19,
      annualizedImpact: 120.0,
    });
  });

  it('reliably detects Alex & Sam rules and hikes across diverse calendar reference dates', () => {
    const dates = ['2026-01-31', '2026-02-28', '2026-05-01', '2026-12-07'];

    for (const date of dates) {
      const alex = getSamplePersona('alex', date);
      const alexRes = detectRecurringAndHikes(alex.transactions, date);
      expect(alexRes.priceHikes).toHaveLength(2);
      expect(alexRes.rules.some((r) => r.merchant === 'Acme Corp Payroll' && r.cadence === 'biweekly')).toBe(true);
      expect(alexRes.rules.some((r) => r.merchant === 'Riverside Apts' && r.cadence === 'monthly')).toBe(true);
      expect(alexRes.rules.every((r) => r.nextDate >= date)).toBe(true);

      const sam = getSamplePersona('sam', date);
      const samRes = detectRecurringAndHikes(sam.transactions, date);
      expect(samRes.priceHikes).toHaveLength(1);
      expect(samRes.rules.some((r) => r.merchant === 'IRS Estimated Tax' && r.cadence === 'quarterly')).toBe(true);
      expect(samRes.rules.every((r) => r.nextDate >= date)).toBe(true);
    }
  });
});
