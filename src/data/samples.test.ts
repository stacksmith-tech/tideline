import { describe, expect, it } from 'vitest';
import {
  SAMPLE_PERSONAS,
  generateSampleCsv,
  generateSampleOfx,
  getSamplePersona,
} from './samples';

describe('TideLine sample datasets', () => {
  const refDate = '2026-05-24';

  it('builds deterministic Alex persona with ~140 transactions, 2 price hikes, and 4 what-ifs', () => {
    const a1 = getSamplePersona('alex', refDate);
    const a2 = getSamplePersona('alex', refDate);

    expect(SAMPLE_PERSONAS).toHaveLength(2);
    expect(a1.transactions.length).toBeGreaterThanOrEqual(130);
    expect(a1.transactions.length).toBeLessThanOrEqual(160);
    expect(a1).toEqual(a2);
    expect(a1.priceHikes).toHaveLength(2);
    expect(a1.whatIfItems).toHaveLength(4);
    expect(a1.recurringRules.length).toBeGreaterThanOrEqual(8);
    expect(a1.transactions.every((t) => t.date <= refDate)).toBe(true);
  });

  it('builds deterministic Sam persona with irregular freelance payouts, quarterly tax, and 1 price hike', () => {
    const sam = getSamplePersona('sam', refDate);

    expect(sam.transactions.length).toBeGreaterThanOrEqual(90);
    expect(sam.priceHikes).toHaveLength(1);
    expect(sam.whatIfItems).toHaveLength(4);
    expect(sam.recurringRules.some((r) => r.cadence === 'quarterly')).toBe(true);
    expect(sam.transactions.every((t) => t.date <= refDate)).toBe(true);
  });

  it('generates downloadable CSV and OFX statements with overlap + new rows', () => {
    const csv = generateSampleCsv('alex', refDate, 'overlap');
    expect(csv.fileName).toBe('tideline-alex-overlap-statement.csv');
    expect(csv.content.startsWith('Date,Description,Amount,Category\n')).toBe(true);
    expect(csv.overlapCount).toBeGreaterThan(15);
    expect(csv.newCount).toBe(3);

    const ofx = generateSampleOfx('sam', refDate, 'overlap');
    expect(ofx.fileName).toBe('tideline-sam-overlap-statement.ofx');
    expect(ofx.content).toContain('<OFX>');
    expect(ofx.content).toContain('<STMTTRN>');
    expect(ofx.overlapCount).toBeGreaterThan(10);
    expect(ofx.newCount).toBe(3);
  });
});
