import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Landmark,
  PiggyBank,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { formatCurrency, formatSignedCurrency } from '../state/format';
import type { FinancialInsights, SmartNudge } from '../types/domain';

interface InsightsPanelProps {
  insights: FinancialInsights;
  currency: string;
  onExecuteNudge: (nudge: SmartNudge) => void;
  onOpenAccounts: () => void;
}

const DONUT_COLORS = [
  '#0d9488',
  '#0ea5e9',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#64748b',
];

export function InsightsPanel({
  insights,
  currency,
  onExecuteNudge,
  onOpenAccounts,
}: InsightsPanelProps) {
  const runway = insights.emergencyRunwayMonths;
  const runwayPct = runway !== null ? Math.min(100, (runway / 6) * 100) : 100;
  const runwayTone =
    runway === null || runway >= 3
      ? 'teal'
      : runway >= 1.5
        ? 'amber'
        : 'rose';

  // Build SVG donut slices from top 6 categories
  const topCategories = insights.categoryBreakdown.slice(0, 6);
  const donutTotal = topCategories.reduce((acc, c) => acc + c.monthlyAverage, 0);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  let cumulativeFraction = 0;
  const donutSegments = topCategories.map((cat, idx) => {
    const frac = donutTotal > 0 ? cat.monthlyAverage / donutTotal : 0;
    const dashArray = `${(frac * circumference).toFixed(2)} ${circumference.toFixed(2)}`;
    const dashOffset = -(cumulativeFraction * circumference);
    cumulativeFraction += frac;
    return {
      category: cat.category,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
      dashArray,
      dashOffset,
    };
  });

  return (
    <div className="space-y-5">
      {/* Top 4 Financial Health Metrics */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* Emergency Runway */}
        <div className="rounded-xl border border-stone-200/80 bg-stone-50/55 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Emergency Runway</span>
            <ShieldAlert
              className={`h-3.5 w-3.5 ${
                runwayTone === 'teal'
                  ? 'text-teal-500'
                  : runwayTone === 'amber'
                    ? 'text-amber-500'
                    : 'text-rose-500'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
              {runway !== null ? `${runway.toFixed(1)}` : '∞'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {runway === 1 ? 'month' : 'months'}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-slate-800">
            <div
              className={`h-full rounded-full ${
                runwayTone === 'teal'
                  ? 'bg-teal-500'
                  : runwayTone === 'amber'
                    ? 'bg-amber-500'
                    : 'bg-rose-500'
              }`}
              style={{ width: `${runwayPct}%` }}
            />
          </div>
          <div className="mt-1.5 text-[10px] tabular-nums text-slate-400">
            {formatCurrency(insights.totalChecking + insights.totalSavings, currency, {
              decimals: 0,
            })}{' '}
            cash ÷{' '}
            {formatCurrency(insights.monthlyTotalOutflow, currency, { decimals: 0 })}/mo
          </div>
        </div>

        {/* Net Liquid Cash */}
        <div className="rounded-xl border border-stone-200/80 bg-stone-50/55 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Net Liquid Cash</span>
            <button
              type="button"
              onClick={onOpenAccounts}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              <Landmark className="h-3 w-3" />
              Accounts
            </button>
          </div>
          <div
            className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
              insights.netLiquidCash >= 0
                ? 'text-slate-900 dark:text-white'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatCurrency(insights.netLiquidCash, currency, { decimals: 0 })}
          </div>
          <div className="mt-2 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            Chk {formatCurrency(insights.totalChecking, currency, { decimals: 0 })} · Sav{' '}
            {formatCurrency(insights.totalSavings, currency, { decimals: 0 })} · Debt{' '}
            {formatCurrency(insights.totalCreditDebt, currency, { decimals: 0 })}
          </div>
        </div>

        {/* Monthly Net Cash Flow */}
        <div className="rounded-xl border border-stone-200/80 bg-stone-50/55 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Monthly Net Cash Flow</span>
            <TrendingUp
              className={`h-3.5 w-3.5 ${
                insights.monthlyNetCashFlow >= 0 ? 'text-teal-500' : 'text-rose-500'
              }`}
            />
          </div>
          <div
            className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
              insights.monthlyNetCashFlow >= 0
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatSignedCurrency(insights.monthlyNetCashFlow, currency, { decimals: 0 })}
            <span className="text-xs font-normal text-slate-400">/mo</span>
          </div>
          <div className="mt-2 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            In {formatCurrency(insights.monthlyIncome, currency, { decimals: 0 })} · Out{' '}
            {formatCurrency(insights.monthlyTotalOutflow, currency, { decimals: 0 })}
          </div>
        </div>

        {/* Projected Savings Interest */}
        <div className="rounded-xl border border-stone-200/80 bg-stone-50/55 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Projected Savings Yield</span>
            <PiggyBank className="h-3.5 w-3.5 text-sky-500" />
          </div>
          <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-sky-700 dark:text-sky-400">
            +{formatCurrency(insights.projectedAnnualSavingsInterest, currency, {
              decimals: 0,
            })}
            <span className="text-xs font-normal text-slate-400">/yr</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            {insights.totalSavings > 0
              ? `Across ${formatCurrency(insights.totalSavings, currency, { decimals: 0 })} in savings`
              : 'Add a high-yield savings account to track APY'}
          </div>
        </div>
      </div>

      {/* Main Split: Actionable Smart Nudges + 90-Day Category Spending */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Actionable Smart Nudges */}
        <div className="space-y-2.5 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              Actionable Smart Nudges ({insights.smartNudges.length})
            </h3>
          </div>

          {insights.smartNudges.length === 0 ? (
            <div className="flex items-center gap-3 rounded-xl border border-teal-200/80 bg-teal-50/55 p-4 dark:border-teal-900/60 dark:bg-teal-950/25">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-teal-600 dark:text-teal-400" />
              <div>
                <div className="text-xs font-semibold text-teal-950 dark:text-teal-100">
                  Your cash-flow plan looks healthy!
                </div>
                <p className="mt-0.5 text-[11px] text-teal-800/80 dark:text-teal-300/80">
                  No urgent crunch fixes, price hikes, or untapped payoff opportunities right now.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {insights.smartNudges.map((nudge) => {
                const isCritical = nudge.severity === 'critical';
                const isWarning = nudge.severity === 'warning';
                const cardClass = isCritical
                  ? 'border-rose-200/90 bg-rose-50/45 dark:border-rose-900/70 dark:bg-rose-950/25'
                  : isWarning
                    ? 'border-amber-200/90 bg-amber-50/45 dark:border-amber-900/70 dark:bg-amber-950/25'
                    : 'border-teal-200/80 bg-teal-50/45 dark:border-teal-900/60 dark:bg-teal-950/25';
                const badgeClass = isCritical
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                  : isWarning
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    : 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300';

                return (
                  <div
                    key={nudge.id}
                    className={`rounded-xl border p-3.5 transition ${cardClass}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {isCritical ? (
                            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                          ) : isWarning ? (
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          ) : (
                            <Sparkles className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                          )}
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {nudge.title}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${badgeClass}`}
                          >
                            {nudge.impactLabel}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          {nudge.description}
                        </p>
                      </div>
                    </div>

                    {nudge.action && (
                      <div className="mt-3 flex justify-end">
                        <button
                          type="button"
                          onClick={() => onExecuteNudge(nudge)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                        >
                          <span>{nudge.action.label}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: 90-Day Category Spending Breakdown */}
        <div className="space-y-3 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              90-Day Spending Breakdown
            </h3>
            <span className="text-[11px] tabular-nums text-slate-400">
              Fixed {formatCurrency(insights.monthlyFixedBills, currency, { decimals: 0 })}/mo · Var{' '}
              {formatCurrency(insights.monthlyVariableBurn, currency, { decimals: 0 })}/mo
            </span>
          </div>

          {topCategories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 p-8 text-center text-xs text-slate-400 dark:border-slate-800">
              Add recurring bills or import transactions to see category spending shares.
            </div>
          ) : (
            <div className="flex flex-col items-center gap-5 rounded-xl border border-stone-200/80 bg-stone-50/45 p-4 sm:flex-row sm:items-start dark:border-slate-800 dark:bg-slate-900/40">
              {/* Crisp Proportional SVG Donut */}
              <div className="relative h-32 w-32 shrink-0">
                <svg viewBox="0 0 132 132" className="h-full w-full -rotate-90">
                  <circle
                    cx="66"
                    cy="66"
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    className="text-stone-200 dark:text-slate-800"
                    strokeWidth="16"
                  />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.category}
                      cx="66"
                      cy="66"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="16"
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] font-medium text-slate-400">Monthly</span>
                  <span className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatCurrency(donutTotal, currency, { decimals: 0 })}
                  </span>
                </div>
              </div>

              {/* Category Bars */}
              <div className="w-full flex-1 space-y-2.5">
                {topCategories.map((cat, idx) => {
                  const color = DONUT_COLORS[idx % DONUT_COLORS.length];
                  return (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                          <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                            {cat.category}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.2 text-[9px] font-semibold ${
                              cat.isFixed
                                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {cat.isFixed ? 'Fixed' : 'Variable'}
                          </span>
                        </div>
                        <div className="shrink-0 font-mono text-xs tabular-nums">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {formatCurrency(cat.monthlyAverage, currency, { decimals: 0 })}/mo
                          </span>
                          <span className="ml-1.5 text-[10px] text-slate-400">
                            {cat.sharePercent.toFixed(0)}%
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-200/80 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(4, Math.min(100, cat.sharePercent))}%`,
                            backgroundColor: color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
