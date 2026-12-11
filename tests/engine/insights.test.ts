import { describe, expect, it } from 'vitest';
import {
  buildMonthlyCalendarGrid,
  computeFinancialInsights,
  runProjection,
  shiftRuleDate,
  summarizeWeekAhead,
} from '../../src/engine';
import { getSamplePersona } from '../../src/data/samples';
import type { FullAppState } from '../../src/types/domain';

describe('src/engine — computeFinancialInsights & Smart Nudges', () => {
  it('computes multi-account liquid cash, APY interest, emergency runway, and category breakdown', () => {
    const state: FullAppState = {
      settings: {
        startingBalance: 3000,
        balanceAsOfDate: '2026-06-01',
        safetyBuffer: 1000,
        horizonDays: 90,
        currency: 'USD',
        activePersona: null,
        theme: 'light',
        weeklyVariableSpend: 150, // monthly = 150 * 52 / 12 = 650
      },
      accounts: [
        { id: 'chk', name: 'Primary Checking', type: 'checking', balance: 3000, isPrimary: true },
        { id: 'sav', name: 'HYSA', type: 'savings', balance: 6000, apy: 4.5 },
        { id: 'cc', name: 'Visa', type: 'credit', balance: 2000, apr: 22.0, creditLimit: 8000 },
      ],
      transactions: [
        {
          id: 'tx1',
          date: '2026-05-01',
          amount: -1800,
          rawDescription: 'RENT',
          merchant: 'Parkview Apts',
          category: 'Housing',
          accountId: 'chk',
          fingerprint: 'f1',
          source: 'import',
        },
        {
          id: 'tx2',
          date: '2026-05-10',
          amount: -600,
          rawDescription: 'TRADER JOES',
          merchant: "Trader Joe's",
          category: 'Groceries',
          accountId: 'chk',
          fingerprint: 'f2',
          source: 'import',
        },
      ],
      recurringRules: [
        {
          id: 'r-pay',
          merchant: 'Employer',
          category: 'Income',
          amount: 4000,
          cadence: 'monthly',
          nextDate: '2026-06-05',
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
        {
          id: 'r-rent',
          merchant: 'Parkview Apts',
          category: 'Housing',
          amount: -1800,
          cadence: 'monthly',
          nextDate: '2026-06-01',
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
      ],
      whatIfItems: [],
      priceHikes: [],
    };

    const sim = runProjection({
      settings: state.settings,
      recurringRules: state.recurringRules,
      whatIfItems: state.whatIfItems,
    });
    const insights = computeFinancialInsights(state, sim);

    expect(insights.totalChecking).toBe(3000);
    expect(insights.totalSavings).toBe(6000);
    expect(insights.totalCreditDebt).toBe(2000);
    expect(insights.netLiquidCash).toBe(7000); // 3000 + 6000 - 2000
    expect(insights.projectedAnnualSavingsInterest).toBe(270); // 6000 * 4.5%
    expect(insights.monthlyIncome).toBe(4000);
    expect(insights.monthlyFixedBills).toBe(1800);
    expect(insights.monthlyVariableBurn).toBe(650);
    expect(insights.monthlyTotalOutflow).toBe(2450);
    expect(insights.monthlyNetCashFlow).toBe(1550);
    // Runway: (3000 + 6000) / 2450 = 3.67 -> 3.7 months
    expect(insights.emergencyRunwayMonths).toBe(3.7);

    // Category breakdown
    expect(insights.categoryBreakdown).toHaveLength(2);
    expect(insights.categoryBreakdown[0]).toEqual({
      category: 'Housing',
      total90d: 1800,
      monthlyAverage: 600,
      sharePercent: 75,
      isFixed: true,
    });
    expect(insights.categoryBreakdown[1]).toEqual({
      category: 'Groceries',
      total90d: 600,
      monthlyAverage: 200,
      sharePercent: 25,
      isFixed: false,
    });

    // High-APR Visa (>15% APR, no active debt_payoff what-if) emits opportunity nudge
    expect(insights.smartNudges.some((n) => n.severity === 'opportunity')).toBe(true);
  });

  it('synthesizes primary checking and returns null runway when outflow is zero', () => {
    const emptyState: FullAppState = {
      settings: {
        startingBalance: 1500,
        balanceAsOfDate: '2026-06-01',
        safetyBuffer: 500,
        horizonDays: 90,
        currency: 'USD',
        activePersona: null,
        theme: 'light',
      },
      transactions: [],
      recurringRules: [],
      whatIfItems: [],
      priceHikes: [],
    };
    const sim = runProjection({
      settings: emptyState.settings,
      recurringRules: [],
      whatIfItems: [],
    });
    const insights = computeFinancialInsights(emptyState, sim);
    expect(insights.totalChecking).toBe(1500);
    expect(insights.totalSavings).toBe(0);
    expect(insights.netLiquidCash).toBe(1500);
    expect(insights.emergencyRunwayMonths).toBeNull();
  });

  it('auto-solves a cash crunch with the smallest bill shift and suggests a savings bridge transfer', () => {
    const state: FullAppState = {
      settings: {
        startingBalance: 2000,
        balanceAsOfDate: '2026-05-28',
        safetyBuffer: 750,
        horizonDays: 90,
        currency: 'USD',
        activePersona: null,
        theme: 'light',
        weeklyVariableSpend: 0,
      },
      accounts: [
        { id: 'chk-1', name: 'Primary Checking', type: 'checking', balance: 2000, isPrimary: true },
        { id: 'sav-1', name: 'High-Yield Savings', type: 'savings', balance: 5000, apy: 4.25 },
      ],
      transactions: [],
      recurringRules: [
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
        {
          id: 'r-pay',
          merchant: 'Acme Payroll',
          category: 'Income',
          amount: 2350,
          cadence: 'biweekly',
          nextDate: '2026-06-05',
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
      ],
      whatIfItems: [],
      priceHikes: [],
    };

    const sim = runProjection({
      settings: state.settings,
      recurringRules: state.recurringRules,
      whatIfItems: state.whatIfItems,
    });

    // Jun 1 balance = 150 (< 750 buffer) for 4 days until Jun 5 payday -> shortfall = 600
    expect(sim.summary.crunchDayCount).toBe(4);
    expect(sim.summary.firstCrunchDate).toBe('2026-06-01');

    const insights = computeFinancialInsights(state, sim);

    // 1. Critical bill-shift nudge picks smallest shift (+4 days -> Jun 5 payday!) to clear all 4 crunch days
    const shiftNudge = insights.smartNudges.find((n) => n.action?.type === 'shift_rule');
    expect(shiftNudge).toBeDefined();
    expect(shiftNudge!.severity).toBe('critical');
    expect(shiftNudge!.action).toEqual({
      type: 'shift_rule',
      ruleId: 'r-rent',
      deltaDays: 4,
      label: 'Shift Riverside Apts +4d',
    });

    // Verify applying that exact shift actually resolves the crunch!
    const afterShiftSim = runProjection({
      settings: state.settings,
      recurringRules: state.recurringRules.map((r) =>
        r.id === 'r-rent' ? shiftRuleDate(r, 4) : r,
      ),
      whatIfItems: state.whatIfItems,
    });
    expect(afterShiftSim.summary.crunchDayCount).toBe(0);

    // 2. Warning savings bridge nudge suggests $600 transfer from High-Yield Savings
    const bridgeNudge = insights.smartNudges.find((n) => n.action?.type === 'transfer_savings');
    expect(bridgeNudge).toBeDefined();
    expect(bridgeNudge!.severity).toBe('warning');
    expect(bridgeNudge!.action).toEqual({
      type: 'transfer_savings',
      amount: 600,
      date: '2026-06-01',
      fromAccountId: 'sav-1',
      label: 'Add $600 Savings Transfer',
    });
  });

  it('produces rich accounts, price-hike nudge, and disabled debt opportunity nudge on Alex & Sam personas', () => {
    const refDate = '2026-05-24';

    const alex = getSamplePersona('alex', refDate);
    expect(alex.accounts).toHaveLength(3);
    const alexSim = runProjection({
      settings: alex.settings,
      recurringRules: alex.recurringRules,
      whatIfItems: alex.whatIfItems,
    });
    const alexInsights = computeFinancialInsights(alex, alexSim);
    expect(alexInsights.totalChecking).toBe(2080);
    expect(alexInsights.totalSavings).toBe(4850);
    expect(alexInsights.totalCreditDebt).toBe(4200);
    expect(alexInsights.netLiquidCash).toBe(2730);
    expect(alexInsights.projectedAnnualSavingsInterest).toBe(206.13);
    expect(alexInsights.smartNudges.some((n) => n.action?.type === 'open_tab')).toBe(true);
    expect(alexInsights.categoryBreakdown.length).toBeGreaterThanOrEqual(4);

    const sam = getSamplePersona('sam', refDate);
    expect(sam.accounts).toHaveLength(3);
    const samSim = runProjection({
      settings: sam.settings,
      recurringRules: sam.recurringRules,
      whatIfItems: sam.whatIfItems,
    });
    const samInsights = computeFinancialInsights(sam, samSim);
    expect(samInsights.totalChecking).toBe(6450);
    expect(samInsights.totalSavings).toBe(8200);
    expect(samInsights.totalCreditDebt).toBe(1650);
    // Sam's Business Amex debt_payoff is disabled -> emits toggle_what_if opportunity nudge
    const debtNudge = samInsights.smartNudges.find(
      (n) => n.action?.type === 'toggle_what_if',
    );
    expect(debtNudge).toBeDefined();
    expect(debtNudge!.action).toMatchObject({
      type: 'toggle_what_if',
      whatIfId: 'whatif-sam-amex',
    });
  });
});

describe('src/engine — buildMonthlyCalendarGrid', () => {
  it('always builds a 42-cell Sunday-Saturday grid with accurate leap-year boundaries and monthly totals', () => {
    const sim = runProjection({
      settings: {
        startingBalance: 2000,
        balanceAsOfDate: '2028-02-01', // Leap year Feb 2028 (29 days, starts on Tuesday!)
        safetyBuffer: 800,
        horizonDays: 90,
        currency: 'USD',
        activePersona: null,
        theme: 'light',
        weeklyVariableSpend: 0,
      },
      recurringRules: [
        {
          id: 'r-rent',
          merchant: 'Rent',
          category: 'Housing',
          amount: -1500,
          cadence: 'monthly',
          nextDate: '2028-02-05',
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
        {
          id: 'r-pay',
          merchant: 'Payroll',
          category: 'Income',
          amount: 2500,
          cadence: 'monthly',
          nextDate: '2028-02-10',
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
      ],
      whatIfItems: [],
    });

    const febGrid = buildMonthlyCalendarGrid(sim, 2028, 1); // month 1 = February
    expect(febGrid.year).toBe(2028);
    expect(febGrid.month).toBe(1);
    expect(febGrid.label).toBe('February 2028');
    expect(febGrid.cells).toHaveLength(42);

    // Feb 1, 2028 is a Tuesday -> cells[0] = Sun Jan 30, cells[1] = Mon Jan 31, cells[2] = Tue Feb 1
    expect(febGrid.cells[0]).toMatchObject({ date: '2028-01-30', dayOfMonth: 30, inMonth: false, point: null });
    expect(febGrid.cells[1]).toMatchObject({ date: '2028-01-31', dayOfMonth: 31, inMonth: false, point: null });
    expect(febGrid.cells[2]).toMatchObject({ date: '2028-02-01', dayOfMonth: 1, inMonth: true });
    expect(febGrid.cells[2].point?.scenarioBalance).toBe(2000);

    // Leap day Feb 29 is inMonth!
    const leapCell = febGrid.cells.find((c) => c.date === '2028-02-29');
    expect(leapCell).toBeDefined();
    expect(leapCell!.inMonth).toBe(true);
    expect(leapCell!.dayOfMonth).toBe(29);

    // Exact in-month cell count for Feb 2028 = 29
    expect(febGrid.cells.filter((c) => c.inMonth)).toHaveLength(29);

    // Monthly totals: $2,500 inflows, $1,500 outflows, 5 crunch days (Feb 5, 6, 7, 8, 9 at $500 < $800)
    expect(febGrid.monthInflows).toBe(2500);
    expect(febGrid.monthOutflows).toBe(1500);
    expect(febGrid.crunchDaysInMonth).toBe(5);
  });

  it('normalizes out-of-range months cleanly (e.g., month 12 -> January next year)', () => {
    const sim = runProjection({
      settings: {
        startingBalance: 1000,
        balanceAsOfDate: '2026-12-15',
        safetyBuffer: 300,
        horizonDays: 90,
        currency: 'USD',
        activePersona: null,
        theme: 'light',
      },
      recurringRules: [],
      whatIfItems: [],
    });

    const jan2027 = buildMonthlyCalendarGrid(sim, 2026, 12);
    expect(jan2027.year).toBe(2027);
    expect(jan2027.month).toBe(0);
    expect(jan2027.label).toBe('January 2027');
    expect(jan2027.cells).toHaveLength(42);
    expect(jan2027.cells.filter((c) => c.inMonth)).toHaveLength(31);
  });
});

describe('src/engine — summarizeWeekAhead', () => {
  it('summarizes bills due in 7d, tight days, safeToSpendToday, and payday within 7d', () => {
    const sim = runProjection({
      settings: {
        startingBalance: 2000,
        balanceAsOfDate: '2026-06-01',
        safetyBuffer: 700,
        horizonDays: 90,
        currency: 'USD',
        activePersona: null,
        theme: 'light',
        weeklyVariableSpend: 0,
      },
      recurringRules: [
        {
          id: 'r-rent',
          merchant: 'Riverside Apts',
          category: 'Housing',
          amount: -1500,
          cadence: 'monthly',
          nextDate: '2026-06-02', // dayIndex 1 -> balance drops to 500 (< 700 buffer!)
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
        {
          id: 'r-sub',
          merchant: 'Streaming Plus',
          category: 'Subscriptions',
          amount: -19.99,
          cadence: 'monthly',
          nextDate: '2026-06-04', // dayIndex 3
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
        {
          id: 'r-pay',
          merchant: 'Acme Payroll',
          category: 'Income',
          amount: 2350,
          cadence: 'biweekly',
          nextDate: '2026-06-05', // dayIndex 4 -> recovers above buffer!
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
        {
          id: 'r-later',
          merchant: 'Electric Co',
          category: 'Utilities',
          amount: -120,
          cadence: 'monthly',
          nextDate: '2026-06-09', // dayIndex 8 (outside 7d window!)
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
      ],
      whatIfItems: [],
    });

    const digest = summarizeWeekAhead(sim);
    expect(digest.billsDueCount).toBe(2);
    expect(digest.billsDueTotal).toBe(1519.99);
    expect(digest.tightDaysThisWeek).toBe(3); // Jun 2, Jun 3, Jun 4
    expect(digest.safeToSpendToday).toBe(0);
    expect(digest.nextPayday).toEqual({
      title: 'Acme Payroll',
      date: '2026-06-05',
      amount: 2350,
    });
  });

  it('falls back to days 7..13 for nextPayday when no payday occurs in first 7 days', () => {
    const sim = runProjection({
      settings: {
        startingBalance: 3000,
        balanceAsOfDate: '2026-06-01',
        safetyBuffer: 500,
        horizonDays: 90,
        currency: 'USD',
        activePersona: null,
        theme: 'light',
        weeklyVariableSpend: 0,
      },
      recurringRules: [
        {
          id: 'r-pay',
          merchant: 'Biweekly Salary',
          category: 'Income',
          amount: 2400,
          cadence: 'biweekly',
          nextDate: '2026-06-12', // dayIndex 11 (in 7..13 fallback!)
          active: true,
          confidence: 0.99,
          isAutoDetected: true,
        },
      ],
      whatIfItems: [],
    });

    const digest = summarizeWeekAhead(sim);
    expect(digest.billsDueCount).toBe(0);
    expect(digest.billsDueTotal).toBe(0);
    expect(digest.tightDaysThisWeek).toBe(0);
    expect(digest.safeToSpendToday).toBe(2500);
    expect(digest.nextPayday).toEqual({
      title: 'Biweekly Salary',
      date: '2026-06-12',
      amount: 2400,
    });

    // No inflow within 14 days -> nextPayday is null
    const noPaySim = runProjection({
      settings: {
        startingBalance: 1000,
        balanceAsOfDate: '2026-06-01',
        safetyBuffer: 200,
        horizonDays: 90,
        currency: 'USD',
        activePersona: null,
        theme: 'light',
      },
      recurringRules: [],
      whatIfItems: [],
    });
    expect(summarizeWeekAhead(noPaySim).nextPayday).toBeNull();
  });
});
