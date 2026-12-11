import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  formatCurrencyExact,
  formatFullDate,
  formatSignedCurrency,
  todayIso,
} from '../state/format';
import type { ReconcileOptions } from '../state/useTideLine';

interface ReconcileModalProps {
  open: boolean;
  onClose: () => void;
  expectedBalance: number;
  currency: string;
  lastReconciledAt?: string;
  onReconcile: (
    actualBalance: number,
    expectedBalance: number,
    options?: ReconcileOptions,
  ) => void;
}

export function ReconcileModal({
  open,
  onClose,
  expectedBalance,
  currency,
  lastReconciledAt,
  onReconcile,
}: ReconcileModalProps) {
  const [actualStr, setActualStr] = useState('');
  const [bumpWeekly, setBumpWeekly] = useState(false);
  const [logAsSpend, setLogAsSpend] = useState(false);
  const today = todayIso();

  useEffect(() => {
    if (open) {
      setActualStr(expectedBalance.toFixed(2));
      setBumpWeekly(false);
      setLogAsSpend(false);
    }
  }, [open, expectedBalance]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const parsedActual = Number.parseFloat(actualStr);
  const valid = Number.isFinite(parsedActual);
  const variance = valid
    ? Math.round((parsedActual - expectedBalance) * 100) / 100
    : 0;
  const isAhead = variance > 0.005;
  const isBehind = variance < -0.005;
  const suggestedWeeklyBump =
    variance < -5
      ? Math.max(5, Math.min(150, Math.round(Math.abs(variance) / 4 / 5) * 5))
      : 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onReconcile(parsedActual, expectedBalance, {
      bumpWeeklySpend: bumpWeekly && suggestedWeeklyBump > 0 ? suggestedWeeklyBump : 0,
      logDifferenceAsSpend: logAsSpend && isBehind,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reconcile-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-stone-200/90 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-700/80 dark:bg-[#0f1623]">
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-stone-300 sm:hidden dark:bg-slate-700" />
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400">
              <RefreshCw className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="reconcile-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-50"
              >
                Balance Check-In
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Keep your plan accurate · {formatFullDate(today)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close check-in modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5"
        >
          {/* Expected Balance Reference */}
          <div className="flex items-center justify-between rounded-xl border border-stone-200/80 bg-stone-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Expected checking balance today
              </div>
              {lastReconciledAt && (
                <div className="mt-0.5 text-[10px] text-slate-400 dark:text-slate-500">
                  Last checked in {lastReconciledAt === today ? 'today' : lastReconciledAt}
                </div>
              )}
            </div>
            <span className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatCurrencyExact(expectedBalance, currency)}
            </span>
          </div>

          {/* Actual Checking Balance Input */}
          <div>
            <label
              htmlFor="reconcile-actual-input"
              className="block text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              Actual checking balance right now
            </label>
            <div className="relative mt-2">
              <Wallet className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-teal-600 dark:text-teal-400" />
              <span className="pointer-events-none absolute left-11 top-1/2 -translate-y-1/2 text-2xl font-semibold text-slate-400">
                $
              </span>
              <input
                id="reconcile-actual-input"
                type="number"
                inputMode="decimal"
                step="0.01"
                autoFocus
                required
                value={actualStr}
                onChange={(e) => setActualStr(e.target.value)}
                className="w-full rounded-xl border border-stone-200/90 bg-stone-50/70 py-3 pl-16 pr-4 font-mono text-2xl font-semibold tabular-nums text-slate-900 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
          </div>

          {/* Live Variance Readout */}
          {valid && (
            <div
              className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                isAhead
                  ? 'border-teal-200/80 bg-teal-50/75 text-teal-900 dark:border-teal-800/60 dark:bg-teal-950/45 dark:text-teal-200'
                  : isBehind
                    ? 'border-amber-200/90 bg-amber-50/80 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/45 dark:text-amber-200'
                    : 'border-stone-200/80 bg-stone-50/75 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {isAhead ? (
                  <TrendingUp className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                ) : isBehind ? (
                  <TrendingDown className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                )}
                <span>
                  {isAhead
                    ? `${formatSignedCurrency(variance, currency, { decimals: 2 })} ahead of plan`
                    : isBehind
                      ? `${formatSignedCurrency(variance, currency, { decimals: 2 })} behind plan`
                      : 'Right on track with your plan!'}
                </span>
              </span>
            </div>
          )}

          {/* Self-Calibrating Variance Options when behind */}
          {valid && isBehind && (
            <div className="space-y-2 rounded-xl border border-amber-200/70 bg-amber-50/45 p-3 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
              {suggestedWeeklyBump > 0 && (
                <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-800 dark:text-slate-100">
                  <input
                    type="checkbox"
                    checked={bumpWeekly}
                    onChange={(e) => setBumpWeekly(e.target.checked)}
                    className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>
                    Also bump weekly everyday spend (+${suggestedWeeklyBump}/wk)
                  </span>
                </label>
              )}
              <label className="flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={logAsSpend}
                  onChange={(e) => setLogAsSpend(e.target.checked)}
                  className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                />
                <span>
                  Log {formatCurrencyExact(Math.abs(variance), currency)} difference as a spend
                </span>
              </label>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!valid}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-45 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <span>Sync Today&apos;s Balance</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
