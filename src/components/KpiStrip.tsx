import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Flame,
  Pencil,
  ShieldAlert,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import {
  formatCurrency,
  formatShortDate,
  formatSignedCurrency,
} from '../state/format';
import type {
  AppSettings,
  PriceHikeAlert,
  SimulationResult,
  WhatIfItem,
} from '../types/domain';

interface KpiStripProps {
  settings: AppSettings;
  simulation: SimulationResult;
  whatIfItems: readonly WhatIfItem[];
  priceHikes: readonly PriceHikeAlert[];
  onUpdateStartingBalance: (balance: number) => void;
  onUpdateSafetyBuffer: (buffer: number) => void;
  onJumpToPriceHikes: () => void;
  onSelectDate?: (isoDate: string) => void;
}

export function KpiStrip({
  settings,
  simulation,
  whatIfItems,
  priceHikes,
  onUpdateStartingBalance,
  onUpdateSafetyBuffer,
  onJumpToPriceHikes,
  onSelectDate,
}: KpiStripProps) {
  const { summary, points } = simulation;
  const currency = settings.currency;

  const [editingBalance, setEditingBalance] = useState(false);
  const [balanceDraft, setBalanceDraft] = useState('');
  const [editingBuffer, setEditingBuffer] = useState(false);
  const [bufferDraft, setBufferDraft] = useState('');

  const activeWhatIfCount = whatIfItems.filter((w) => w.enabled).length;
  const baselineCrunchDays = points.filter((p) => p.isBaselineCrunch).length;
  const overdraftDays = points.filter((p) => p.isOverdraft).length;

  const startBalanceEdit = () => {
    setBalanceDraft(String(settings.startingBalance));
    setEditingBalance(true);
  };

  const commitBalanceEdit = () => {
    const parsed = Number.parseFloat(balanceDraft.replace(/[^0-9.-]/g, ''));
    if (Number.isFinite(parsed)) {
      onUpdateStartingBalance(Math.round(parsed * 100) / 100);
    }
    setEditingBalance(false);
  };

  const startBufferEdit = () => {
    setBufferDraft(String(settings.safetyBuffer));
    setEditingBuffer(true);
  };

  const commitBufferEdit = () => {
    const parsed = Number.parseFloat(bufferDraft.replace(/[^0-9.-]/g, ''));
    if (Number.isFinite(parsed) && parsed >= 0) {
      onUpdateSafetyBuffer(Math.round(parsed * 100) / 100);
    }
    setEditingBuffer(false);
  };

  // Projected Low status
  const minHeadroom = summary.scenarioMinBalance - summary.safetyBuffer;
  const isOverdraft = summary.scenarioMinBalance < 0;
  const isCrunch = !isOverdraft && summary.scenarioMinBalance < summary.safetyBuffer;

  const netImpact = summary.netScenarioImpact;

  return (
    <section
      aria-label="Key cash-flow indicators"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {/* Card 1: Starting Balance + Editable Safety Buffer */}
      <div className="group rounded-2xl border border-stone-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-stone-300 dark:border-slate-800/90 dark:bg-[#0f1623] dark:hover:border-slate-700">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Starting Balance
          </span>
          <Wallet className="h-4 w-4 text-slate-400 dark:text-slate-500" />
        </div>

        <div className="mt-2">
          {editingBalance ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitBalanceEdit();
              }}
              className="flex items-center gap-1.5"
            >
              <span className="text-lg font-semibold text-slate-400">$</span>
              <input
                type="number"
                step="0.01"
                autoFocus
                value={balanceDraft}
                onChange={(e) => setBalanceDraft(e.target.value)}
                onBlur={commitBalanceEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingBalance(false);
                }}
                className="w-full rounded-lg border border-teal-500 bg-stone-50 px-2 py-0.5 text-xl font-semibold tabular-nums text-slate-900 outline-none dark:bg-slate-900 dark:text-white"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={startBalanceEdit}
              className="flex items-baseline gap-2 text-left transition hover:text-teal-700 dark:hover:text-teal-400"
              title="Click to edit starting checking balance"
            >
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-slate-50">
                {formatCurrency(settings.startingBalance, currency, { decimals: 2 })}
              </span>
              <Pencil className="h-3.5 w-3.5 text-slate-400 opacity-60 transition group-hover:opacity-100" />
            </button>
          )}
        </div>

        {/* Inline editable Safety Buffer */}
        <div className="mt-2.5 flex items-center justify-between border-t border-stone-100 pt-2.5 text-xs dark:border-slate-800/80">
          <span className="text-slate-500 dark:text-slate-400">Safety buffer</span>
          {editingBuffer ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitBufferEdit();
              }}
              className="flex items-center gap-1"
            >
              <span className="text-slate-400">$</span>
              <input
                type="number"
                step="25"
                min="0"
                autoFocus
                value={bufferDraft}
                onChange={(e) => setBufferDraft(e.target.value)}
                onBlur={commitBufferEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingBuffer(false);
                }}
                className="w-20 rounded border border-amber-500 bg-stone-50 px-1.5 py-0.5 text-right text-xs font-semibold tabular-nums text-slate-900 outline-none dark:bg-slate-900 dark:text-white"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={startBufferEdit}
              className="inline-flex items-center gap-1 rounded-md bg-amber-50/80 px-2 py-0.5 font-medium tabular-nums text-amber-800 transition hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50"
              title="Click to edit safety buffer threshold (or drag line on chart)"
            >
              <span>{formatCurrency(settings.safetyBuffer, currency, { decimals: 0 })}</span>
              <Pencil className="h-2.5 w-2.5 opacity-70" />
            </button>
          )}
        </div>
      </div>

      {/* Card 2: Projected Low */}
      <div
        onClick={() => onSelectDate?.(summary.scenarioMinDate)}
        role={onSelectDate ? 'button' : undefined}
        tabIndex={onSelectDate ? 0 : undefined}
        onKeyDown={(e) => {
          if (onSelectDate && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onSelectDate(summary.scenarioMinDate);
          }
        }}
        className={`rounded-2xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition ${
          onSelectDate ? 'cursor-pointer' : ''
        } ${
          isOverdraft
            ? 'border-rose-200/90 bg-rose-50/35 hover:border-rose-300 dark:border-rose-900/70 dark:bg-rose-950/20'
            : isCrunch
              ? 'border-amber-200/90 bg-amber-50/35 hover:border-amber-300 dark:border-amber-900/70 dark:bg-amber-950/20'
              : 'border-stone-200/80 bg-white hover:border-stone-300 dark:border-slate-800/90 dark:bg-[#0f1623] dark:hover:border-slate-700'
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Projected Low ({settings.horizonDays}d)
          </span>
          <TrendingDown
            className={`h-4 w-4 ${
              isOverdraft
                ? 'text-rose-500'
                : isCrunch
                  ? 'text-amber-500'
                  : 'text-teal-500'
            }`}
          />
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          <span
            className={`text-2xl font-semibold tracking-tight tabular-nums ${
              isOverdraft
                ? 'text-rose-600 dark:text-rose-400'
                : isCrunch
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-900 dark:text-slate-50'
            }`}
          >
            {formatCurrency(summary.scenarioMinBalance, currency, { decimals: 0 })}
          </span>
          <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
            on {formatShortDate(summary.scenarioMinDate)}
          </span>
        </div>

        <div className="mt-2.5 flex items-center justify-between border-t border-stone-200/60 pt-2.5 text-xs dark:border-slate-800/80">
          {isOverdraft ? (
            <span className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
              <ShieldAlert className="h-3.5 w-3.5" />
              Overdraft by {formatCurrency(Math.abs(summary.scenarioMinBalance), currency, { decimals: 0 })}
            </span>
          ) : isCrunch ? (
            <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5" />
              {formatCurrency(Math.abs(minHeadroom), currency, { decimals: 0 })} below buffer
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              +{formatCurrency(minHeadroom, currency, { decimals: 0 })} above buffer
            </span>
          )}
          <span className="tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
            Base: {formatCurrency(summary.baselineMinBalance, currency, { decimals: 0 })}
          </span>
        </div>
      </div>

      {/* Card 3: Cash-Crunch Status */}
      <div
        onClick={() => {
          const focusDate = summary.firstOverdraftDate ?? summary.firstCrunchDate;
          if (focusDate && onSelectDate) onSelectDate(focusDate);
        }}
        role={summary.firstCrunchDate && onSelectDate ? 'button' : undefined}
        className={`rounded-2xl border border-stone-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-stone-300 dark:border-slate-800/90 dark:bg-[#0f1623] dark:hover:border-slate-700 ${
          summary.firstCrunchDate && onSelectDate ? 'cursor-pointer' : ''
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Cash-Crunch Status
          </span>
          {summary.crunchDayCount === 0 ? (
            <CheckCircle2 className="h-4 w-4 text-teal-500" />
          ) : overdraftDays > 0 ? (
            <ShieldAlert className="h-4 w-4 text-rose-500" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          )}
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          {summary.crunchDayCount === 0 ? (
            <>
              <span className="text-2xl font-semibold tracking-tight text-teal-700 dark:text-teal-400">
                All Clear
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                0 crunch days
              </span>
            </>
          ) : (
            <>
              <span
                className={`text-2xl font-semibold tracking-tight tabular-nums ${
                  overdraftDays > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {summary.crunchDayCount}{' '}
                <span className="text-base font-medium">
                  {summary.crunchDayCount === 1 ? 'day' : 'days'}
                </span>
              </span>
              {summary.firstCrunchDate && (
                <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                  first {formatShortDate(summary.firstCrunchDate)}
                </span>
              )}
            </>
          )}
        </div>

        <div className="mt-2.5 flex items-center justify-between border-t border-stone-100 pt-2.5 text-xs dark:border-slate-800/80">
          {overdraftDays > 0 ? (
            <span className="font-medium tabular-nums text-rose-600 dark:text-rose-400">
              {overdraftDays}d below $0
            </span>
          ) : summary.crunchDayCount > 0 ? (
            <span className="text-amber-700 dark:text-amber-400">
              Below buffer · $0 safe
            </span>
          ) : (
            <span className="text-teal-700 dark:text-teal-400">
              Stays above buffer
            </span>
          )}
          <span className="tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
            Baseline: {baselineCrunchDays}d
          </span>
        </div>
      </div>

      {/* Card 4: Scenario Net Impact + Price Hikes Pill */}
      <div className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-stone-300 dark:border-slate-800/90 dark:bg-[#0f1623] dark:hover:border-slate-700">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Scenario Net Impact
          </span>
          {netImpact >= 0 ? (
            <ArrowUpRight className="h-4 w-4 text-teal-500" />
          ) : (
            <ArrowDownRight className="h-4 w-4 text-rose-500" />
          )}
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          <span
            className={`text-2xl font-semibold tracking-tight tabular-nums ${
              Math.abs(netImpact) < 0.5
                ? 'text-slate-900 dark:text-slate-50'
                : netImpact > 0
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatSignedCurrency(netImpact, currency, { decimals: 0 })}
          </span>
          <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {activeWhatIfCount} active What-If{activeWhatIfCount === 1 ? '' : 's'}
          </span>
        </div>

        <div className="mt-2.5 flex items-center justify-between border-t border-stone-100 pt-2.5 text-xs dark:border-slate-800/80">
          <span className="tabular-nums text-slate-500 dark:text-slate-400">
            End: {formatCurrency(summary.endScenarioBalance, currency, { decimals: 0 })}
          </span>

          {priceHikes.length > 0 ? (
            <button
              type="button"
              onClick={onJumpToPriceHikes}
              className="inline-flex items-center gap-1 rounded-full border border-rose-200/90 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
            >
              <Flame className="h-3 w-3" />
              {priceHikes.length} Price Hike{priceHikes.length === 1 ? '' : 's'}
            </button>
          ) : (
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              No price hikes
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
