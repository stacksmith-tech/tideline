/**
 * "Can I Afford This?" purchase safety checker & earliest safe purchase date finder.
 */

import type { AffordabilityResult, IsoDate } from '../types/domain';
import type { ProjectionInput } from '../types/contracts';
import { diffDays, roundCents } from './dates';
import { runProjection } from './projection';

/**
 * Evaluates whether a one-time purchase of `amount` (positive magnitude) on
 * `targetDate` (defaulting to projection `startDate`) keeps every projected day
 * from `targetDate` onward at or above `settings.safetyBuffer`.
 *
 * If not safe on `targetDate`, scans forward across the remaining horizon to find
 * the exact earliest date where buying `amount` stays safely at or above `safetyBuffer`.
 */
export function checkAffordability(
  input: ProjectionInput,
  amount: number,
  targetDate?: IsoDate,
): AffordabilityResult {
  const purchaseAmount = Math.max(
    0,
    roundCents(Number.isFinite(amount) ? Math.abs(amount) : 0),
  );
  const sim = runProjection(input);
  const { points, summary } = sim;
  const safetyBuffer = summary.safetyBuffer;
  const effectiveTargetDate = targetDate ?? summary.startDate;

  const n = points.length;
  if (n === 0) {
    const minBal = roundCents(summary.startBalance - purchaseAmount);
    const canAfford = minBal >= safetyBuffer;
    return {
      amount: purchaseAmount,
      targetDate: effectiveTargetDate,
      canAffordOnTargetDate: canAfford,
      minBalanceIfBoughtOnTarget: minBal,
      minBalanceDate: effectiveTargetDate,
      shortfall: Math.max(0, roundCents(safetyBuffer - minBal)),
      earliestSafeDate: canAfford ? effectiveTargetDate : null,
      daysToWait: canAfford ? 0 : null,
    };
  }

  // Locate index for effectiveTargetDate within projection points
  let targetIndex = 0;
  if (effectiveTargetDate <= points[0].date) {
    targetIndex = 0;
  } else if (effectiveTargetDate >= points[n - 1].date) {
    targetIndex = n - 1;
  } else {
    for (let i = 0; i < n; i++) {
      if (points[i].date >= effectiveTargetDate) {
        targetIndex = i;
        break;
      }
    }
  }

  // Precompute O(N) suffix minimums of scenarioBalance (earliest date wins ties)
  const suffixMinBalance = new Array<number>(n);
  const suffixMinDate = new Array<IsoDate>(n);

  suffixMinBalance[n - 1] = points[n - 1].scenarioBalance;
  suffixMinDate[n - 1] = points[n - 1].date;

  for (let i = n - 2; i >= 0; i--) {
    const bal = points[i].scenarioBalance;
    if (bal <= suffixMinBalance[i + 1]) {
      suffixMinBalance[i] = bal;
      suffixMinDate[i] = points[i].date;
    } else {
      suffixMinBalance[i] = suffixMinBalance[i + 1];
      suffixMinDate[i] = suffixMinDate[i + 1];
    }
  }

  const minBalanceIfBoughtOnTarget = roundCents(
    suffixMinBalance[targetIndex] - purchaseAmount,
  );
  const minBalanceDate = suffixMinDate[targetIndex];
  const canAffordOnTargetDate = minBalanceIfBoughtOnTarget >= safetyBuffer;
  const shortfall = Math.max(
    0,
    roundCents(safetyBuffer - minBalanceIfBoughtOnTarget),
  );

  let earliestSafeDate: IsoDate | null = null;
  let daysToWait: number | null = null;

  if (canAffordOnTargetDate) {
    earliestSafeDate = points[targetIndex].date;
    daysToWait = 0;
  } else {
    for (let i = targetIndex + 1; i < n; i++) {
      if (roundCents(suffixMinBalance[i] - purchaseAmount) >= safetyBuffer) {
        earliestSafeDate = points[i].date;
        daysToWait = Math.max(0, diffDays(points[targetIndex].date, points[i].date));
        break;
      }
    }
  }

  return {
    amount: purchaseAmount,
    targetDate: points[targetIndex].date,
    canAffordOnTargetDate,
    minBalanceIfBoughtOnTarget,
    minBalanceDate,
    shortfall,
    earliestSafeDate,
    daysToWait,
  };
}
