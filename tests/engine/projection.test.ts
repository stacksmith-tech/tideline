import { describe, expect, it } from 'vitest';
import {
  computeDebtPayoff,
  runProjection,
  shiftRuleDate,
} from '../../src/engine';
import { getSamplePersona } from '../../src/data/samples';
import type { AppSettings, RecurringRule, WhatIfItem } from '../../src/types/domain';

describe('src/engine — computeDebtPayoff', () => {
  it('computes exact monthly amortization for Alex 24.9% Visa', () => {
    const visa: WhatIfItem = {
      id: 'visa-1',
      title: 'Pay Off 24.9% APR Visa',
      type: 'debt_payoff',
      enabled: true,
      amount: 200,
      startDate: '2026-06-01',
      debtBalance: 4200,
      debtApr: 24.9,
      debtMinPayment: 135,
    };

    const summary = computeDebtPayoff(visa);
    expect(summary).not.toBeNull();
    expect(summary!.itemId).toBe('visa-1');
    // Baseline ($135/mo @ 24.9% on $4,200) takes 51 months; accelerated ($335/mo) takes 15 months
    expect(summary!.baselineMonthsToPayoff).toBe(51);
    expect(summary!.monthsToPayoff).toBe(15);
    expect(summary!.payoffDate).toBe('2027-09-01');
    expect(summary!.totalInterest).toBeGreaterThan(650);
    expect(summary!.totalInterest).toBeLessThan(800);
    expect(summary!.interestSaved).toBeGreaterThan(1800);
  });

  it('handles 0% APR cleanly and caps at 600 months when min payment does not cover interest', () => {
    const zeroApr: WhatIfItem = {
      id: 'zero-apr',
      title: '0% Promo Plan',
      type: 'debt_payoff',
      enabled: true,
      amount: 100,
      startDate: '2026-06-01',
      debtBalance: 1200,
      debtApr: 0,
      debtMinPayment: 100,
    };
    const zeroRes = computeDebtPayoff(zeroApr);
    expect(zeroRes).toEqual({
      itemId: 'zero-apr',
      monthsToPayoff: 6,
      baselineMonthsToPayoff: 12,
      interestSaved: 0,
      totalInterest: 0,
      payoffDate: '2026-12-01',
    });

    const negAmort: WhatIfItem = {
      id: 'neg-amort',
      title: 'Underwater Card',
      type: 'debt_payoff',
      enabled: true,
      amount: 300,
      startDate: '2026-06-01',
      debtBalance: 10000,
      debtApr: 24,
      debtMinPayment: 150, // $200/mo interest > $150 min
    };
    const negRes = computeDebtPayoff(negAmort);
    expect(negRes).not.toBeNull();
    expect(negRes!.baselineMonthsToPayoff).toBe(600);
    expect(negRes!.monthsToPayoff).toBeLessThan(35);
    expect(Number.isFinite(negRes!.interestSaved)).toBe(true);
  });

  it('returns null for non-debt items or invalid parameters', () => {
    expect(
      computeDebtPayoff({
        id: 'x',
        title: 'Trip',
        type: 'one_time',
        enabled: true,
        amount: -500,
        startDate: '2026-06-01',
      }),
    ).toBeNull();

    expect(
      computeDebtPayoff({
        id: 'x',
        title: 'Zero balance',
        type: 'debt_payoff',
        enabled: true,
        amount: 100,
        startDate: '2026-06-01',
        debtBalance: 0,
        debtApr: 20,
        debtMinPayment: 50,
      }),
    ).toBeNull();
  });
});

describe('src/engine — shiftRuleDate & runProjection', () => {
  const baseSettings: AppSettings = {
    startingBalance: 2000,
    balanceAsOfDate: '2026-05-24',
    safetyBuffer: 750,
    horizonDays: 90,
    currency: 'USD',
    activePersona: null,
    theme: 'light',
  };

  it('shiftRuleDate is pure, accumulates shifts, and clamps to [-30, +30]', () => {
    const rule: RecurringRule = {
      id: 'r1',
      merchant: 'Rent',
      category: 'Housing',
      amount: -1850,
      cadence: 'monthly',
      nextDate: '2026-06-01',
      active: true,
      confidence: 0.99,
      isAutoDetected: true,
      dayShiftOverride: 0,
    };

    const shifted = shiftRuleDate(rule, 5);
    expect(rule.dayShiftOverride).toBe(0);
    expect(shifted.dayShiftOverride).toBe(5);

    const clampedHigh = shiftRuleDate(shifted, 50);
    expect(clampedHigh.dayShiftOverride).toBe(30);

    const clampedLow = shiftRuleDate(rule, -99);
    expect(clampedLow.dayShiftOverride).toBe(-30);
  });

  it('detects cash crunch and overdraft accurately, and drag-rescheduling rent resolves the crunch', () => {
    const rent: RecurringRule = {
      id: 'r-rent',
      merchant: 'Riverside Apts',
      category: 'Housing',
      amount: -1850,
      cadence: 'monthly',
      nextDate: '2026-06-01',
      active: true,
      confidence: 0.99,
      isAutoDetected: true,
      dayShiftOverride: 0,
    };
    const payroll: RecurringRule = {
      id: 'r-pay',
      merchant: 'Acme Payroll',
      category: 'Income',
      amount: 2350,
      cadence: 'biweekly',
      nextDate: '2026-06-05',
      active: true,
      confidence: 0.99,
      isAutoDetected: true,
      dayShiftOverride: 0,
    };

    const crunchSim = runProjection({
      settings: baseSettings,
      recurringRules: [rent, payroll],
      whatIfItems: [
        {
          id: 'w-trip',
          title: 'Emergency Car Repair',
          type: 'one_time',
          enabled: true,
          amount: -400,
          startDate: '2026-05-28',
        },
      ],
    });

    expect(crunchSim.points).toHaveLength(91);
    expect(crunchSim.points[0].date).toBe('2026-05-24');
    expect(crunchSim.points[90].date).toBe('2026-08-22');

    // On 2026-06-01: baseline = 2000 - 1850 = 150 (< 750 buffer -> baseline crunch!)
    // scenario = 2000 - 400 - 1850 = -250 (< 0 -> overdraft!)
    const jun1 = crunchSim.points.find((p) => p.date === '2026-06-01')!;
    expect(jun1.baselineBalance).toBe(150);
    expect(jun1.scenarioBalance).toBe(-250);
    expect(jun1.delta).toBe(-400);
    expect(jun1.isBaselineCrunch).toBe(true);
    expect(jun1.isCrunch).toBe(true);
    expect(jun1.isOverdraft).toBe(true);
    expect(crunchSim.summary.firstCrunchDate).toBe('2026-06-01');
    expect(crunchSim.summary.firstOverdraftDate).toBe('2026-06-01');
    expect(crunchSim.summary.crunchDayCount).toBe(4); // Jun 1, 2, 3, 4 (payday on Jun 5 recovers!)
    expect(crunchSim.summary.netScenarioImpact).toBe(-400);

    // Drag rent +5 days to 2026-06-06 (after payday on 2026-06-05): crunch & overdraft disappear!
    const shiftedRent = shiftRuleDate(rent, 5);
    const resolvedSim = runProjection({
      settings: baseSettings,
      recurringRules: [shiftedRent, payroll],
      whatIfItems: [
        {
          id: 'w-trip',
          title: 'Emergency Car Repair',
          type: 'one_time',
          enabled: true,
          amount: -400,
          startDate: '2026-05-28',
        },
      ],
    });

    expect(resolvedSim.summary.firstCrunchDate).toBeNull();
    expect(resolvedSim.summary.firstOverdraftDate).toBeNull();
    expect(resolvedSim.summary.crunchDayCount).toBe(0);
  });

  it('stops debt extra payments upon payoff and credits back freed minimum payments within horizon', () => {
    const shortDebt: WhatIfItem = {
      id: 'debt-short',
      title: 'Small Card Payoff',
      type: 'debt_payoff',
      enabled: true,
      amount: 200,
      startDate: '2026-06-01',
      debtBalance: 600,
      debtApr: 0,
      debtMinPayment: 100, // baseline: 6 months; accelerated ($300/mo): 2 months!
    };

    const sim = runProjection({
      settings: {
        ...baseSettings,
        startingBalance: 5000,
        horizonDays: 180,
      },
      recurringRules: [],
      whatIfItems: [shortDebt],
    });

    expect(sim.points).toHaveLength(181);
    expect(sim.summary.debtSummaries).toHaveLength(1);
    expect(sim.summary.debtSummaries[0].monthsToPayoff).toBe(2);
    expect(sim.summary.debtSummaries[0].baselineMonthsToPayoff).toBe(6);
    expect(sim.summary.debtSummaries[0].payoffDate).toBe('2026-08-01');

    // Jun 1 (-200), Jul 1 (-200) -> extra payments stop!
    // Aug 1 (+100), Sep 1 (+100), Oct 1 (+100), Nov 1 (+100) -> 4 freed min payments!
    const jun1 = sim.points.find((p) => p.date === '2026-06-01')!;
    const jul1 = sim.points.find((p) => p.date === '2026-07-01')!;
    const aug1 = sim.points.find((p) => p.date === '2026-08-01')!;
    const nov1 = sim.points.find((p) => p.date === '2026-11-01')!;

    expect(jun1.delta).toBe(-200);
    expect(jul1.delta).toBe(-400);
    expect(aug1.delta).toBe(-300);
    expect(nov1.delta).toBe(0); // -400 extra + 4*100 freed min = net $0 by month 6!
  });

  it('respects recurring/income_change endDate, ignores disabled items, and avoids float drift over 365 days', () => {
    const recurringSub: RecurringRule = {
      id: 'r-sub',
      merchant: 'Streaming Plus',
      category: 'Subscriptions',
      amount: -19.99,
      cadence: 'monthly',
      nextDate: '2026-06-01',
      active: true,
      confidence: 0.98,
      isAutoDetected: true,
    };
    const inactiveRule: RecurringRule = {
      ...recurringSub,
      id: 'r-inactive',
      active: false,
      amount: -999,
    };
    const tempIncome: WhatIfItem = {
      id: 'w-inc',
      title: 'Summer Consulting',
      type: 'income_change',
      enabled: true,
      amount: 500.1,
      cadence: 'monthly',
      startDate: '2026-06-01',
      endDate: '2026-08-01', // 3 occurrences: Jun 1, Jul 1, Aug 1
    };
    const disabledItem: WhatIfItem = {
      id: 'w-off',
      title: 'Disabled Expense',
      type: 'one_time',
      enabled: false,
      amount: -5000,
      startDate: '2026-06-15',
    };

    const sim = runProjection({
      settings: {
        ...baseSettings,
        startingBalance: 1000,
        horizonDays: 365,
      },
      recurringRules: [recurringSub, inactiveRule],
      whatIfItems: [tempIncome, disabledItem],
    });

    expect(sim.points).toHaveLength(366);
    // 12 monthly charges of -19.99 = -239.88 -> 1000 - 239.88 = 760.12 exact
    expect(sim.summary.endBaselineBalance).toBe(760.12);
    // +3 * 500.10 = +1500.30 exact
    expect(sim.summary.netScenarioImpact).toBe(1500.3);
    expect(sim.summary.endScenarioBalance).toBe(2260.42);
  });

  it('runs cleanly on Alex and Sam sample personas with realistic crunch & debt summaries', () => {
    const refDate = '2026-05-24';
    const alex = getSamplePersona('alex', refDate);
    const alexSim = runProjection({
      settings: alex.settings,
      recurringRules: alex.recurringRules,
      whatIfItems: alex.whatIfItems,
    });

    expect(alexSim.points).toHaveLength(91);
    expect(alexSim.summary.debtSummaries).toHaveLength(1);
    expect(alexSim.summary.firstCrunchDate).not.toBeNull();
    expect(alexSim.summary.baselineMinBalance).toBeLessThan(alex.settings.safetyBuffer);

    const sam = getSamplePersona('sam', refDate);
    const samSim = runProjection({
      settings: sam.settings,
      recurringRules: sam.recurringRules,
      whatIfItems: sam.whatIfItems,
    });

    expect(samSim.points).toHaveLength(91);
    expect(samSim.summary.debtSummaries).toHaveLength(0); // Amex debt what-if is disabled by default
    expect(samSim.summary.netScenarioImpact).toBeLessThan(0); // M4 laptop + tax reserve
  });

  it('handles negative dayShiftOverride pulling a post-horizon event into window and sets draggable flags', () => {
    const endBill: RecurringRule = {
      id: 'r-edge',
      merchant: 'Insurance Annual',
      category: 'General',
      amount: -300,
      cadence: 'annual',
      nextDate: '2026-08-25', // 3 days past 90-day horizon end (2026-08-22)
      active: true,
      confidence: 0.95,
      isAutoDetected: true,
      dayShiftOverride: -5, // shifts to 2026-08-20 (inside window!)
    };

    const sim = runProjection({
      settings: baseSettings,
      recurringRules: [endBill],
      whatIfItems: [
        {
          id: 'w-bonus',
          title: 'Bonus',
          type: 'one_time',
          enabled: true,
          amount: 500,
          startDate: '2026-08-20',
        },
      ],
    });

    const aug20 = sim.points.find((p) => p.date === '2026-08-20')!;
    expect(aug20.events).toHaveLength(2);
    const recEvt = aug20.events.find((e) => e.sourceType === 'recurring')!;
    const wiEvt = aug20.events.find((e) => e.sourceType === 'what_if')!;
    expect(recEvt.draggable).toBe(true);
    expect(recEvt.isWhatIf).toBe(false);
    expect(wiEvt.draggable).toBe(false);
    expect(wiEvt.isWhatIf).toBe(true);
    expect(aug20.baselineBalance).toBe(1700);
    expect(aug20.scenarioBalance).toBe(2200);
  });
});
