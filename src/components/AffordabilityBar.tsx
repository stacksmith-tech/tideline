import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Plus,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { checkAffordability } from '../engine';
import { formatCurrency, formatShortDate } from '../state/format';
import type {
  AppSettings,
  IsoDate,
  RecurringRule,
  WhatIfItem,
} from '../types/domain';

interface AffordabilityBarProps {
  settings: AppSettings;
  recurringRules: readonly RecurringRule[];
  whatIfItems: readonly WhatIfItem[];
  onAddWhatIf: (item: WhatIfItem) => void;
}

const PRESET_AMOUNTS = [100, 250, 600, 1200];

export function AffordabilityBar({
  settings,
  recurringRules,
  whatIfItems,
  onAddWhatIf,
}: AffordabilityBarProps) {
  const [amountStr, setAmountStr] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [targetDate, setTargetDate] = useState<IsoDate>(settings.balanceAsOfDate);

  useEffect(() => {
    setTargetDate((prev) =>
      prev < settings.balanceAsOfDate ? settings.balanceAsOfDate : prev,
    );
  }, [settings.balanceAsOfDate]);

  const parsedAmount = Math.max(0, Number.parseFloat(amountStr) || 0);
  const currency = settings.currency;
  const isOpen = expanded || parsedAmount > 0;

  const result = useMemo(() => {
    if (parsedAmount <= 0) return null;
    return checkAffordability(
      { settings, recurringRules, whatIfItems },
      parsedAmount,
      targetDate || settings.balanceAsOfDate,
    );
  }, [settings, recurringRules, whatIfItems, parsedAmount, targetDate]);

  const handleAddAsWhatIf = () => {
    if (!result || parsedAmount <= 0) return;
    const chosenDate = result.canAffordOnTargetDate
      ? result.targetDate
      : (result.earliestSafeDate ?? result.targetDate);
    onAddWhatIf({
      id: `wi-afford-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: `Planned Purchase (${formatCurrency(parsedAmount, currency, { decimals: 0 })})`,
      type: 'one_time',
      enabled: true,
      amount: -Math.round(parsedAmount * 100) / 100,
      startDate: chosenDate,
      color: '#0ea5e9',
    });
  };

  const headroom = result
    ? Math.max(0, result.minBalanceIfBoughtOnTarget - settings.safetyBuffer)
    : 0;

  return (
    <section
      aria-label="Can I afford this purchase checker"
      className="rounded-2xl border border-stone-200/80 bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-4 sm:py-3 dark:border-slate-800/90 dark:bg-[#0f1623]"
    >
      {/* Collapsed-by-default single-line prompt */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Can I afford</span>
          </div>

          <div className="relative w-28 sm:w-32">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
              $
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="10"
              value={amountStr}
              onFocus={() => setExpanded(true)}
              onChange={(e) => {
                setAmountStr(e.target.value);
                if (!expanded) setExpanded(true);
              }}
              aria-label="Purchase amount to check"
              placeholder="___"
              className="w-full rounded-lg border border-stone-200/90 bg-stone-50/70 py-1.5 pl-6 pr-2 font-mono text-xs font-semibold tabular-nums text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            ?
          </span>

          {!isOpen && (
            <span className="hidden text-xs text-slate-400 sm:inline dark:text-slate-500">
              Type any price to check if it stays above your comfort floor
            </span>
          )}
        </div>

        {isOpen && (
          <button
            type="button"
            onClick={() => {
              setAmountStr('');
              setExpanded(false);
            }}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-stone-100 hover:text-slate-600 dark:hover:bg-slate-800"
            aria-label="Clear purchase check"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Expanded controls + live verdict once focused or typing */}
      {isOpen && (
        <div className="mt-2.5 flex flex-col gap-2.5 border-t border-stone-100 pt-2.5 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_AMOUNTS.map((preset) => {
              const active = Math.abs(parsedAmount - preset) < 0.01;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmountStr(String(preset))}
                  className={`min-h-[32px] rounded-md border px-2.5 py-1 text-[11px] font-semibold tabular-nums transition ${
                    active
                      ? 'border-teal-400 bg-teal-50 text-teal-800 dark:border-teal-600 dark:bg-teal-950/60 dark:text-teal-300'
                      : 'border-stone-200/90 bg-white text-slate-600 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {formatCurrency(preset, currency, { decimals: 0 })}
                </button>
              );
            })}

            <label className="inline-flex items-center gap-1 rounded-lg border border-stone-200/80 bg-stone-50/60 px-2 py-1 text-[11px] text-slate-500 dark:border-slate-700/80 dark:bg-slate-900/70 dark:text-slate-400">
              <Calendar className="h-3 w-3 shrink-0" />
              <input
                type="date"
                value={targetDate}
                min={settings.balanceAsOfDate}
                onChange={(e) => {
                  if (e.target.value) setTargetDate(e.target.value);
                }}
                aria-label="Target purchase date"
                className="bg-transparent font-mono text-[11px] font-medium tabular-nums text-slate-700 outline-none dark:text-slate-200"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
            {!result ? (
              <span className="text-xs text-slate-400 dark:text-slate-500">
                Pick a preset or type a price to check right now.
              </span>
            ) : result.canAffordOnTargetDate ? (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200/80 bg-teal-50/80 px-3 py-1.5 text-xs font-medium text-teal-900 dark:border-teal-800/60 dark:bg-teal-950/50 dark:text-teal-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                <span>
                  Safe to buy! Keeps at least{' '}
                  <strong className="font-mono font-semibold tabular-nums">
                    {formatCurrency(headroom, currency, { decimals: 0 })}
                  </strong>{' '}
                  above your{' '}
                  <span className="font-mono tabular-nums">
                    {formatCurrency(settings.safetyBuffer, currency, { decimals: 0 })}
                  </span>{' '}
                  comfort floor.
                </span>
              </div>
            ) : result.earliestSafeDate ? (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200/90 bg-amber-50/85 px-3 py-1.5 text-xs font-medium text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/45 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Too tight on{' '}
                  <strong className="tabular-nums">
                    {formatShortDate(result.targetDate)}
                  </strong>{' '}
                  (short{' '}
                  <strong className="font-mono tabular-nums">
                    {formatCurrency(result.shortfall, currency, { decimals: 0 })}
                  </strong>
                  ) — Safe starting{' '}
                  <strong className="tabular-nums text-teal-800 dark:text-teal-300">
                    {formatShortDate(result.earliestSafeDate)}
                  </strong>{' '}
                  (wait {result.daysToWait}d)
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200/90 bg-rose-50/85 px-3 py-1.5 text-xs font-medium text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/45 dark:text-rose-200">
                <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>
                  Dips below your comfort floor by{' '}
                  <strong className="font-mono tabular-nums">
                    {formatCurrency(result.shortfall, currency, { decimals: 0 })}
                  </strong>{' '}
                  across the next {settings.horizonDays} days.
                </span>
              </div>
            )}

            {result && (
              <button
                type="button"
                onClick={handleAddAsWhatIf}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-200/90 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50/70 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-teal-700 dark:hover:bg-teal-950/50 dark:hover:text-teal-300"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Test as Decision</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
