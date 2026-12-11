import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Receipt,
  Sparkles,
} from 'lucide-react';
import { formatCurrency, formatShortDate } from '../state/format';
import type { WeekAheadSummary } from '../engine';

interface WeekAheadCardProps {
  weekAhead: WeekAheadSummary;
  currency: string;
  onSelectDate?: (isoDate: string) => void;
}

export function WeekAheadCard({
  weekAhead,
  currency,
  onSelectDate,
}: WeekAheadCardProps) {
  return (
    <section
      aria-label="This week ahead"
      className="rounded-2xl border border-stone-200/80 bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-4 sm:py-3 dark:border-slate-800/90 dark:bg-[#0f1623]"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          <CalendarClock className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          <span>This Week Ahead</span>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-4">
          {/* 1. Next Payday */}
          <button
            type="button"
            disabled={!weekAhead.nextPayday || !onSelectDate}
            onClick={() => {
              if (weekAhead.nextPayday && onSelectDate) {
                onSelectDate(weekAhead.nextPayday.date);
              }
            }}
            className="flex min-w-0 flex-col items-start rounded-lg bg-stone-50/80 px-2.5 py-1.5 text-left transition hover:bg-stone-100/80 disabled:cursor-default sm:flex-row sm:items-center sm:gap-1.5 sm:bg-transparent sm:p-0 dark:bg-slate-900/60 sm:dark:bg-transparent"
          >
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 sm:text-xs dark:text-slate-400">
              <Sparkles className="hidden h-3 w-3 text-teal-500 sm:inline" />
              Payday
            </span>
            {weekAhead.nextPayday ? (
              <span className="truncate font-mono text-xs font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                +{formatCurrency(weekAhead.nextPayday.amount, currency, { decimals: 0 })}{' '}
                <span className="font-sans text-[10px] font-normal text-slate-400">
                  {formatShortDate(weekAhead.nextPayday.date)}
                </span>
              </span>
            ) : (
              <span className="text-[11px] text-slate-400">None in 14d</span>
            )}
          </button>

          {/* 2. Bills Due (7d) */}
          <div className="flex min-w-0 flex-col items-start rounded-lg bg-stone-50/80 px-2.5 py-1.5 sm:flex-row sm:items-center sm:gap-1.5 sm:bg-transparent sm:p-0 dark:bg-slate-900/60 sm:dark:bg-transparent">
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 sm:text-xs dark:text-slate-400">
              <Receipt className="hidden h-3 w-3 text-slate-400 sm:inline" />
              Bills (7d)
            </span>
            <span className="truncate font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {weekAhead.billsDueCount > 0 ? (
                <>
                  {formatCurrency(weekAhead.billsDueTotal, currency, { decimals: 0 })}{' '}
                  <span className="font-sans text-[10px] font-normal text-slate-400">
                    ({weekAhead.billsDueCount})
                  </span>
                </>
              ) : (
                <span className="font-sans text-teal-700 dark:text-teal-400">$0 due</span>
              )}
            </span>
          </div>

          {/* 3. Safe Today / Tight Days */}
          <div className="flex min-w-0 flex-col items-start rounded-lg bg-stone-50/80 px-2.5 py-1.5 sm:flex-row sm:items-center sm:gap-1.5 sm:bg-transparent sm:p-0 dark:bg-slate-900/60 sm:dark:bg-transparent">
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 sm:text-xs dark:text-slate-400">
              {weekAhead.tightDaysThisWeek > 0 ? (
                <AlertTriangle className="hidden h-3 w-3 text-amber-500 sm:inline" />
              ) : (
                <CheckCircle2 className="hidden h-3 w-3 text-teal-500 sm:inline" />
              )}
              {weekAhead.tightDaysThisWeek > 0 ? 'Tight' : 'Safe Today'}
            </span>
            {weekAhead.tightDaysThisWeek > 0 ? (
              <span className="font-mono text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                {weekAhead.tightDaysThisWeek}d this wk
              </span>
            ) : (
              <span className="font-mono text-xs font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                {formatCurrency(weekAhead.safeToSpendToday, currency, { decimals: 0 })}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
