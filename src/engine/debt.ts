/**
 * Exact monthly debt amortization & accelerated payoff calculator.
 */

import type { DebtPayoffSummary, IsoDate, WhatIfItem } from '../types/domain';
import { addMonthsClamped, roundCents } from './dates';

const MAX_AMORTIZATION_MONTHS = 600;

interface AmortizationOutcome {
  months: number;
  totalInterest: number;
  paidOff: boolean;
}

function simulateMonthlyAmortization(
  principal: number,
  monthlyRate: number,
  monthlyPayment: number,
): AmortizationOutcome {
  let balance = principal;
  let totalInterest = 0;
  let months = 0;

  while (balance > 0.005 && months < MAX_AMORTIZATION_MONTHS) {
    const interest = balance * monthlyRate;
    const totalDue = balance + interest;
    const payment = Math.min(totalDue, monthlyPayment);

    totalInterest += interest;
    balance = totalDue - payment;
    months++;

    if (!Number.isFinite(balance) || !Number.isFinite(totalInterest)) {
      return {
        months: MAX_AMORTIZATION_MONTHS,
        totalInterest: Number.MAX_SAFE_INTEGER,
        paidOff: false,
      };
    }

    // If payment doesn't even cover monthly interest, cap cleanly at 600 months
    if (monthlyRate > 0 && monthlyPayment <= interest && months === 1) {
      // Simulate fixed interest cap cleanly without exponential overflow
      const cappedInterest = interest * MAX_AMORTIZATION_MONTHS;
      return {
        months: MAX_AMORTIZATION_MONTHS,
        totalInterest: roundCents(cappedInterest),
        paidOff: false,
      };
    }
  }

  return {
    months,
    totalInterest: roundCents(totalInterest),
    paidOff: balance <= 0.005,
  };
}

/**
 * Computes exact monthly amortization at baseline (`debtMinPayment`) vs accelerated
 * (`debtMinPayment + item.amount`) for a `debt_payoff` What-If item.
 *
 * Returns `null` for non-debt items or items missing valid principal / min payment.
 */
export function computeDebtPayoff(
  item: WhatIfItem,
  startDate?: IsoDate,
): DebtPayoffSummary | null {
  if (item.type !== 'debt_payoff') {
    return null;
  }

  const principal = item.debtBalance;
  const apr = item.debtApr;
  const minPayment = item.debtMinPayment;

  if (
    principal == null ||
    !Number.isFinite(principal) ||
    principal <= 0 ||
    apr == null ||
    !Number.isFinite(apr) ||
    apr < 0 ||
    minPayment == null ||
    !Number.isFinite(minPayment) ||
    minPayment <= 0
  ) {
    return null;
  }

  const extraPayment = Math.max(0, Number.isFinite(item.amount) ? item.amount : 0);
  const monthlyRate = apr / 100 / 12;

  const baseline = simulateMonthlyAmortization(principal, monthlyRate, minPayment);
  const accelerated = simulateMonthlyAmortization(
    principal,
    monthlyRate,
    minPayment + extraPayment,
  );

  const effectiveStart = startDate ?? item.startDate;
  const payoffDate = addMonthsClamped(effectiveStart, accelerated.months);
  const interestSaved = roundCents(
    Math.max(0, baseline.totalInterest - accelerated.totalInterest),
  );

  return {
    itemId: item.id,
    monthsToPayoff: accelerated.months,
    baselineMonthsToPayoff: baseline.months,
    totalInterest: accelerated.totalInterest,
    interestSaved,
    payoffDate,
  };
}
