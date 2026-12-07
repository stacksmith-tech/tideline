/**
 * Placeholder stub for `src/engine/index.ts`.
 * Will be replaced by the `engine` worker with the full recurring detector,
 * price-hike detector, daily cash-flow projection engine, and debt payoff calculator.
 */

import type {
  DebtPayoffSummary,
  IsoDate,
  RecurringRule,
  SimulationResult,
  Transaction,
  WhatIfItem,
} from '../types/domain';
import type {
  EngineModuleContract,
  ProjectionInput,
  RecurringDetectionResult,
} from '../types/contracts';

export function detectRecurringAndHikes(
  _transactions: readonly Transaction[],
  _referenceDate?: IsoDate,
): RecurringDetectionResult {
  return { rules: [], priceHikes: [] };
}

export function computeDebtPayoff(
  item: WhatIfItem,
  startDate?: IsoDate,
): DebtPayoffSummary | null {
  if (item.type !== 'debt_payoff' || !item.debtBalance || item.debtBalance <= 0) {
    return null;
  }
  return {
    itemId: item.id,
    monthsToPayoff: 0,
    baselineMonthsToPayoff: 0,
    interestSaved: 0,
    totalInterest: 0,
    payoffDate: startDate ?? item.startDate,
  };
}

export function shiftRuleDate(
  rule: RecurringRule,
  deltaDays: number,
): RecurringRule {
  return {
    ...rule,
    dayShiftOverride: (rule.dayShiftOverride ?? 0) + deltaDays,
  };
}

export function runProjection(input: ProjectionInput): SimulationResult {
  const startDate = input.startDate ?? input.settings.balanceAsOfDate;
  const startBalance = input.settings.startingBalance;
  const safetyBuffer = input.settings.safetyBuffer;
  return {
    points: [
      {
        date: startDate,
        dayIndex: 0,
        baselineBalance: startBalance,
        scenarioBalance: startBalance,
        delta: 0,
        baselineInflows: 0,
        baselineOutflows: 0,
        scenarioInflows: 0,
        scenarioOutflows: 0,
        events: [],
        isCrunch: startBalance < safetyBuffer,
        isOverdraft: startBalance < 0,
        isBaselineCrunch: startBalance < safetyBuffer,
      },
    ],
    summary: {
      startBalance,
      safetyBuffer,
      horizonDays: input.settings.horizonDays,
      startDate,
      baselineMinBalance: startBalance,
      baselineMinDate: startDate,
      scenarioMinBalance: startBalance,
      scenarioMinDate: startDate,
      firstCrunchDate: startBalance < safetyBuffer ? startDate : null,
      firstOverdraftDate: startBalance < 0 ? startDate : null,
      crunchDayCount: startBalance < safetyBuffer ? 1 : 0,
      endBaselineBalance: startBalance,
      endScenarioBalance: startBalance,
      netScenarioImpact: 0,
      debtSummaries: [],
    },
  };
}

export const _engineContractCheck: EngineModuleContract = {
  detectRecurringAndHikes,
  runProjection,
  computeDebtPayoff,
  shiftRuleDate,
};
