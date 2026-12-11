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
import {
  diffDaysIso,
  formatCompactCurrency,
  formatCurrency,
  formatShortDate,
  formatSignedCurrency,
  todayIso,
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

  const daysSinceCheckIn = settings.lastReconciledAt
    ? diffDaysIso(settings.lastReconciledAt, today)
    : null;
  const isCheckInStale =
    daysSinceCheckIn === null || daysSinceCheckIn >= 3;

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
  const isTight = !isOverdraft && summary.scenarioMinBalance < summary.safetyBuffer;
  const safeToSpend = summary.safeToSpendToday;
  const netImpact = summary.netScenarioImpact;

  const lookAheadLabel =
    settings.horizonDays === 365
      ? '1 yr'
      : settings.horizonDays === 180
        ? '6 mo'
        : '3 mo';

  const showTightCardOnMobile = summary.crunchDayCount > 0 || activeWhatIfCount > 0;
  const showImpactCardOnMobile = activeWhatIfCount > 0 || priceHikes.length > 0;

  return (
    <section
      aria-label="Key money indicators"
      className="grid grid-cols-2 gap-2.5 sm:gap-3.5 lg:grid-cols-4"
    >
      {/* Card 1 (Hero): Safe to Spend Today + Lowest Point */}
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
        className={`rounded-2xl border p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition sm:p-4 ${
          onSelectDate ? 'cursor-pointer' : ''
        } ${
          isOverdraft
            ? 'border-rose-200/90 bg-rose-50/45 hover:border-rose-300 dark:border-rose-900/70 dark:bg-rose-950/25'
            : isTight
              ? 'border-amber-200/90 bg-amber-50/45 hover:border-amber-300 dark:border-amber-900/70 dark:bg-amber-950/25'
              : 'border-teal-200/80 bg-gradient-to-br from-teal-50/55 via-white to-white hover:border-teal-300 dark:border-teal-900/60 dark:from-teal-950/30 dark:via-[#0f1623] dark:to-[#0f1623] dark:hover:border-teal-800'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate text-[11px] font-semibold text-teal-800 sm:text-xs dark:text-teal-300">
            Safe to Spend
          </span>
          {isOverdraft ? (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-500 sm:h-4 sm:w-4" />
          ) : isTight ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500 sm:h-4 sm:w-4" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-teal-600 sm:h-4 sm:w-4 dark:text-teal-400" />
          )}
        </div>

        <div className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 sm:mt-2">
          <span
            className={`text-xl font-bold tracking-tight tabular-nums sm:text-2xl ${
              isOverdraft
                ? 'text-rose-600 dark:text-rose-400'
                : isTight
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-teal-700 dark:text-teal-300'
            }`}
          >
            {formatCurrency(safeToSpend, currency, { decimals: 0 })}
          </span>
          <span className="hidden text-[11px] font-medium text-slate-500 sm:inline dark:text-slate-400">
            above {formatCurrency(summary.safetyBuffer, currency, { decimals: 0 })} floor
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-stone-200/60 pt-2 text-[11px] sm:mt-2.5 sm:pt-2.5 sm:text-xs dark:border-slate-800/80">
          <span className="text-slate-500 dark:text-slate-400">
            Low ({lookAheadLabel})
          </span>
          <span
            className={`font-mono font-semibold tabular-nums ${
              isOverdraft
                ? 'text-rose-600 dark:text-rose-400'
                : isTight
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-slate-800 dark:text-slate-200'
            }`}
          >
            {formatCurrency(summary.scenarioMinBalance, currency, { decimals: 0 })}{' '}
            <span className="hidden font-sans text-[10px] font-normal text-slate-400 sm:inline">
              {formatShortDate(summary.scenarioMinDate)}
            </span>
          </span>
        </div>
      </div>

      {/* Card 2: Checking Balance + Balance Check-In + Editable Comfort Floor */}
      <div className="group rounded-2xl border border-stone-200/80 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-stone-300 sm:p-4 dark:border-slate-800/90 dark:bg-[#0f1623] dark:hover:border-slate-700">
        <div className="flex items-center justify-between gap-1">
          <span className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] font-medium text-slate-500 sm:text-xs dark:text-slate-400">
            <Wallet className="hidden h-3.5 w-3.5 shrink-0 text-slate-400 sm:inline dark:text-slate-500" />
            <span className="truncate">Checking</span>
          </span>
          <button
            type="button"
            onClick={onOpenReconcile}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition sm:px-2 sm:text-[11px] ${
              isCheckInStale
                ? 'border-teal-200/90 bg-teal-50/85 text-teal-800 hover:bg-teal-100 dark:border-teal-800/70 dark:bg-teal-950/60 dark:text-teal-300'
                : 'border-stone-200/90 bg-stone-50 text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
            title="Quick balance check-in against your bank"
          >
            <RefreshCw className="h-2.5 w-2.5" />
            {isCheckInStale
              ? `Still ~${formatCompactCurrency(settings.startingBalance, currency)}?`
              : 'Check-In'}
          </button>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 sm:mt-2">
          {editingBalance ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitBalanceEdit();
              }}
              className="flex flex-1 items-center gap-1"
            >
              <span className="text-base font-semibold text-slate-400 sm:text-lg">$</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                autoFocus
                value={balanceDraft}
                onChange={(e) => setBalanceDraft(e.target.value)}
                onBlur={commitBalanceEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingBalance(false);
                }}
                className="w-full rounded-lg border border-teal-500 bg-stone-50 px-1.5 py-0.5 text-lg font-semibold tabular-nums text-slate-900 outline-none sm:px-2 sm:text-xl dark:bg-slate-900 dark:text-white"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={startBalanceEdit}
              className="flex min-w-0 items-baseline gap-1 text-left transition hover:text-teal-700 dark:hover:text-teal-400"
              title="Tap to edit checking balance"
            >
              <span className="truncate text-xl font-semibold tracking-tight tabular-nums text-slate-900 sm:text-2xl dark:text-slate-50">
                {formatCurrency(settings.startingBalance, currency, { decimals: 2 })}
              </span>
              <Pencil className="hidden h-3.5 w-3.5 shrink-0 text-slate-400 opacity-60 transition group-hover:opacity-100 sm:inline" />
            </button>
          )}

          {settings.lastReconciledAt && !editingBalance && !isCheckInStale && (
            <span className="hidden shrink-0 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-medium text-teal-700 sm:inline-block dark:bg-teal-950/60 dark:text-teal-300">
              {settings.lastReconciledAt === today
                ? 'Checked in today'
                : `Synced ${formatShortDate(settings.lastReconciledAt)}`}
            </span>
          )}
        </div>

        {/* Inline editable Comfort Floor */}
        <div className="mt-2 flex items-center justify-between gap-1 border-t border-stone-100 pt-2 text-[11px] sm:mt-2.5 sm:pt-2.5 sm:text-xs dark:border-slate-800/80">
          <span className="truncate text-slate-500 dark:text-slate-400">
            Comfort floor
          </span>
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
                inputMode="decimal"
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
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-50/80 px-1.5 py-0.5 font-medium tabular-nums text-amber-800 transition hover:bg-amber-100 sm:px-2 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50"
              title="Tap to edit your comfort floor (or drag the line on the chart)"
            >
              <span>{formatCurrency(settings.safetyBuffer, currency, { decimals: 0 })}</span>
              <Pencil className="h-2.5 w-2.5 opacity-70" />
            </button>
          )}
        </div>
      </div>

      {/* Card 3: Tight Days (progressive disclosure on mobile when All Good + 0 active decisions) */}
      <div
        onClick={() => {
          const focusDate = summary.firstOverdraftDate ?? summary.firstCrunchDate;
          if (focusDate && onSelectDate) onSelectDate(focusDate);
        }}
        role={summary.firstCrunchDate && onSelectDate ? 'button' : undefined}
        className={`${
          showTightCardOnMobile ? 'block' : 'hidden md:block'
        } rounded-2xl border border-stone-200/80 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-stone-300 sm:p-4 dark:border-slate-800/90 dark:bg-[#0f1623] dark:hover:border-slate-700 ${
          summary.firstCrunchDate && onSelectDate ? 'cursor-pointer' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="truncate text-[11px] font-medium text-slate-500 sm:text-xs dark:text-slate-400">
            Tight Days
          </span>
          {summary.crunchDayCount === 0 ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-500 sm:h-4 sm:w-4" />
          ) : overdraftDays > 0 ? (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-500 sm:h-4 sm:w-4" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500 sm:h-4 sm:w-4" />
          )}
        </div>

        <div className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 sm:mt-2">
          {summary.crunchDayCount === 0 ? (
            <>
              <span className="text-xl font-semibold tracking-tight text-teal-700 sm:text-2xl dark:text-teal-400">
                All Good
              </span>
              <span className="hidden text-xs text-slate-500 sm:inline dark:text-slate-400">
                0 tight days
              </span>
            </>
          ) : (
            <>
              <span
                className={`text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${
                  overdraftDays > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {summary.crunchDayCount}{' '}
                <span className="text-sm font-medium sm:text-base">
                  {summary.crunchDayCount === 1 ? 'day' : 'days'}
                </span>
              </span>
              {summary.firstCrunchDate && (
                <span className="text-[10px] font-medium tabular-nums text-slate-500 sm:text-xs dark:text-slate-400">
                  {formatShortDate(summary.firstCrunchDate)}
                </span>
              )}
            </>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between gap-1 border-t border-stone-100 pt-2 text-[11px] sm:mt-2.5 sm:pt-2.5 sm:text-xs dark:border-slate-800/80">
          {overdraftDays > 0 ? (
            <span className="truncate font-medium tabular-nums text-rose-600 dark:text-rose-400">
              {overdraftDays}d below $0
            </span>
          ) : summary.crunchDayCount > 0 ? (
            <span className="truncate text-amber-700 dark:text-amber-400">
              Below floor
            </span>
          ) : (
            <span className="truncate text-teal-700 dark:text-teal-400">
              Above floor
            </span>
          )}
          {activeWhatIfCount > 0 && (
            <span className="shrink-0 tabular-nums text-[10px] text-slate-400 sm:text-[11px] dark:text-slate-500">
              Current: {baselineCrunchDays}d
            </span>
          )}
        </div>
      </div>

      {/* Card 4: Decision Impact + Price Hikes (hidden on mobile when 0 active decisions & 0 hikes) */}
      <div
        className={`${
          showImpactCardOnMobile ? 'block' : 'hidden md:block'
        } rounded-2xl border border-stone-200/80 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-stone-300 sm:p-4 dark:border-slate-800/90 dark:bg-[#0f1623] dark:hover:border-slate-700`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="truncate text-[11px] font-medium text-slate-500 sm:text-xs dark:text-slate-400">
            {activeWhatIfCount > 0 ? 'With Changes' : `In ${lookAheadLabel}`}
          </span>
          {netImpact >= 0 ? (
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-teal-500 sm:h-4 sm:w-4" />
          ) : (
            <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-rose-500 sm:h-4 sm:w-4" />
          )}
        </div>

        <div className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 sm:mt-2">
          {activeWhatIfCount > 0 ? (
            <>
              <span
                className={`text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${
                  Math.abs(netImpact) < 0.5
                    ? 'text-slate-900 dark:text-slate-50'
                    : netImpact > 0
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatSignedCurrency(netImpact, currency, { decimals: 0 })}
              </span>
              <span className="hidden text-xs tabular-nums text-slate-500 sm:inline dark:text-slate-400">
                {activeWhatIfCount} active
              </span>
            </>
          ) : (
            <span className="text-xl font-semibold tracking-tight tabular-nums text-slate-900 sm:text-2xl dark:text-slate-50">
              {formatCurrency(summary.endScenarioBalance, currency, { decimals: 0 })}
            </span>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between gap-1 border-t border-stone-100 pt-2 text-[11px] sm:mt-2.5 sm:pt-2.5 sm:text-xs dark:border-slate-800/80">
          <span className="truncate tabular-nums text-slate-500 dark:text-slate-400">
            {activeWhatIfCount > 0
              ? `End ${formatCurrency(summary.endScenarioBalance, currency, { decimals: 0 })}`
              : 'Projected balance'}
          </span>

          {priceHikes.length > 0 ? (
            <button
              type="button"
              onClick={onJumpToPriceHikes}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-rose-200/90 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 transition hover:bg-rose-100 sm:gap-1 sm:px-2 sm:text-[11px] dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
            >
              <Flame className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
              <span>
                {priceHikes.length}
                <span className="hidden sm:inline">
                  {' '}
                  Hike{priceHikes.length === 1 ? '' : 's'}
                </span>
              </span>
            </button>
          ) : (
            <span className="hidden text-[11px] text-slate-400 sm:inline dark:text-slate-500">
              No hikes
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
