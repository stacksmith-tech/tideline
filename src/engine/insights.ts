/**
 * Financial Insights, Emergency Runway, Category Breakdown & Actionable Smart Nudges Engine.
 */

import type {
  Account,
  CategorySpendItem,
  FinancialInsights,
  FullAppState,
  IsoDate,
  RecurringRule,
  SimulationResult,
  SmartNudge,
} from '../types/domain';
import type { WeekAheadSummary } from '../types/contracts';
import { addDays, periodsPerYear, roundCents } from './dates';

export type { WeekAheadSummary };
import { computeDebtPayoff } from './debt';
import { runProjection, shiftRuleDate } from './projection';

const WINDOW_DAYS = 90;
const MAX_SHIFT_TEST_DAYS = 10;
const LOOKBACK_BEFORE_CRUNCH_DAYS = 5;

function normalizeKey(value: string): string {
  return value.trim().toLowerCase();
}

function formatWholeDollars(amount: number): string {
  return `$${Math.round(Math.abs(amount)).toLocaleString('en-US')}`;
}

function resolveEffectiveAccounts(state: FullAppState): Account[] {
  if (state.accounts && state.accounts.length > 0) {
    return state.accounts;
  }
  return [
    {
      id: 'acc-primary-checking',
      name: 'Primary Checking',
      type: 'checking',
      balance: roundCents(state.settings.startingBalance),
      isPrimary: true,
    },
  ];
}

function buildCategoryBreakdown(
  state: FullAppState,
  referenceDate: IsoDate,
): CategorySpendItem[] {
  const activeRecurringMerchants = new Set<string>();
  for (const rule of state.recurringRules) {
    if (rule.active && rule.amount < 0) {
      activeRecurringMerchants.add(normalizeKey(rule.merchant));
    }
  }

  // Trailing 90-day transaction window (with graceful fallback to latest tx date if statement is older)
  let windowEnd = referenceDate;
  let windowStart = addDays(windowEnd, -(WINDOW_DAYS - 1));
  let outflows = state.transactions.filter(
    (tx) => tx.amount < 0 && tx.date >= windowStart && tx.date <= windowEnd,
  );

  if (outflows.length === 0 && state.transactions.length > 0) {
    let latest = state.transactions[0].date;
    for (const tx of state.transactions) {
      if (tx.date > latest) latest = tx.date;
    }
    windowEnd = latest;
    windowStart = addDays(windowEnd, -(WINDOW_DAYS - 1));
    outflows = state.transactions.filter(
      (tx) => tx.amount < 0 && tx.date >= windowStart && tx.date <= windowEnd,
    );
  }

  const buckets = new Map<
    string,
    { total: number; fixedTotal: number; variableTotal: number }
  >();

  if (outflows.length > 0) {
    for (const tx of outflows) {
      const cat = tx.category?.trim() || 'General';
      const mag = Math.abs(tx.amount);
      const isTxFixed = activeRecurringMerchants.has(
        normalizeKey(tx.merchant || tx.rawDescription),
      );
      const bucket = buckets.get(cat) ?? {
        total: 0,
        fixedTotal: 0,
        variableTotal: 0,
      };
      bucket.total += mag;
      if (isTxFixed) {
        bucket.fixedTotal += mag;
      } else {
        bucket.variableTotal += mag;
      }
      buckets.set(cat, bucket);
    }
  } else {
    // Quick-Setup fallback: synthesize 90-day breakdown from active recurring rules + weekly variable spend
    for (const rule of state.recurringRules) {
      if (!rule.active || rule.amount >= 0) continue;
      const cat = rule.category?.trim() || 'General';
      const total90 = (Math.abs(rule.amount) * periodsPerYear(rule.cadence)) / 4;
      const bucket = buckets.get(cat) ?? {
        total: 0,
        fixedTotal: 0,
        variableTotal: 0,
      };
      bucket.total += total90;
      bucket.fixedTotal += total90;
      buckets.set(cat, bucket);
    }

    const weeklyVar = Math.max(0, state.settings.weeklyVariableSpend ?? 0);
    if (weeklyVar > 0) {
      const var90 = (weeklyVar * WINDOW_DAYS) / 7;
      const bucket = buckets.get('Living & Variable') ?? {
        total: 0,
        fixedTotal: 0,
        variableTotal: 0,
      };
      bucket.total += var90;
      bucket.variableTotal += var90;
      buckets.set('Living & Variable', bucket);
    }
  }

  let grandTotal = 0;
  for (const b of buckets.values()) {
    grandTotal += b.total;
  }

  if (grandTotal <= 0) {
    return [];
  }

  return [...buckets.entries()]
    .map(([category, b]) => {
      const total90d = roundCents(b.total);
      const monthlyAverage = roundCents(total90d / 3);
      const sharePercent = roundCents((total90d / grandTotal) * 100);
      return {
        category,
        total90d,
        monthlyAverage,
        sharePercent,
        isFixed: b.fixedTotal >= b.variableTotal,
      };
    })
    .filter((item) => item.total90d > 0)
    .sort((a, b) => {
      if (b.total90d !== a.total90d) return b.total90d - a.total90d;
      return a.category.localeCompare(b.category);
    });
}

function findAutoBillShiftNudge(
  state: FullAppState,
  simulation: SimulationResult,
): SmartNudge | null {
  const { crunchDayCount, firstCrunchDate, startDate } = simulation.summary;
  if (crunchDayCount <= 0 || !firstCrunchDate) {
    return null;
  }

  const windowStart = addDays(firstCrunchDate, -LOOKBACK_BEFORE_CRUNCH_DAYS);
  const candidateRuleIds = new Set<string>();

  for (const point of simulation.points) {
    if (point.date < windowStart || point.date > firstCrunchDate) continue;
    for (const evt of point.events) {
      if (evt.sourceType === 'recurring' && evt.amount < 0) {
        candidateRuleIds.add(evt.sourceId);
      }
    }
  }

  const candidateRules: RecurringRule[] = state.recurringRules.filter(
    (r) => r.active && r.amount < 0 && candidateRuleIds.has(r.id),
  );

  if (candidateRules.length === 0) {
    return null;
  }

  interface ShiftCandidate {
    rule: RecurringRule;
    deltaDays: number;
    newCrunchCount: number;
    clearedDays: number;
    newMinBalance: number;
  }

  let best: ShiftCandidate | null = null;

  for (const rule of candidateRules) {
    const originalShift = rule.dayShiftOverride ?? 0;

    for (let delta = 1; delta <= MAX_SHIFT_TEST_DAYS; delta++) {
      const shiftedRule = shiftRuleDate(rule, delta);
      if ((shiftedRule.dayShiftOverride ?? 0) === originalShift) {
        break; // Hit +30 clamp
      }

      const shiftedRules = state.recurringRules.map((r) =>
        r.id === rule.id ? shiftedRule : r,
      );
      const testSim = runProjection({
        settings: state.settings,
        recurringRules: shiftedRules,
        whatIfItems: state.whatIfItems,
        startDate,
      });

      const clearedDays = crunchDayCount - testSim.summary.crunchDayCount;
      if (clearedDays <= 0) continue;

      const candidate: ShiftCandidate = {
        rule,
        deltaDays: delta,
        newCrunchCount: testSim.summary.crunchDayCount,
        clearedDays,
        newMinBalance: testSim.summary.scenarioMinBalance,
      };

      if (!best) {
        best = candidate;
      } else {
        const bestClearsAll = best.newCrunchCount === 0;
        const candClearsAll = candidate.newCrunchCount === 0;

        if (candClearsAll && !bestClearsAll) {
          best = candidate;
        } else if (candClearsAll && bestClearsAll) {
          // Prefer smallest shift to eliminate all crunch days; tie-break by higher min balance
          if (
            candidate.deltaDays < best.deltaDays ||
            (candidate.deltaDays === best.deltaDays &&
              candidate.newMinBalance > best.newMinBalance)
          ) {
            best = candidate;
          }
        } else if (!candClearsAll && !bestClearsAll) {
          // Prefer clearing more crunch days; tie-break by smallest shift then higher min balance
          if (
            candidate.clearedDays > best.clearedDays ||
            (candidate.clearedDays === best.clearedDays &&
              candidate.deltaDays < best.deltaDays) ||
            (candidate.clearedDays === best.clearedDays &&
              candidate.deltaDays === best.deltaDays &&
              candidate.newMinBalance > best.newMinBalance)
          ) {
            best = candidate;
          }
        }
      }

      // If this rule already eliminated ALL crunch days at `delta`, no larger delta for this rule can beat it
      if (candidate.newCrunchCount === 0) {
        break;
      }
    }
  }

  if (!best) {
    return null;
  }

  const dayWord = best.clearedDays === 1 ? 'day' : 'days';
  const impactLabel =
    best.newCrunchCount === 0
      ? `Clears all ${best.clearedDays} crunch ${dayWord}`
      : `Clears ${best.clearedDays} crunch ${dayWord}`;

  return {
    id: `nudge-shift-${best.rule.id}`,
    severity: 'critical',
    title: `Shift ${best.rule.merchant} by +${best.deltaDays}d to ease cash crunch`,
    description:
      best.newCrunchCount === 0
        ? `Moving ${best.rule.merchant} (${formatWholeDollars(best.rule.amount)}) forward ${best.deltaDays} day${best.deltaDays === 1 ? '' : 's'} clears your entire cash crunch starting ${firstCrunchDate}.`
        : `Moving ${best.rule.merchant} forward ${best.deltaDays} day${best.deltaDays === 1 ? '' : 's'} cuts ${best.clearedDays} of ${crunchDayCount} crunch days.`,
    impactLabel,
    action: {
      type: 'shift_rule',
      ruleId: best.rule.id,
      deltaDays: best.deltaDays,
      label: `Shift ${best.rule.merchant} +${best.deltaDays}d`,
    },
  };
}

function findSavingsBridgeNudge(
  accounts: readonly Account[],
  totalSavings: number,
  simulation: SimulationResult,
): SmartNudge | null {
  const { crunchDayCount, firstCrunchDate, safetyBuffer, scenarioMinBalance } =
    simulation.summary;

  if (crunchDayCount <= 0 || !firstCrunchDate) {
    return null;
  }

  const rawShortfall = safetyBuffer - scenarioMinBalance;
  if (rawShortfall <= 0) {
    return null;
  }

  const transferAmount = Math.max(50, Math.ceil(rawShortfall / 50) * 50);
  if (totalSavings < transferAmount) {
    return null;
  }

  const savingsAccounts = accounts
    .filter((a) => a.type === 'savings' && a.balance > 0)
    .sort((a, b) => b.balance - a.balance);

  if (savingsAccounts.length === 0) {
    return null;
  }

  const sourceAccount =
    savingsAccounts.find((a) => a.balance >= transferAmount) ?? savingsAccounts[0];
  const amountLabel = formatWholeDollars(transferAmount);

  return {
    id: 'nudge-savings-bridge',
    severity: 'warning',
    title: `Bridge ${firstCrunchDate} dip with ${amountLabel} from ${sourceAccount.name}`,
    description: `Your balance dips ${formatWholeDollars(rawShortfall)} below your ${formatWholeDollars(safetyBuffer)} safety buffer. A one-time ${amountLabel} transfer from ${sourceAccount.name} keeps checking safe.`,
    impactLabel: `Covers ${amountLabel} dip`,
    action: {
      type: 'transfer_savings',
      amount: transferAmount,
      date: firstCrunchDate,
      fromAccountId: sourceAccount.id,
      label: `Add ${amountLabel} Savings Transfer`,
    },
  };
}

function findPriceHikeNudge(state: FullAppState): SmartNudge | null {
  if (state.priceHikes.length === 0) {
    return null;
  }

  const totalAnnual = roundCents(
    state.priceHikes.reduce((sum, h) => sum + Math.max(0, h.annualizedImpact), 0),
  );
  if (totalAnnual <= 0) {
    return null;
  }

  const count = state.priceHikes.length;
  const named = state.priceHikes
    .slice(0, 2)
    .map((h) => h.merchant)
    .join(' & ');
  const suffix = count > 2 ? ` +${count - 2} more` : '';
  const annualLabel = formatWholeDollars(totalAnnual);

  return {
    id: 'nudge-price-hikes',
    severity: 'warning',
    title: `${count} subscription price hike${count === 1 ? '' : 's'} detected (+${annualLabel}/yr)`,
    description: `${named}${suffix} quietly raised recurring charges by ${annualLabel}/yr combined. Review or downgrade to reclaim monthly cash flow.`,
    impactLabel: `Saves ${annualLabel}/yr`,
    action: {
      type: 'open_tab',
      tab: 'recurring',
      label: 'Review Hikes',
    },
  };
}

function findHighAprDebtNudge(
  state: FullAppState,
  accounts: readonly Account[],
): SmartNudge | null {
  // 1. Prefer a disabled `debt_payoff` What-If item so the user can toggle it on in 1 click
  let bestDisabled: {
    id: string;
    title: string;
    interestSaved: number;
    monthsSaved: number;
    apr: number;
  } | null = null;

  for (const item of state.whatIfItems) {
    if (item.type !== 'debt_payoff' || item.enabled) continue;
    const payoff = computeDebtPayoff(item);
    if (!payoff || payoff.interestSaved <= 0) continue;
    const monthsSaved = Math.max(
      0,
      payoff.baselineMonthsToPayoff - payoff.monthsToPayoff,
    );
    if (!bestDisabled || payoff.interestSaved > bestDisabled.interestSaved) {
      bestDisabled = {
        id: item.id,
        title: item.title,
        interestSaved: payoff.interestSaved,
        monthsSaved,
        apr: item.debtApr ?? 0,
      };
    }
  }

  if (bestDisabled) {
    const savedLabel = formatWholeDollars(bestDisabled.interestSaved);
    return {
      id: `nudge-debt-${bestDisabled.id}`,
      severity: 'opportunity',
      title: `Accelerate "${bestDisabled.title}" to save ${savedLabel}`,
      description: `Turning on extra monthly payments cuts ${bestDisabled.monthsSaved} month${bestDisabled.monthsSaved === 1 ? '' : 's'} off payoff${bestDisabled.apr > 0 ? ` at ${bestDisabled.apr}% APR` : ''} and saves ${savedLabel} in interest.`,
      impactLabel: `Saves ${savedLabel} interest`,
      action: {
        type: 'toggle_what_if',
        whatIfId: bestDisabled.id,
        label: `Enable ${bestDisabled.title}`,
      },
    };
  }

  // 2. Otherwise check high-APR credit accounts (>15% APR) when no debt_payoff What-If is active
  const hasActiveDebtPlan = state.whatIfItems.some(
    (item) => item.type === 'debt_payoff' && item.enabled,
  );
  if (hasActiveDebtPlan) {
    return null;
  }

  const highAprCard = accounts
    .filter((a) => a.type === 'credit' && a.balance > 0 && (a.apr ?? 0) > 15)
    .sort((a, b) => (b.apr ?? 0) * b.balance - (a.apr ?? 0) * a.balance)[0];

  if (!highAprCard) {
    return null;
  }

  const estimatedMin = Math.max(35, Math.ceil((highAprCard.balance * 0.03) / 5) * 5);
  const simulated = computeDebtPayoff({
    id: `sim-${highAprCard.id}`,
    title: highAprCard.name,
    type: 'debt_payoff',
    enabled: true,
    amount: 150,
    startDate: state.settings.balanceAsOfDate,
    debtBalance: highAprCard.balance,
    debtApr: highAprCard.apr ?? 20,
    debtMinPayment: estimatedMin,
  });

  if (!simulated || simulated.interestSaved <= 0) {
    return null;
  }

  const savedLabel = formatWholeDollars(simulated.interestSaved);
  return {
    id: `nudge-high-apr-${highAprCard.id}`,
    severity: 'opportunity',
    title: `${highAprCard.name} (${highAprCard.apr}% APR) payoff opportunity`,
    description: `Adding $150/mo toward your ${formatWholeDollars(highAprCard.balance)} balance could pay it off in ${simulated.monthsToPayoff} months and save ${savedLabel} in interest.`,
    impactLabel: `Saves ${savedLabel} interest`,
    action: {
      type: 'open_tab',
      tab: 'recurring',
      label: 'Review Bills',
    },
  };
}

/**
 * Computes holistic multi-account net liquid cash, emergency runway, category spend
 * breakdown, savings APY interest, and deterministic actionable Smart Nudges.
 */
export function computeFinancialInsights(
  state: FullAppState,
  simulation: SimulationResult,
): FinancialInsights {
  const accounts = resolveEffectiveAccounts(state);

  let totalChecking = 0;
  let totalSavings = 0;
  let totalCreditDebt = 0;
  let projectedAnnualSavingsInterest = 0;

  for (const acc of accounts) {
    const bal = roundCents(acc.balance);
    if (acc.type === 'checking') {
      totalChecking += bal;
    } else if (acc.type === 'savings') {
      totalSavings += bal;
      if (bal > 0 && acc.apy && acc.apy > 0) {
        projectedAnnualSavingsInterest += bal * (acc.apy / 100);
      }
    } else if (acc.type === 'credit') {
      totalCreditDebt += Math.max(0, bal);
    }
  }

  totalChecking = roundCents(totalChecking);
  totalSavings = roundCents(totalSavings);
  totalCreditDebt = roundCents(totalCreditDebt);
  const netLiquidCash = roundCents(totalChecking + totalSavings - totalCreditDebt);
  projectedAnnualSavingsInterest = roundCents(projectedAnnualSavingsInterest);

  let monthlyIncome = 0;
  let monthlyFixedBills = 0;

  for (const rule of state.recurringRules) {
    if (!rule.active || rule.amount === 0) continue;
    const monthlyEq = (Math.abs(rule.amount) * periodsPerYear(rule.cadence)) / 12;
    if (rule.amount > 0) {
      monthlyIncome += monthlyEq;
    } else {
      monthlyFixedBills += monthlyEq;
    }
  }

  monthlyIncome = roundCents(monthlyIncome);
  monthlyFixedBills = roundCents(monthlyFixedBills);
  const monthlyVariableBurn = roundCents(
    (Math.max(0, state.settings.weeklyVariableSpend ?? 0) * 52) / 12,
  );
  const monthlyTotalOutflow = roundCents(monthlyFixedBills + monthlyVariableBurn);
  const monthlyNetCashFlow = roundCents(monthlyIncome - monthlyTotalOutflow);

  const liquidReserves = Math.max(0, totalChecking + totalSavings);
  const emergencyRunwayMonths =
    monthlyTotalOutflow > 0
      ? Math.round((liquidReserves / monthlyTotalOutflow) * 10) / 10
      : null;

  const categoryBreakdown = buildCategoryBreakdown(
    state,
    simulation.summary.startDate,
  );

  const smartNudges: SmartNudge[] = [];

  const shiftNudge = findAutoBillShiftNudge(state, simulation);
  if (shiftNudge) smartNudges.push(shiftNudge);

  const savingsNudge = findSavingsBridgeNudge(accounts, totalSavings, simulation);
  if (savingsNudge) smartNudges.push(savingsNudge);

  const hikeNudge = findPriceHikeNudge(state);
  if (hikeNudge) smartNudges.push(hikeNudge);

  const debtNudge = findHighAprDebtNudge(state, accounts);
  if (debtNudge) smartNudges.push(debtNudge);

  return {
    totalChecking,
    totalSavings,
    totalCreditDebt,
    netLiquidCash,
    monthlyIncome,
    monthlyFixedBills,
    monthlyVariableBurn,
    monthlyTotalOutflow,
    monthlyNetCashFlow,
    emergencyRunwayMonths,
    projectedAnnualSavingsInterest,
    categoryBreakdown,
    smartNudges,
  };
}

/**
 * Summarizes the next 7 days (`dayIndex` 0..6) of a cash-flow projection into a
 * compact consumer digest (upcoming payday with 0..13 fallback, bills due count
 * and dollar total, tight days this week, and safe-to-spend today).
 */
export function summarizeWeekAhead(simulation: SimulationResult): WeekAheadSummary {
  const weekPoints = simulation.points.filter(
    (p) => p.dayIndex >= 0 && p.dayIndex <= 6,
  );

  let billsDueCount = 0;
  let billsDueTotal = 0;
  let tightDaysThisWeek = 0;

  for (const point of weekPoints) {
    if (point.isCrunch) {
      tightDaysThisWeek++;
    }
    for (const evt of point.events) {
      if (evt.amount < 0) {
        billsDueCount++;
        billsDueTotal += Math.abs(evt.amount);
      }
    }
  }

  // Find earliest upcoming inflow in dayIndex 0..6, falling back to 7..13 so
  // biweekly paydays are always visible in the digest.
  const findFirstInflow = (maxDayIndex: number) => {
    for (const point of simulation.points) {
      if (point.dayIndex < 0 || point.dayIndex > maxDayIndex) continue;
      const inflows = point.events.filter((evt) => evt.amount > 0);
      if (inflows.length === 0) continue;

      // Prefer recurring/income inflow if multiple inflows occur on the same day, then largest amount
      inflows.sort((a, b) => {
        const aIncome = a.category === 'Income' || a.sourceType === 'recurring' ? 0 : 1;
        const bIncome = b.category === 'Income' || b.sourceType === 'recurring' ? 0 : 1;
        if (aIncome !== bIncome) return aIncome - bIncome;
        return b.amount - a.amount;
      });
      const top = inflows[0];
      return {
        title: top.title,
        date: point.date,
        amount: roundCents(top.amount),
      };
    }
    return null;
  };

  const nextPayday = findFirstInflow(6) ?? findFirstInflow(13);

  return {
    nextPayday,
    billsDueCount,
    billsDueTotal: roundCents(billsDueTotal),
    tightDaysThisWeek,
    safeToSpendToday: simulation.summary.safeToSpendToday,
  };
}
