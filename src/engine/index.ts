/**
 * TideLine Financial Simulation Engine (`src/engine/index.ts`).
 *
 * Implements `EngineModuleContract`:
 * - Recurring cadence detection & price-hike alerting
 * - Exact monthly debt payoff amortization
 * - Deterministic drag-reschedule date shifting
 * - Day-by-day baseline vs. What-If cash-flow projection with weekly variable burn
 * - Historical weekly variable spend estimation
 * - "Can I Afford This?" & earliest safe purchase date finder
 * - Saved Plan side-by-side projection runner
 * - RFC-5545 `.ics` calendar export
 * - Multi-account financial insights, emergency runway, & actionable smart nudges
 * - 42-cell Monthly Calendar grid builder
 */

import type {
  CalendarIcsOptions,
  EngineModuleContract,
  WeekAheadSummary,
} from '../types/contracts';
import { detectRecurringAndHikes } from './recurring';
import { computeDebtPayoff } from './debt';
import { runProjection, shiftRuleDate } from './projection';
import { estimateWeeklyVariableSpend } from './variableSpend';
import { checkAffordability } from './affordability';
import { runPlanProjection } from './plans';
import { generateCalendarIcs } from './calendar';
import { computeFinancialInsights, summarizeWeekAhead } from './insights';
import { buildMonthlyCalendarGrid } from './calendarView';

export type { CalendarIcsOptions, WeekAheadSummary };

export {
  detectRecurringAndHikes,
  computeDebtPayoff,
  shiftRuleDate,
  runProjection,
  estimateWeeklyVariableSpend,
  checkAffordability,
  runPlanProjection,
  generateCalendarIcs,
  computeFinancialInsights,
  summarizeWeekAhead,
  buildMonthlyCalendarGrid,
};

// Type-level verification that exports satisfy EngineModuleContract
export const _engineContractCheck: EngineModuleContract = {
  detectRecurringAndHikes,
  runProjection,
  computeDebtPayoff,
  shiftRuleDate,
  estimateWeeklyVariableSpend,
  checkAffordability,
  runPlanProjection,
  generateCalendarIcs,
  computeFinancialInsights,
  buildMonthlyCalendarGrid,
  summarizeWeekAhead,
};
