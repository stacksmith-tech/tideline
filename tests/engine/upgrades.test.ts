import { describe, expect, it } from 'vitest';
import {
  checkAffordability,
  estimateWeeklyVariableSpend,
  generateCalendarIcs,
  runPlanProjection,
  runProjection,
} from '../../src/engine';
import { getSamplePersona } from '../../src/data/samples';
import type {
  AppSettings,
  RecurringRule,
  SavedPlan,
  Transaction,
  WhatIfItem,
} from '../../src/types/domain';

const baseSettings: AppSettings = {
  startingBalance: 2000,
  balanceAsOfDate: '2026-06-01',
  safetyBuffer: 500,
  horizonDays: 90,
  currency: 'USD',
  activePersona: null,
  theme: 'light',
};

describe('src/engine — Weekly Variable Burn & Safe-to-Spend Today', () => {
  it('deducts exact cumulative weekly variable burn over projected days with zero cent drift', () => {
    const sim = runProjection({
      settings: {
        ...baseSettings,
        startingBalance: 2000,
        safetyBuffer: 500,
        horizonDays: 90,
        weeklyVariableSpend: 165,
      },
      recurringRules: [],
      whatIfItems: [],
    });

    // Day 0 keeps exact starting balance (burn starts on dayIndex >= 1)
    expect(sim.points[0].baselineBalance).toBe(2000);
    expect(sim.points[0].baselineOutflows).toBe(0);

    // After exactly 7 projected days (dayIndex 7), burn must sum to EXACTLY $165.00
    expect(sim.points[7].baselineBalance).toBe(1835);
    expect(sim.points[7].scenarioBalance).toBe(1835);
    expect(sim.points[7].delta).toBe(0);

    // After exactly 28 days (4 weeks), burn must sum to EXACTLY $660.00
    expect(sim.points[28].baselineBalance).toBe(1340);

    // Summary exposes weeklyVariableSpend & exact safeToSpendToday
    expect(sim.summary.weeklyVariableSpend).toBe(165);
    expect(sim.summary.safeToSpendToday).toBe(
      Math.max(0, Math.round((sim.summary.scenarioMinBalance - 500) * 100) / 100),
    );
  });

  it('computes safeToSpendToday = 0 when scenario dips below safetyBuffer, and exact headroom when safe', () => {
    const safeSim = runProjection({
      settings: {
        ...baseSettings,
        startingBalance: 2500,
        safetyBuffer: 750,
        horizonDays: 90,
        weeklyVariableSpend: 0,
      },
      recurringRules: [
        {
          id: 'r-bill',
          merchant: 'Rent',
          category: 'Housing',
          amount: -1200,
          cadence: 'monthly',
          nextDate: '2026-06-05',
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
        {
          id: 'r-pay',
          merchant: 'Payroll',
          category: 'Income',
          amount: 1500,
          cadence: 'monthly',
          nextDate: '2026-06-10',
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
      ],
      whatIfItems: [],
    });

    // Min balance is 2500 - 1200 = 1300 on Jun 5; safety buffer 750 -> Safe to spend = 550
    expect(safeSim.summary.scenarioMinBalance).toBe(1300);
    expect(safeSim.summary.safeToSpendToday).toBe(550);

    const crunchSim = runProjection({
      settings: {
        ...baseSettings,
        startingBalance: 1000,
        safetyBuffer: 750,
        horizonDays: 90,
      },
      recurringRules: [
        {
          id: 'r-bill',
          merchant: 'Rent',
          category: 'Housing',
          amount: -800,
          cadence: 'monthly',
          nextDate: '2026-06-05',
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
      ],
      whatIfItems: [],
    });
    expect(crunchSim.summary.scenarioMinBalance).toBeLessThan(750);
    expect(crunchSim.summary.safeToSpendToday).toBe(0);
  });
});

describe('src/engine — estimateWeeklyVariableSpend', () => {
  it('excludes active recurring bills and >$1,500 one-off anomalies, and breaks down by category', () => {
    const txs: Transaction[] = [
      // Active recurring rent (must be excluded)
      {
        id: 't1',
        date: '2026-05-01',
        amount: -1850,
        rawDescription: 'RIVERSIDE APTS',
        merchant: 'Riverside Apts',
        category: 'Housing',
        accountId: 'a1',
        fingerprint: 'f1',
        source: 'import',
      },
      // Large one-off anomaly > $1,500 (must be excluded)
      {
        id: 't2',
        date: '2026-05-05',
        amount: -2400,
        rawDescription: 'CAMERA STORE PRO',
        merchant: 'Camera Store',
        category: 'Shopping',
        accountId: 'a1',
        fingerprint: 'f2',
        source: 'import',
      },
      // 4 weeks of variable groceries ($100/wk) + dining ($50/wk) = $600 over 28 days -> $150/wk
      {
        id: 't3',
        date: '2026-04-28',
        amount: -100,
        rawDescription: 'TRADER JOES',
        merchant: "Trader Joe's",
        category: 'Groceries',
        accountId: 'a1',
        fingerprint: 'f3',
        source: 'import',
      },
      {
        id: 't4',
        date: '2026-05-05',
        amount: -100,
        rawDescription: 'TRADER JOES',
        merchant: "Trader Joe's",
        category: 'Groceries',
        accountId: 'a1',
        fingerprint: 'f4',
        source: 'import',
      },
      {
        id: 't5',
        date: '2026-05-12',
        amount: -100,
        rawDescription: 'TRADER JOES',
        merchant: "Trader Joe's",
        category: 'Groceries',
        accountId: 'a1',
        fingerprint: 'f5',
        source: 'import',
      },
      {
        id: 't6',
        date: '2026-05-19',
        amount: -100,
        rawDescription: 'TRADER JOES',
        merchant: "Trader Joe's",
        category: 'Groceries',
        accountId: 'a1',
        fingerprint: 'f6',
        source: 'import',
      },
      {
        id: 't7',
        date: '2026-05-02',
        amount: -100,
        rawDescription: 'SWEETGREEN',
        merchant: 'Sweetgreen',
        category: 'Dining',
        accountId: 'a1',
        fingerprint: 'f7',
        source: 'import',
      },
      {
        id: 't8',
        date: '2026-05-25',
        amount: -100,
        rawDescription: 'SWEETGREEN',
        merchant: 'Sweetgreen',
        category: 'Dining',
        accountId: 'a1',
        fingerprint: 'f8',
        source: 'import',
      },
    ];

    const rules: RecurringRule[] = [
      {
        id: 'r-rent',
        merchant: 'Riverside Apts',
        category: 'Housing',
        amount: -1850,
        cadence: 'monthly',
        nextDate: '2026-06-01',
        active: true,
        confidence: 0.99,
        isAutoDetected: true,
      },
    ];

    const estimate = estimateWeeklyVariableSpend(txs, rules, '2026-05-25');
    expect(estimate.excludedRecurringCount).toBe(1);
    expect(estimate.sampleDays).toBe(28);
    expect(estimate.weeklyAverage).toBe(150);
    expect(estimate.monthlyAverage).toBe(650);
    expect(estimate.byCategory[0]).toEqual({ category: 'Groceries', weeklyAverage: 100 });
    expect(estimate.byCategory[1]).toEqual({ category: 'Dining', weeklyAverage: 50 });
  });

  it('estimates realistic variable spend on Alex & Sam sample personas', () => {
    const refDate = '2026-05-24';
    const alex = getSamplePersona('alex', refDate);
    const alexEst = estimateWeeklyVariableSpend(alex.transactions, alex.recurringRules, refDate);
    expect(alexEst.excludedRecurringCount).toBeGreaterThanOrEqual(20);
    expect(alexEst.weeklyAverage).toBeGreaterThanOrEqual(100);
    expect(alexEst.weeklyAverage).toBeLessThanOrEqual(260);
    expect(alexEst.weeklyAverage % 5).toBe(0);
    expect(alexEst.byCategory.some((c) => c.category === 'Groceries')).toBe(true);
    expect(alexEst.byCategory.some((c) => c.category === 'Dining')).toBe(true);
  });
});

describe('src/engine — checkAffordability ("Can I Afford This?")', () => {
  const rentAndPay: RecurringRule[] = [
    {
      id: 'r-rent',
      merchant: 'Rent',
      category: 'Housing',
      amount: -1500,
      cadence: 'monthly',
      nextDate: '2026-06-05',
      active: true,
      confidence: 0.99,
      isAutoDetected: true,
    },
    {
      id: 'r-pay',
      merchant: 'Payroll',
      category: 'Income',
      amount: 2200,
      cadence: 'biweekly',
      nextDate: '2026-06-10',
      active: true,
      confidence: 0.99,
      isAutoDetected: true,
    },
  ];

  it('returns canAffordOnTargetDate=true when headroom covers purchase', () => {
    // Starting 2500 -> Jun 5 drops to 1000 (>= 500 buffer, headroom = 500) -> Jun 10 jumps to 3200
    const res = checkAffordability(
      {
        settings: { ...baseSettings, startingBalance: 2500, safetyBuffer: 500 },
        recurringRules: rentAndPay,
        whatIfItems: [],
      },
      400,
      '2026-06-01',
    );

    expect(res.canAffordOnTargetDate).toBe(true);
    expect(res.minBalanceIfBoughtOnTarget).toBe(600);
    expect(res.minBalanceDate).toBe('2026-06-05');
    expect(res.shortfall).toBe(0);
    expect(res.earliestSafeDate).toBe('2026-06-01');
    expect(res.daysToWait).toBe(0);
  });

  it('finds exact earliestSafeDate and daysToWait when purchase must wait past a bill trough', () => {
    // Starting 2500 -> Jun 5 is 1000 -> Jun 10 is 3200 -> Jul 5 is 3900...
    // Buying $800 on Jun 1 would push Jun 5 to 200 (< 500 buffer, shortfall = 300).
    // Waiting until Jun 10 (payday!) keeps every day from Jun 10 onward >= 2400 >= 500!
    // Wait: even buying on Jun 6 (after rent already cleared on Jun 5): balance on Jun 6 is 1000,
    // buying $800 on Jun 6 drops Jun 6 to 200 (< 500). On Jun 10 balance is 3200, so Jun 10 - 800 = 2400 >= 500!
    const res = checkAffordability(
      {
        settings: { ...baseSettings, startingBalance: 2500, safetyBuffer: 500 },
        recurringRules: rentAndPay,
        whatIfItems: [],
      },
      800,
      '2026-06-01',
    );

    expect(res.canAffordOnTargetDate).toBe(false);
    expect(res.minBalanceIfBoughtOnTarget).toBe(200);
    expect(res.minBalanceDate).toBe('2026-06-05');
    expect(res.shortfall).toBe(300);
    expect(res.earliestSafeDate).toBe('2026-06-10');
    expect(res.daysToWait).toBe(9);
  });

  it('returns earliestSafeDate=null when purchase is never safe within the horizon', () => {
    const res = checkAffordability(
      {
        settings: { ...baseSettings, startingBalance: 1000, safetyBuffer: 500 },
        recurringRules: [],
        whatIfItems: [],
      },
      900,
      '2026-06-01',
    );

    expect(res.canAffordOnTargetDate).toBe(false);
    expect(res.shortfall).toBe(400);
    expect(res.earliestSafeDate).toBeNull();
    expect(res.daysToWait).toBeNull();
  });
});

describe('src/engine — runPlanProjection (Compare Saved Plans)', () => {
  it('enables only plan What-Ifs, applies amountOverrides & weeklyVariableSpend, and runs Alex seeded plans', () => {
    const refDate = '2026-05-24';
    const alex = getSamplePersona('alex', refDate);
    expect(alex.settings.weeklyVariableSpend).toBe(165);
    expect(alex.savedPlans).toHaveLength(2);

    const sam = getSamplePersona('sam', refDate);
    expect(sam.settings.weeklyVariableSpend).toBe(140);
    expect(sam.savedPlans).toHaveLength(2);

    const planA = alex.savedPlans![0];
    const planB = alex.savedPlans![1];

    const resA = runPlanProjection(
      {
        settings: alex.settings,
        recurringRules: alex.recurringRules,
        whatIfItems: alex.whatIfItems,
      },
      planA,
    );
    const resB = runPlanProjection(
      {
        settings: alex.settings,
        recurringRules: alex.recurringRules,
        whatIfItems: alex.whatIfItems,
      },
      planB,
    );

    // Plan A has ONLY Tokyo Trip (-1450) -> net impact is -1450
    expect(resA.result.summary.netScenarioImpact).toBe(-1450);
    expect(resA.result.summary.debtSummaries).toHaveLength(0);

    // Plan B has 1BR Upgrade (-450/mo) + Visa Payoff (-200/mo extra) -> has debt summary & larger negative impact
    expect(resB.result.summary.debtSummaries).toHaveLength(1);
    expect(resB.result.summary.netScenarioImpact).toBeLessThan(resA.result.summary.netScenarioImpact);

    // Custom override test
    const customPlan: SavedPlan = {
      id: 'plan-custom',
      name: 'Frugal Tokyo',
      color: '#10b981',
      enabledWhatIfIds: ['whatif-alex-tokyo'],
      amountOverrides: { 'whatif-alex-tokyo': -900 },
      weeklyVariableSpend: 100,
      createdAt: `${refDate}T00:00:00.000Z`,
    };
    const resCustom = runPlanProjection(
      {
        settings: alex.settings,
        recurringRules: alex.recurringRules,
        whatIfItems: alex.whatIfItems,
      },
      customPlan,
    );
    expect(resCustom.result.summary.netScenarioImpact).toBe(-900);
    expect(resCustom.result.summary.weeklyVariableSpend).toBe(100);
    expect(resCustom.result.summary.endScenarioBalance).toBeGreaterThan(
      resA.result.summary.endScenarioBalance,
    );
  });
});

describe('src/engine — generateCalendarIcs (RFC-5545 Export)', () => {
  it('generates valid CRLF VCALENDAR with bill VEVENTs, -P2D VALARM, and crunch/overdraft onset alerts', () => {
    const items: WhatIfItem[] = [
      {
        id: 'w-repair',
        title: 'Car Repair, Brakes; Pads',
        type: 'one_time',
        enabled: true,
        amount: -1100,
        startDate: '2026-06-03',
      },
    ];
    const sim = runProjection({
      settings: {
        ...baseSettings,
        startingBalance: 1000,
        safetyBuffer: 600,
        horizonDays: 90,
      },
      recurringRules: [
        {
          id: 'r-rent',
          merchant: 'Riverside Apts',
          category: 'Housing',
          amount: -500,
          cadence: 'monthly',
          nextDate: '2026-06-02',
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
        {
          id: 'r-pay',
          merchant: 'Acme Payroll',
          category: 'Income',
          amount: 2500,
          cadence: 'monthly',
          nextDate: '2026-06-10',
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
      ],
      whatIfItems: items,
    });

    const ics = generateCalendarIcs(sim, {
      includeBills: true,
      includeCrunchAlerts: true,
      calendarName: 'My TideLine, Forecast',
      maxDays: 30,
    });

    // Strict CRLF line endings
    expect(ics.includes('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '').includes('\n')).toBe(false);

    // Valid VCALENDAR wrapper & escaped name
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('VERSION:2.0\r\n');
    expect(ics).toContain('X-WR-CALNAME:My TideLine\\, Forecast\r\n');

    // Escaped bill summary, all-day DTSTART/DTEND, and -P2D VALARM
    expect(ics).toContain('SUMMARY:Car Repair\\, Brakes\\; Pads ($1\\,100.00)\r\n');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260602\r\n');
    expect(ics).toContain('DTEND;VALUE=DATE:20260603\r\n');
    expect(ics).toContain('TRIGGER:-P2D\r\n');

    // Inflows (Acme Payroll) must NOT be exported as bills
    expect(ics).not.toContain('Acme Payroll');

    // Both Cash Crunch onset (Jun 2: $500 < $600 buffer) and Overdraft onset (Jun 3: -$600 < $0)
    expect(ics).toContain('⚠️ TideLine Cash Crunch — Projected low');
    expect(ics).toContain('⚠️ TideLine Overdraft Alert — Projected low -$600.00');

    // Option toggles work independently
    const billsOnly = generateCalendarIcs(sim, {
      includeBills: true,
      includeCrunchAlerts: false,
      includeWeeklyCheckIn: false,
      maxDays: 30,
    });
    expect(billsOnly).toContain('Riverside Apts');
    expect(billsOnly).not.toContain('TideLine Cash Crunch');
    expect(billsOnly).not.toContain('TideLine Overdraft Alert');
    expect(billsOnly).not.toContain('RRULE:FREQ=WEEKLY;BYDAY=SU');
  });

  it('emits a recurring Sunday 2-Min Balance Check-In VEVENT by default with appUrl and VALARM', () => {
    // 2026-06-01 is a Monday -> next Sunday is 2026-06-07
    const sim = runProjection({
      settings: baseSettings,
      recurringRules: [],
      whatIfItems: [],
    });

    const ics = generateCalendarIcs(sim, {
      includeBills: false,
      includeCrunchAlerts: false,
      appUrl: 'https://tideline.app',
    });

    expect(ics.includes('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '').includes('\n')).toBe(false);
    expect(ics).toContain('UID:tideline-weekly-checkin@tideline.local\r\n');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260607\r\n');
    expect(ics).toContain('DTEND;VALUE=DATE:20260608\r\n');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=SU\r\n');
    expect(ics).toContain('SUMMARY:TideLine: 2-Min Balance Check-In\r\n');
    expect(ics).toContain('URL:https://tideline.app\r\n');
    expect(ics).toContain('Open TideLine: https://tideline.app');
    expect(ics).toContain('BEGIN:VALARM\r\n');

    // When startDate is already a Sunday (2026-06-07), starts on that same Sunday
    const sundaySim = runProjection({
      settings: { ...baseSettings, balanceAsOfDate: '2026-06-07' },
      recurringRules: [],
      whatIfItems: [],
    });
    const sundayIcs = generateCalendarIcs(sundaySim, {
      includeBills: false,
      includeCrunchAlerts: false,
    });
    expect(sundayIcs).toContain('DTSTART;VALUE=DATE:20260607\r\n');
  });
});
