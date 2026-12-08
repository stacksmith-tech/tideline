/**
 * Saved Plan comparison projection runner.
 */

import type { PlanComparisonResult, SavedPlan } from '../types/domain';
import type { ProjectionInput } from '../types/contracts';
import { runProjection } from './projection';

/**
 * Runs a cash-flow projection with ONLY the What-If items enabled in `plan`,
 * applying any per-item `amountOverrides` and optional `weeklyVariableSpend`.
 */
export function runPlanProjection(
  input: ProjectionInput,
  plan: SavedPlan,
): PlanComparisonResult {
  const enabledSet = new Set(plan.enabledWhatIfIds);

  const planWhatIfItems = input.whatIfItems.map((item) => {
    const enabled = enabledSet.has(item.id);
    const hasOverride =
      plan.amountOverrides !== undefined &&
      Object.prototype.hasOwnProperty.call(plan.amountOverrides, item.id);
    const overrideAmount = hasOverride ? plan.amountOverrides![item.id] : undefined;

    return {
      ...item,
      enabled,
      amount:
        overrideAmount !== undefined && Number.isFinite(overrideAmount)
          ? overrideAmount
          : item.amount,
    };
  });

  const planSettings =
    plan.weeklyVariableSpend !== undefined &&
    Number.isFinite(plan.weeklyVariableSpend)
      ? {
          ...input.settings,
          weeklyVariableSpend: Math.max(0, plan.weeklyVariableSpend),
        }
      : input.settings;

  const result = runProjection({
    ...input,
    settings: planSettings,
    whatIfItems: planWhatIfItems,
  });

  return {
    plan,
    result,
  };
}
