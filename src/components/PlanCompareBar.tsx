import { useEffect, useState } from 'react';
import {
  Check,
  GitCompareArrows,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { formatCurrency } from '../state/format';
import type {
  PlanComparisonResult,
  SavedPlan,
  SimulationResult,
} from '../types/domain';

interface PlanCompareBarProps {
  savedPlans: readonly SavedPlan[];
  comparedPlanIds: readonly string[];
  comparedPlans: readonly PlanComparisonResult[];
  currentSimulation: SimulationResult;
  currency: string;
  openComposerSignal?: number;
  onToggleCompare: (planId: string) => void;
  onSavePlan: (name: string, color: string) => void;
  onApplyPlan: (planId: string) => void;
  onDeletePlan: (planId: string) => void;
}

const PLAN_COLORS = ['#8b5cf6', '#0ea5e9', '#f97316', '#ec4899', '#10b981'];

export function PlanCompareBar({
  savedPlans,
  comparedPlanIds,
  comparedPlans,
  currentSimulation,
  currency,
  openComposerSignal = 0,
  onToggleCompare,
  onSavePlan,
  onApplyPlan,
  onDeletePlan,
}: PlanCompareBarProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [planName, setPlanName] = useState('');
  const [planColor, setPlanColor] = useState(PLAN_COLORS[0]);

  useEffect(() => {
    if (openComposerSignal > 0) {
      setComposerOpen(true);
    }
  }, [openComposerSignal]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!planName.trim()) return;
    onSavePlan(planName.trim(), planColor);
    setPlanName('');
    setComposerOpen(false);
  };

  return (
    <div className="rounded-2xl border border-stone-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800/90 dark:bg-[#0f1623]">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <GitCompareArrows className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
            Compare Plans
          </span>

          {savedPlans.length === 0 ? (
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              Save your current decision mix to compare Plan A vs. Plan B on the chart.
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {savedPlans.map((plan) => {
                const isCompared = comparedPlanIds.includes(plan.id);
                return (
                  <div
                    key={plan.id}
                    className={`inline-flex items-center rounded-lg border text-xs transition ${
                      isCompared
                        ? 'border-slate-900/20 bg-stone-100/90 shadow-2xs dark:border-slate-600 dark:bg-slate-800'
                        : 'border-stone-200/90 bg-white hover:bg-stone-50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onToggleCompare(plan.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-800 dark:text-slate-100"
                      title={
                        isCompared
                          ? 'Hide overlay from chart'
                          : 'Overlay this plan on the cash-flow chart'
                      }
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: plan.color }}
                      />
                      <span className="max-w-[180px] truncate">{plan.name}</span>
                      {isCompared && (
                        <Check className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                      )}
                    </button>

                    <div className="flex items-center border-l border-stone-200/80 pr-1 dark:border-slate-700/80">
                      <button
                        type="button"
                        onClick={() => onApplyPlan(plan.id)}
                        className="p-1 text-slate-400 transition hover:text-teal-600 dark:hover:text-teal-400"
                        title={`Apply "${plan.name}" as active decisions`}
                        aria-label={`Apply ${plan.name}`}
                      >
                        <Play className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePlan(plan.id)}
                        className="p-1 text-slate-400 transition hover:text-rose-600 dark:hover:text-rose-400"
                        title={`Delete "${plan.name}"`}
                        aria-label={`Delete ${plan.name}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setComposerOpen((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-stone-200/90 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          {composerOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          <span>{composerOpen ? 'Cancel' : 'Save Plan'}</span>
        </button>
      </div>

      {/* Inline Save Current Plan Form */}
      {composerOpen && (
        <form
          onSubmit={handleSave}
          className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-stone-200/80 bg-stone-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/60"
        >
          <input
            type="text"
            required
            autoFocus
            value={planName}
            onChange={(e) => setPlanName(e.target.value)}
            placeholder="Plan name (e.g. Plan C: Aggressive Debt Payoff)"
            className="min-w-[180px] flex-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          <div className="flex items-center gap-1.5">
            {PLAN_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setPlanColor(c)}
                className={`h-5 w-5 rounded-full transition ${
                  planColor === c
                    ? 'ring-2 ring-slate-900 ring-offset-1 dark:ring-white dark:ring-offset-slate-900'
                    : 'opacity-70 hover:opacity-100'
                }`}
                style={{ backgroundColor: c }}
                aria-label={`Select plan color ${c}`}
              />
            ))}
          </div>
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            Save Snapshot
          </button>
        </form>
      )}

      {/* Side-by-Side Comparison Strip when >= 1 plan is overlaid */}
      {comparedPlans.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200/70 bg-stone-50/55 dark:border-slate-800 dark:bg-slate-900/45">
          <table className="w-full min-w-[440px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200/70 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="py-2 pl-3 pr-2">Plan</th>
                <th className="py-2 px-2 text-right">Safe Today</th>
                <th className="py-2 px-2 text-right">Lowest Point</th>
                <th className="py-2 px-2 text-right">Tight Days</th>
                <th className="py-2 pl-2 pr-3 text-right">End Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200/60 dark:divide-slate-800/80">
              {/* Current Active Scenario */}
              <tr className="bg-white/75 dark:bg-[#0f1623]/75">
                <td className="py-2 pl-3 pr-2 font-semibold text-slate-900 dark:text-white">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-teal-600 dark:bg-teal-400" />
                    Current Plan
                  </span>
                </td>
                <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                  {formatCurrency(currentSimulation.summary.safeToSpendToday, currency, {
                    decimals: 0,
                  })}
                </td>
                <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {formatCurrency(currentSimulation.summary.scenarioMinBalance, currency, {
                    decimals: 0,
                  })}
                </td>
                <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {currentSimulation.summary.crunchDayCount}d
                </td>
                <td className="py-2 pl-2 pr-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatCurrency(currentSimulation.summary.endScenarioBalance, currency, {
                    decimals: 0,
                  })}
                </td>
              </tr>

              {/* Compared Saved Plans */}
              {comparedPlans.map(({ plan, result }) => (
                <tr key={plan.id} className="bg-white/40 dark:bg-transparent">
                  <td className="py-2 pl-3 pr-2 font-medium text-slate-800 dark:text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: plan.color }}
                      />
                      <span className="max-w-[180px] truncate">{plan.name}</span>
                    </span>
                  </td>
                  <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                    {formatCurrency(result.summary.safeToSpendToday, currency, {
                      decimals: 0,
                    })}
                  </td>
                  <td
                    className={`py-2 px-2 text-right font-mono tabular-nums ${
                      result.summary.scenarioMinBalance < 0
                        ? 'font-semibold text-rose-600 dark:text-rose-400'
                        : result.summary.scenarioMinBalance < result.summary.safetyBuffer
                          ? 'font-semibold text-amber-700 dark:text-amber-400'
                          : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {formatCurrency(result.summary.scenarioMinBalance, currency, {
                      decimals: 0,
                    })}
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {result.summary.crunchDayCount}d
                  </td>
                  <td className="py-2 pl-2 pr-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatCurrency(result.summary.endScenarioBalance, currency, {
                      decimals: 0,
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
