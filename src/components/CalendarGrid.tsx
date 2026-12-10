import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { buildMonthlyCalendarGrid } from '../engine';
import {
  formatCompactCurrency,
  formatCurrency,
  formatSignedCurrency,
} from '../state/format';
import type { IsoDate, SimulationResult } from '../types/domain';

interface CalendarGridProps {
  simulation: SimulationResult;
  currency: string;
  pinnedDate: IsoDate | null;
  onPinDate: (date: IsoDate | null) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface MonthKey {
  year: number;
  month: number;
}

function parseMonthKey(iso: IsoDate): MonthKey {
  const [y, m] = iso.split('-').map(Number);
  return { year: y || new Date().getFullYear(), month: (m || 1) - 1 };
}

export function CalendarGrid({
  simulation,
  currency,
  pinnedDate,
  onPinDate,
}: CalendarGridProps) {
  // Enumerate all months covered by the projection horizon
  const availableMonths = useMemo(() => {
    const seen = new Set<string>();
    const list: MonthKey[] = [];
    for (const pt of simulation.points) {
      const mk = parseMonthKey(pt.date);
      const key = `${mk.year}-${mk.month}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(mk);
      }
    }
    if (list.length === 0) {
      const now = new Date();
      list.push({ year: now.getFullYear(), month: now.getMonth() });
    }
    return list;
  }, [simulation.points]);

  const [monthIdx, setMonthIdx] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  // Keep index in bounds if horizon shrinks; also jump to pinnedDate's month if pinned
  useEffect(() => {
    if (monthIdx >= availableMonths.length) {
      setMonthIdx(0);
    }
  }, [availableMonths.length, monthIdx]);

  useEffect(() => {
    if (!pinnedDate) return;
    const target = parseMonthKey(pinnedDate);
    const idx = availableMonths.findIndex(
      (m) => m.year === target.year && m.month === target.month,
    );
    if (idx >= 0) {
      setMonthIdx(idx);
    }
  }, [pinnedDate, availableMonths]);

  const activeMonth = availableMonths[Math.min(monthIdx, availableMonths.length - 1)];

  const grid = useMemo(
    () => buildMonthlyCalendarGrid(simulation, activeMonth.year, activeMonth.month),
    [simulation, activeMonth.year, activeMonth.month],
  );

  const canPrev = monthIdx > 0;
  const canNext = monthIdx < availableMonths.length - 1;

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0 && canNext) {
        setMonthIdx((i) => Math.min(availableMonths.length - 1, i + 1));
      } else if (dx > 0 && canPrev) {
        setMonthIdx((i) => Math.max(0, i - 1));
      }
    }
  };

  return (
    <div
      className="px-3 py-3 sm:px-5 sm:py-4"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Month Navigation + Summary Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canPrev}
            onClick={() => setMonthIdx((i) => Math.max(0, i - 1))}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200 bg-white text-slate-600 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            aria-label="Previous month"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[126px] text-center text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {grid.label}
          </span>
          <button
            type="button"
            disabled={!canNext}
            onClick={() =>
              setMonthIdx((i) => Math.min(availableMonths.length - 1, i + 1))
            }
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200 bg-white text-slate-600 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            aria-label="Next month"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium tabular-nums">
          <span className="rounded-full border border-teal-200/80 bg-teal-50/75 px-2.5 py-0.5 text-teal-800 dark:border-teal-800/60 dark:bg-teal-950/50 dark:text-teal-300">
            +{formatCurrency(grid.monthInflows, currency, { decimals: 0 })} in
          </span>
          <span className="rounded-full border border-stone-200/90 bg-stone-50 px-2.5 py-0.5 text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
            −{formatCurrency(grid.monthOutflows, currency, { decimals: 0 })} out
          </span>
          {grid.crunchDaysInMonth > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              {grid.crunchDaysInMonth} crunch day{grid.crunchDaysInMonth === 1 ? '' : 's'}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-teal-200/80 bg-teal-50/70 px-2.5 py-0.5 text-teal-700 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-300">
              <CheckCircle2 className="h-3 w-3" />
              All clear
            </span>
          )}
        </div>
      </div>

      {/* Day of Week Header */}
      <div className="grid grid-cols-7 gap-1 pb-1 text-center text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
        {WEEKDAYS.map((day) => (
          <div key={day} className="py-1">
            {day}
          </div>
        ))}
      </div>

      {/* 42-Cell Monthly Calendar Grid */}
      <div className="grid grid-cols-7 gap-1">
        {grid.cells.map((cell) => {
          const pt = cell.point;
          const isPinned = pinnedDate === cell.date;
          const clickable = pt !== null;

          let toneClass =
            'border-stone-100 bg-stone-50/40 text-slate-400 dark:border-slate-800/50 dark:bg-slate-900/20 dark:text-slate-600';
          if (pt) {
            if (pt.isOverdraft) {
              toneClass =
                'border-rose-200/90 bg-rose-50/70 hover:border-rose-300 dark:border-rose-900/70 dark:bg-rose-950/35 dark:hover:border-rose-700';
            } else if (pt.isCrunch) {
              toneClass =
                'border-amber-200/90 bg-amber-50/65 hover:border-amber-300 dark:border-amber-900/70 dark:bg-amber-950/30 dark:hover:border-amber-700';
            } else {
              toneClass =
                'border-stone-200/80 bg-white hover:border-teal-300 dark:border-slate-800/90 dark:bg-[#131c2e]/70 dark:hover:border-teal-700';
            }
          }

          return (
            <button
              key={cell.date}
              type="button"
              disabled={!clickable}
              onClick={() => {
                if (clickable) {
                  onPinDate(isPinned ? null : cell.date);
                }
              }}
              className={`flex min-h-[60px] flex-col justify-between rounded-lg border p-1 text-left transition sm:min-h-[82px] sm:p-1.5 ${toneClass} ${
                !cell.inMonth ? 'opacity-45' : ''
              } ${
                isPinned
                  ? 'ring-2 ring-teal-500 ring-offset-1 dark:ring-teal-400 dark:ring-offset-[#0f1623]'
                  : ''
              } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
            >
              {/* Date + Balance (stacked on <sm for crisp 390px fit, side-by-side on >=sm) */}
              <div className="flex flex-col items-start gap-0.5 sm:flex-row sm:items-start sm:justify-between">
                <span
                  className={`text-[10px] font-semibold leading-none tabular-nums sm:text-[11px] ${
                    pt
                      ? 'text-slate-700 dark:text-slate-200'
                      : 'text-slate-400 dark:text-slate-600'
                  }`}
                >
                  {cell.dayOfMonth}
                </span>
                {pt && (
                  <span
                    className={`max-w-full truncate font-mono text-[9px] font-semibold leading-none tabular-nums sm:text-[10px] ${
                      pt.isOverdraft
                        ? 'text-rose-600 dark:text-rose-400'
                        : pt.isCrunch
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-teal-700 dark:text-teal-400'
                    }`}
                  >
                    {formatCompactCurrency(pt.scenarioBalance, currency)}
                  </span>
                )}
              </div>

              {/* Event Pills (Desktop) & Dots (Mobile) */}
              {pt && pt.events.length > 0 && (
                <div className="mt-1 space-y-0.5">
                  {/* Compact dots on very narrow screens (<640px) */}
                  <div className="flex flex-wrap gap-0.5 sm:hidden">
                    {pt.events.slice(0, 4).map((ev) => (
                      <span
                        key={ev.id}
                        className={`h-1.5 w-1.5 rounded-full ${
                          ev.isWhatIf
                            ? 'bg-violet-500'
                            : ev.amount >= 0
                              ? 'bg-teal-500'
                              : 'bg-rose-500'
                        }`}
                      />
                    ))}
                  </div>

                  {/* Readable mini pills on >=640px */}
                  <div className="hidden space-y-0.5 sm:block">
                    {pt.events.slice(0, 2).map((ev) => (
                      <div
                        key={ev.id}
                        className={`flex items-center justify-between gap-1 truncate rounded px-1 py-0.5 text-[9px] font-medium leading-none ${
                          ev.isWhatIf
                            ? 'bg-violet-100/80 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300'
                            : ev.amount >= 0
                              ? 'bg-teal-100/75 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300'
                              : 'bg-stone-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                        title={`${ev.title} (${formatSignedCurrency(ev.amount, currency)})`}
                      >
                        <span className="truncate">{ev.title}</span>
                      </div>
                    ))}
                    {pt.events.length > 2 && (
                      <div className="pl-0.5 text-[9px] font-semibold text-slate-400">
                        +{pt.events.length - 2} more
                      </div>
                    )}
                  </div>
                </div>
              )}
            </button>
          );
        })}
      </div>

      <p className="mt-2 text-center text-[10px] text-slate-400 sm:hidden dark:text-slate-500">
        Swipe months · Tap day to inspect
      </p>
    </div>
  );
}
