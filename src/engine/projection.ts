/**
 * Day-by-day baseline vs. What-If cash-flow simulation engine and drag-reschedule helper.
 */

import type {
  DailyProjectionPoint,
  DebtPayoffSummary,
  IsoDate,
  RecurringRule,
  ScheduledEvent,
  SimulationResult,
  WhatIfItem,
} from '../types/domain';
import type { ProjectionInput } from '../types/contracts';
import {
  addDays,
  addMonthsClamped,
  roundCents,
  stepCadence,
} from './dates';
import { computeDebtPayoff } from './debt';

const MIN_DAY_SHIFT = -30;
const MAX_DAY_SHIFT = 30;

/**
 * Pure helper returning a new `RecurringRule` with `dayShiftOverride` incremented
 * by `deltaDays` and clamped to `[-30, +30]`.
 */
export function shiftRuleDate(
  rule: RecurringRule,
  deltaDays: number,
): RecurringRule {
  const current = rule.dayShiftOverride ?? 0;
  const clamped = Math.max(
    MIN_DAY_SHIFT,
    Math.min(MAX_DAY_SHIFT, Math.round(current + deltaDays)),
  );
  return {
    ...rule,
    dayShiftOverride: clamped,
  };
}

function expandRecurringRuleEvents(
  rule: RecurringRule,
  windowStart: IsoDate,
  windowEnd: IsoDate,
): ScheduledEvent[] {
  if (!rule.active || !rule.nextDate || rule.amount === 0) {
    return [];
  }

  const shift = Math.max(
    MIN_DAY_SHIFT,
    Math.min(MAX_DAY_SHIFT, Math.round(rule.dayShiftOverride ?? 0)),
  );
  const amount = roundCents(rule.amount);
  const events: ScheduledEvent[] = [];

  // Extend upper unshifted bound when shift < 0 so events just past windowEnd
  // that shift backwards into the window are captured.
  const maxUnshiftedEnd = shift < 0 ? addDays(windowEnd, -shift) : windowEnd;

  // Step backwards if rule.nextDate is after windowStart and positive shift?
  // No: rule.nextDate is the NEXT scheduled occurrence; step forward from step=0.
  for (let step = 0; step < 600; step++) {
    const unshiftedDate = stepCadence(rule.nextDate, rule.cadence, step);
    if (unshiftedDate > maxUnshiftedEnd) {
      break;
    }

    const shiftedDate = shift === 0 ? unshiftedDate : addDays(unshiftedDate, shift);
    if (shiftedDate < windowStart) {
      continue;
    }
    if (shiftedDate > windowEnd) {
      if (shift >= 0) break;
      continue;
    }

    events.push({
      id: `evt-${rule.id}-${shiftedDate}-${step}`,
      sourceId: rule.id,
      sourceType: 'recurring',
      title: rule.merchant,
      date: shiftedDate,
      amount,
      category: rule.category,
      isWhatIf: false,
      draggable: true,
    });
  }

  return events;
}

/**
 * Expands a single enabled `WhatIfItem` into scenario-only scheduled events.
 *
 * For `debt_payoff` items:
 * - Emits monthly extra payment outflows (`-item.amount`) on each monthly anniversary
 *   from `item.startDate` for `monthsToPayoff` payments (i.e. strictly before `payoffDate`).
 * - Once paid off (on and after `payoffDate`, up to `baselineMonthsToPayoff`), emits
 *   monthly freed minimum payment credits (`+item.debtMinPayment`) so paying off debt
 *   early accurately boosts post-payoff cash flow within the projection horizon.
 */
function expandWhatIfEvents(
  item: WhatIfItem,
  windowStart: IsoDate,
  windowEnd: IsoDate,
  debtSummary: DebtPayoffSummary | null,
): ScheduledEvent[] {
  if (!item.enabled || !item.startDate) {
    return [];
  }

  const events: ScheduledEvent[] = [];

  if (item.type === 'one_time') {
    const amount = roundCents(item.amount);
    if (amount !== 0 && item.startDate >= windowStart && item.startDate <= windowEnd) {
      events.push({
        id: `evt-${item.id}-${item.startDate}-0`,
        sourceId: item.id,
        sourceType: 'what_if',
        title: item.title,
        date: item.startDate,
        amount,
        category: amount > 0 ? 'Income' : 'What-If',
        isWhatIf: true,
        draggable: false,
      });
    }
    return events;
  }

  if (item.type === 'recurring' || item.type === 'income_change') {
    const amount = roundCents(item.amount);
    const cadence = item.cadence ?? 'monthly';
    if (amount === 0) return events;

    const effectiveEnd =
      item.endDate && item.endDate < windowEnd ? item.endDate : windowEnd;

    for (let step = 0; step < 600; step++) {
      const eventDate = stepCadence(item.startDate, cadence, step);
      if (eventDate > effectiveEnd) break;
      if (eventDate < windowStart) continue;

      events.push({
        id: `evt-${item.id}-${eventDate}-${step}`,
        sourceId: item.id,
        sourceType: 'what_if',
        title: item.title,
        date: eventDate,
        amount,
        category: item.type === 'income_change' ? 'Income' : 'What-If',
        isWhatIf: true,
        draggable: false,
      });
    }
    return events;
  }

  if (item.type === 'debt_payoff' && debtSummary) {
    const extraOutflow = -roundCents(Math.abs(item.amount));
    const freedMinInflow = roundCents(Math.abs(item.debtMinPayment ?? 0));

    // Phase 1: Extra monthly payments up to payoffDate (step 0 .. monthsToPayoff - 1)
    if (extraOutflow !== 0) {
      for (let step = 0; step < debtSummary.monthsToPayoff; step++) {
        const payDate = addMonthsClamped(item.startDate, step);
        if (payDate > windowEnd) break;
        if (payDate < windowStart) continue;

        events.push({
          id: `evt-${item.id}-extra-${payDate}-${step}`,
          sourceId: item.id,
          sourceType: 'what_if',
          title: `${item.title} (Extra Payment)`,
          date: payDate,
          amount: extraOutflow,
          category: 'Debt & Credit',
          isWhatIf: true,
          draggable: false,
        });
      }
    }

    // Phase 2: Freed minimum payment credited back after early payoff (while baseline would still be paying)
    if (
      freedMinInflow > 0 &&
      debtSummary.monthsToPayoff < debtSummary.baselineMonthsToPayoff
    ) {
      for (
        let step = debtSummary.monthsToPayoff;
        step < debtSummary.baselineMonthsToPayoff;
        step++
      ) {
        const creditDate = addMonthsClamped(item.startDate, step);
        if (creditDate > windowEnd) break;
        if (creditDate < windowStart) continue;

        events.push({
          id: `evt-${item.id}-freed-${creditDate}-${step}`,
          sourceId: item.id,
          sourceType: 'what_if',
          title: `${item.title} (Freed Min Payment)`,
          date: creditDate,
          amount: freedMinInflow,
          category: 'Debt & Credit',
          isWhatIf: true,
          draggable: false,
        });
      }
    }
  }

  return events;
}

/**
 * Runs a day-by-day baseline vs. What-If cash-flow simulation for `settings.horizonDays`
 * starting from `input.startDate ?? settings.balanceAsOfDate`.
 */
export function runProjection(input: ProjectionInput): SimulationResult {
  const { settings, recurringRules, whatIfItems } = input;
  const startDate = input.startDate ?? settings.balanceAsOfDate;
  const horizonDays = Math.max(1, Math.round(settings.horizonDays));
  const endDate = addDays(startDate, horizonDays);
  const startBalance = roundCents(settings.startingBalance);
  const safetyBuffer = roundCents(settings.safetyBuffer);
  const weeklyVariableSpend = Math.max(
    0,
    roundCents(
      Number.isFinite(settings.weeklyVariableSpend ?? 0)
        ? (settings.weeklyVariableSpend ?? 0)
        : 0,
    ),
  );

  // Index scheduled events by ISO date
  const baselineByDate = new Map<IsoDate, ScheduledEvent[]>();
  const whatIfByDate = new Map<IsoDate, ScheduledEvent[]>();

  const pushToMap = (map: Map<IsoDate, ScheduledEvent[]>, evt: ScheduledEvent) => {
    const existing = map.get(evt.date);
    if (existing) {
      existing.push(evt);
    } else {
      map.set(evt.date, [evt]);
    }
  };

  // 1. Expand active recurring rules (applied to both baseline & scenario)
  for (const rule of recurringRules) {
    const expanded = expandRecurringRuleEvents(rule, startDate, endDate);
    for (const evt of expanded) {
      pushToMap(baselineByDate, evt);
    }
  }

  // 2. Compute debt summaries & expand enabled What-If items (scenario only)
  const debtSummaries: DebtPayoffSummary[] = [];
  for (const item of whatIfItems) {
    if (!item.enabled) continue;

    let debtSummary: DebtPayoffSummary | null = null;
    if (item.type === 'debt_payoff') {
      debtSummary = computeDebtPayoff(item);
      if (debtSummary) {
        debtSummaries.push(debtSummary);
      }
    }

    const expanded = expandWhatIfEvents(item, startDate, endDate, debtSummary);
    for (const evt of expanded) {
      pushToMap(whatIfByDate, evt);
    }
  }

  // 3. Step day by day from dayIndex = 0 through horizonDays (inclusive)
  const points: DailyProjectionPoint[] = [];
  let runningBaseline = startBalance;
  let runningScenario = startBalance;

  let baselineMinBalance = Infinity;
  let baselineMinDate = startDate;
  let scenarioMinBalance = Infinity;
  let scenarioMinDate = startDate;
  let firstCrunchDate: IsoDate | null = null;
  let firstOverdraftDate: IsoDate | null = null;
  let crunchDayCount = 0;

  for (let dayIndex = 0; dayIndex <= horizonDays; dayIndex++) {
    const date = addDays(startDate, dayIndex);
    const dayBaselineEvents = baselineByDate.get(date) ?? [];
    const dayWhatIfEvents = whatIfByDate.get(date) ?? [];

    let baselineInflows = 0;
    let baselineOutflows = 0;
    for (const evt of dayBaselineEvents) {
      if (evt.amount >= 0) {
        baselineInflows += evt.amount;
      } else {
        baselineOutflows += Math.abs(evt.amount);
      }
    }

    let whatIfInflows = 0;
    let whatIfOutflows = 0;
    for (const evt of dayWhatIfEvents) {
      if (evt.amount >= 0) {
        whatIfInflows += evt.amount;
      } else {
        whatIfOutflows += Math.abs(evt.amount);
      }
    }

    // Smooth daily variable spending burn on projected days (dayIndex >= 1).
    // Uses cumulative cent rounding so every 7-day stretch sums to exact `weeklyVariableSpend`
    // with zero IEEE-754 drift, while leaving day 0 as exact starting balance + day 0 events.
    let dayVariableBurn = 0;
    if (weeklyVariableSpend > 0 && dayIndex >= 1) {
      const cumPrev = roundCents(((dayIndex - 1) * weeklyVariableSpend) / 7);
      const cumCurr = roundCents((dayIndex * weeklyVariableSpend) / 7);
      dayVariableBurn = roundCents(cumCurr - cumPrev);
    }

    baselineInflows = roundCents(baselineInflows);
    baselineOutflows = roundCents(baselineOutflows + dayVariableBurn);
    const scenarioInflows = roundCents(baselineInflows + whatIfInflows);
    const scenarioOutflows = roundCents(baselineOutflows + whatIfOutflows);

    runningBaseline = roundCents(runningBaseline + baselineInflows - baselineOutflows);
    runningScenario = roundCents(runningScenario + scenarioInflows - scenarioOutflows);

    const delta = roundCents(runningScenario - runningBaseline);
    const isCrunch = runningScenario < safetyBuffer;
    const isOverdraft = runningScenario < 0;
    const isBaselineCrunch = runningBaseline < safetyBuffer;

    if (runningBaseline < baselineMinBalance) {
      baselineMinBalance = runningBaseline;
      baselineMinDate = date;
    }
    if (runningScenario < scenarioMinBalance) {
      scenarioMinBalance = runningScenario;
      scenarioMinDate = date;
    }
    if (isCrunch) {
      crunchDayCount++;
      if (firstCrunchDate === null) {
        firstCrunchDate = date;
      }
    }
    if (isOverdraft && firstOverdraftDate === null) {
      firstOverdraftDate = date;
    }

    points.push({
      date,
      dayIndex,
      baselineBalance: runningBaseline,
      scenarioBalance: runningScenario,
      delta,
      baselineInflows,
      baselineOutflows,
      scenarioInflows,
      scenarioOutflows,
      events: [...dayBaselineEvents, ...dayWhatIfEvents],
      isCrunch,
      isOverdraft,
      isBaselineCrunch,
    });
  }

  const lastPoint = points[points.length - 1];
  const endBaselineBalance = lastPoint.baselineBalance;
  const endScenarioBalance = lastPoint.scenarioBalance;

  return {
    points,
    summary: {
      startBalance,
      safetyBuffer,
      horizonDays,
      startDate,
      baselineMinBalance,
      baselineMinDate,
      scenarioMinBalance,
      scenarioMinDate,
      firstCrunchDate,
      firstOverdraftDate,
      crunchDayCount,
      endBaselineBalance,
      endScenarioBalance,
      netScenarioImpact: roundCents(endScenarioBalance - endBaselineBalance),
      debtSummaries,
      safeToSpendToday: Math.max(0, roundCents(scenarioMinBalance - safetyBuffer)),
      weeklyVariableSpend,
    },
  };
}
