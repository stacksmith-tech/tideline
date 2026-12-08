import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Flame,
  Pencil,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { todayIso } from '../data/samples';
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
  onOpenReconcile: () => void;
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
  onOpenReconcile,
  onJumpToPriceHikes,
  onSelectDate,
}: KpiStripProps) {
  const { summary, points } = simulation;
  const currency = settings.currency;
  const today = todayIso();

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

  const isOverdraft = summary.scenarioMinBalance < 0;
  const isCrunch = !isOverdraft && summary.scenarioMinBalance < summary.safetyBuffer;
  const safeToSpend = summary.safeToSpendToday;
  const netImpact = summary.netScenarioImpact;

  return (
    <section
      aria-label="Key cash-flow indicators"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {/* Card 1 (Hero): Safe to Spend Today + Projected Low */}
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
            ? 'border-rose-200/90 bg-rose-50/45 hover:border-rose-300 dark:border-rose-900/70 dark:bg-rose-950/25'
            : isCrunch
              ? 'border-amber-200/90 bg-amber-50/45 hover:border-amber-300 dark:border-amber-900/70 dark:bg-amber-950/25'
              : 'border-teal-200/80 bg-gradient-to-br from-teal-50/55 via-white to-white hover:border-teal-300 dark:border-teal-900/60 dark:from-teal-950/30 dark:via-[#0f1623] dark:to-[#0f1623] dark:hover:border-teal-800'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-teal-800 dark:text-teal-300">
            Safe to Spend Today
          </span>
          {isOverdraft ? (
            <ShieldAlert className="h-4 w-4 text-rose-500" />
          ) : isCrunch ? (
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          ) : (
            <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          )}
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          <span
            className={`text-2xl font-bold tracking-tight tabular-nums ${
              isOverdraft
                ? 'text-rose-600 dark:text-rose-400'
                : isCrunch
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-teal-700 dark:text-teal-300'
            }`}
          >
            {formatCurrency(safeToSpend, currency, { decimals: 0 })}
          </span>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            above {formatCurrency(summary.safetyBuffer, currency, { decimals: 0 })} buffer
          </span>
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-stone-200/60 pt-2.5 text-xs dark:border-slate-800/80">
          <span className="text-slate-500 dark:text-slate-400">
            Projected low ({settings.horizonDays}d)
          </span>
          <span
            className={`font-mono font-semibold tabular-nums ${
              isOverdraft
                ? 'text-rose-600 dark:text-rose-400'
                : isCrunch
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-800 dark:text-slate-200'
            }`}
          >
            {formatCurrency(summary.scenarioMinBalance, currency, { decimals: 0 })}{' '}
            <span className="font-sans text-[10px] font-normal text-slate-400">
              {formatShortDate(summary.scenarioMinDate)}
            </span>
          </span>
        </div>
      </div>

      {/* Card 2: Starting Balance + 5-Second Check-In + Editable Safety Buffer */}
      <div className="group rounded-2xl border border-stone-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-stone-300 dark:border-slate-800/90 dark:bg-[#0f1623] dark:hover:border-slate-700">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Wallet className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            Starting Balance
          </span>
          <button
            type="button"
            onClick={onOpenReconcile}
            className="inline-flex items-center gap-1 rounded-md border border-stone-200/90 bg-stone-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-teal-700 dark:hover:bg-teal-950/60 dark:hover:text-teal-300"
            title="5-second balance check-in against your bank"
          >
            <RefreshCw className="h-2.5 w-2.5" />
            Check-In
          </button>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          {editingBalance ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitBalanceEdit();
              }}
              className="flex flex-1 items-center gap-1.5"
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
              className="flex items-baseline gap-1.5 text-left transition hover:text-teal-700 dark:hover:text-teal-400"
              title="Click to edit starting checking balance"
            >
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-slate-50">
                {formatCurrency(settings.startingBalance, currency, { decimals: 2 })}
              </span>
              <Pencil className="h-3.5 w-3.5 text-slate-400 opacity-60 transition group-hover:opacity-100" />
            </button>
          )}

          {settings.lastReconciledAt && !editingBalance && (
            <span
              className="shrink-0 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-medium text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
              title={
                settings.lastReconciledVariance !== undefined
                  ? `Variance at check-in: ${formatSignedCurrency(settings.lastReconciledVariance, currency, { decimals: 2 })}`
                  : undefined
              }
            >
              {settings.lastReconciledAt === today
                ? 'Checked in today'
                : `Synced ${formatShortDate(settings.lastReconciledAt)}`}
            </span>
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
