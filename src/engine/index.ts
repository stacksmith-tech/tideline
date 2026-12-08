/**
 * TideLine Financial Simulation Engine (`src/engine/index.ts`).
 *
 * Implements `EngineModuleContract`:
 * - Recurring cadence detection & price-hike alerting
 * - Exact monthly debt payoff amortization
 * - Deterministic drag-reschedule date shifting
 * - Day-by-day baseline vs. What-If cash-flow projection
 */

import type { EngineModuleContract } from '../types/contracts';
import { detectRecurringAndHikes } from './recurring';
import { computeDebtPayoff } from './debt';
import { runProjection, shiftRuleDate } from './projection';

export {
  detectRecurringAndHikes,
  computeDebtPayoff,
  shiftRuleDate,
  runProjection,
};

// Type-level verification that exports satisfy EngineModuleContract
export const _engineContractCheck: EngineModuleContract = {
  detectRecurringAndHikes,
  runProjection,
  computeDebtPayoff,
  shiftRuleDate,
};
