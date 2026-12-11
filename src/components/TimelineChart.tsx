import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookmarkPlus,
  Calendar,
  CalendarDays,
  CalendarPlus,
  Coffee,
  GripHorizontal,
  GripVertical,
  Pin,
  PinOff,
  RotateCcw,
  Share2,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { CalendarGrid } from './CalendarGrid';
import {
  formatCompactCurrency,
  formatCurrency,
  formatCurrencyExact,
  formatFullDate,
  formatRelativeDay,
  formatShortDate,
  formatSignedCurrency,
  getCategoryTone,
} from '../state/format';
import type {
  DailyProjectionPoint,
  IsoDate,
  PlanComparisonResult,
  RecurringRule,
  ScheduledEvent,
  SimulationResult,
  ThemeMode,
  VariableSpendEstimate,
} from '../types/domain';

export type ForecastViewMode = 'curve' | 'calendar';

interface TimelineChartProps {
  simulation: SimulationResult;
  recurringRules: readonly RecurringRule[];
  comparedPlans?: readonly PlanComparisonResult[];
  hasActiveDecisions?: boolean;
  weeklyVariableSpend: number;
  variableSpendEstimate?: VariableSpendEstimate;
  currency: string;
  theme: ThemeMode;
  viewMode: ForecastViewMode;
  onChangeViewMode: (mode: ForecastViewMode) => void;
  pinnedDate: IsoDate | null;
  onPinDate: (date: IsoDate | null) => void;
  onUpdateSafetyBuffer: (buffer: number) => void;
  onUpdateWeeklySpend: (weeklySpend: number) => void;
  onExportCalendar: () => void;
  onOpenShareCard: () => void;
  onRequestSavePlan?: () => void;
  onShiftRule: (ruleId: string, deltaDays: number) => void;
  onResetRuleShift: (ruleId: string) => void;
  onShiftWhatIf: (whatIfId: string, deltaDays: number) => void;
}

interface DragEventState {
  sourceId: string;
  sourceType: 'recurring' | 'what_if';
  title: string;
  startClientX: number;
  originDate: IsoDate;
  originDayIndex: number;
  appliedDelta: number;
}

const PAD_TOP = 24;
const PAD_BOTTOM = 60;
const RAIL_OFFSET_FROM_PLOT_BOTTOM = 16;

function computeNiceTicks(minVal: number, maxVal: number, count = 5): number[] {
  const span = Math.max(100, maxVal - minVal);
  const rawStep = span / Math.max(1, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const start = Math.floor(minVal / step) * step;
  const end = Math.ceil(maxVal / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.01; v += step) {
    ticks.push(Math.round(v));
  }
  return ticks;
}

export function TimelineChart({
  simulation,
  recurringRules,
  comparedPlans = [],
  hasActiveDecisions = false,
  weeklyVariableSpend,
  variableSpendEstimate,
  currency,
  theme,
  viewMode,
  onChangeViewMode,
  pinnedDate,
  onPinDate,
  onUpdateSafetyBuffer,
  onUpdateWeeklySpend,
  onExportCalendar,
  onOpenShareCard,
  onRequestSavePlan,
  onShiftRule,
  onResetRuleShift,
  onShiftWhatIf,
}: TimelineChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 780, height: 340 });
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [isDraggingBuffer, setIsDraggingBuffer] = useState(false);
  const [dragEvent, setDragEvent] = useState<DragEventState | null>(null);
  const dragAppliedRef = useRef(0);

  const { points, summary } = simulation;
  const isDark = theme === 'dark';

  const ruleShiftById = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of recurringRules) {
      map.set(r.id, r.dayShiftOverride ?? 0);
    }
    return map;
  }, [recurringRules]);

  // Responsive SVG measurement
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        const height = rect.width < 460 ? 260 : rect.width < 580 ? 295 : 340;
        setSize({ width: Math.round(rect.width), height });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const padLeft = size.width < 460 ? 48 : 62;
  const padRight = size.width < 460 ? 14 : 24;
  const plotWidth = Math.max(120, size.width - padLeft - padRight);
  const plotHeight = Math.max(120, size.height - PAD_TOP - PAD_BOTTOM);

  // Domain & scales (including compared plan curves so they never clip)
  const { yMin, yMax, yTicks } = useMemo(() => {
    let minV = Math.min(summary.safetyBuffer, summary.startBalance);
    let maxV = Math.max(summary.safetyBuffer, summary.startBalance);
    for (const p of points) {
      if (p.baselineBalance < minV) minV = p.baselineBalance;
      if (p.scenarioBalance < minV) minV = p.scenarioBalance;
      if (p.baselineBalance > maxV) maxV = p.baselineBalance;
      if (p.scenarioBalance > maxV) maxV = p.scenarioBalance;
    }
    for (const cp of comparedPlans) {
      for (const p of cp.result.points) {
        if (p.scenarioBalance < minV) minV = p.scenarioBalance;
        if (p.scenarioBalance > maxV) maxV = p.scenarioBalance;
      }
    }
    if (minV < 400) minV = Math.min(minV, 0);
    const rawSpan = Math.max(400, maxV - minV);
    const paddedMin = minV - rawSpan * 0.14;
    const paddedMax = maxV + rawSpan * 0.12;
    const ticks = computeNiceTicks(paddedMin, paddedMax, 5);
    return {
      yMin: Math.min(paddedMin, ticks[0] ?? paddedMin),
      yMax: Math.max(paddedMax, ticks[ticks.length - 1] ?? paddedMax),
      yTicks: ticks,
    };
  }, [points, comparedPlans, summary.safetyBuffer, summary.startBalance]);

  const xForIndex = (idx: number) => {
    if (points.length <= 1) return padLeft;
    return padLeft + (idx / (points.length - 1)) * plotWidth;
  };

  const yForValue = (val: number) => {
    const ratio = (val - yMin) / Math.max(1, yMax - yMin);
    return PAD_TOP + plotHeight * (1 - ratio);
  };

  const valueForY = (y: number) => {
    const clamped = Math.max(PAD_TOP, Math.min(PAD_TOP + plotHeight, y));
    const ratio = 1 - (clamped - PAD_TOP) / plotHeight;
    return yMin + ratio * (yMax - yMin);
  };

  const indexForClientX = (clientX: number): number => {
    const svg = svgRef.current;
    if (!svg || points.length <= 1) return 0;
    const rect = svg.getBoundingClientRect();
    const x = clientX - rect.left;
    const ratio = (x - padLeft) / plotWidth;
    const clamped = Math.max(0, Math.min(1, ratio));
    return Math.round(clamped * (points.length - 1));
  };

  // Build SVG paths for baseline, active scenario, and compared plans
  const { baselinePath, scenarioPath, areaPath, comparedPaths } = useMemo(() => {
    if (points.length === 0) {
      return { baselinePath: '', scenarioPath: '', areaPath: '', comparedPaths: [] };
    }
    const baseParts: string[] = [];
    const scenParts: string[] = [];
    for (let i = 0; i < points.length; i++) {
      const x = xForIndex(i).toFixed(1);
      const yb = yForValue(points[i].baselineBalance).toFixed(1);
      const ys = yForValue(points[i].scenarioBalance).toFixed(1);
      baseParts.push(`${i === 0 ? 'M' : 'L'}${x},${yb}`);
      scenParts.push(`${i === 0 ? 'M' : 'L'}${x},${ys}`);
    }
    const baseStr = baseParts.join(' ');
    const scenStr = scenParts.join(' ');
    const lastX = xForIndex(points.length - 1).toFixed(1);
    const firstX = xForIndex(0).toFixed(1);
    const bottomY = (PAD_TOP + plotHeight).toFixed(1);
    const areaStr = `${scenStr} L${lastX},${bottomY} L${firstX},${bottomY} Z`;

    const overlays = comparedPlans.map((cp) => {
      const pts = cp.result.points;
      const parts: string[] = [];
      for (let i = 0; i < pts.length; i++) {
        const x = xForIndex(Math.min(i, points.length - 1)).toFixed(1);
        const y = yForValue(pts[i].scenarioBalance).toFixed(1);
        parts.push(`${i === 0 ? 'M' : 'L'}${x},${y}`);
      }
      return {
        plan: cp.plan,
        points: pts,
        path: parts.join(' '),
      };
    });

    return {
      baselinePath: baseStr,
      scenarioPath: scenStr,
      areaPath: areaStr,
      comparedPaths: overlays,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, comparedPlans, padLeft, plotWidth, plotHeight, yMin, yMax]);

  // X-axis tick indices
  const xTickIndices = useMemo(() => {
    if (points.length <= 1) return [0];
    const desiredCount = size.width < 460 ? 4 : size.width < 640 ? 5 : size.width < 840 ? 7 : 9;
    const step = Math.max(1, Math.floor((points.length - 1) / (desiredCount - 1)));
    const indices: number[] = [];
    for (let i = 0; i < points.length; i += step) {
      indices.push(i);
    }
    if (indices[indices.length - 1] !== points.length - 1) {
      if (points.length - 1 - indices[indices.length - 1] < step * 0.45) {
        indices[indices.length - 1] = points.length - 1;
      } else {
        indices.push(points.length - 1);
      }
    }
    return indices;
  }, [points.length, size.width]);

  const pinnedIndex = useMemo(() => {
    if (!pinnedDate) return null;
    const idx = points.findIndex((p) => p.date === pinnedDate);
    return idx >= 0 ? idx : null;
  }, [pinnedDate, points]);

  const defaultBreakdownIndex = useMemo(() => {
    if (summary.firstCrunchDate) {
      const idx = points.findIndex((p) => p.date === summary.firstCrunchDate);
      if (idx >= 0) return idx;
    }
    const firstEventIdx = points.findIndex((p) => p.events.length > 0);
    return firstEventIdx >= 0 ? firstEventIdx : 0;
  }, [points, summary.firstCrunchDate]);

  const activeCrosshairIndex = hoverIndex ?? pinnedIndex;
  const breakdownIndex = pinnedIndex ?? hoverIndex ?? defaultBreakdownIndex;
  const activePoint: DailyProjectionPoint | undefined =
    activeCrosshairIndex !== null ? points[activeCrosshairIndex] : undefined;
  const breakdownPoint: DailyProjectionPoint | undefined = points[breakdownIndex];

  const bufferY = yForValue(summary.safetyBuffer);
  const zeroY = yForValue(0);
  const showZeroLine = yMin <= 0 && yMax >= 0;

  const bufferStopPct = Math.max(
    0,
    Math.min(100, ((bufferY - PAD_TOP) / plotHeight) * 100),
  );
  const zeroStopPct = Math.max(
    bufferStopPct,
    Math.min(100, ((zeroY - PAD_TOP) / plotHeight) * 100),
  );

  // Pointer handlers
  const handlePlotPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isDraggingBuffer) {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const rawVal = valueForY(e.clientY - rect.top);
      const snapped = Math.max(0, Math.round(rawVal / 25) * 25);
      onUpdateSafetyBuffer(snapped);
      return;
    }

    if (dragEvent) {
      const pxPerDay = plotWidth / Math.max(1, points.length - 1);
      const dx = e.clientX - dragEvent.startClientX;
      const targetDelta = Math.round(dx / Math.max(3, pxPerDay));
      const incremental = targetDelta - dragAppliedRef.current;
      if (incremental !== 0) {
        dragAppliedRef.current = targetDelta;
        if (dragEvent.sourceType === 'recurring') {
          onShiftRule(dragEvent.sourceId, incremental);
        } else {
          onShiftWhatIf(dragEvent.sourceId, incremental);
        }
        setDragEvent((prev) =>
          prev ? { ...prev, appliedDelta: targetDelta } : null,
        );
        const newIdx = Math.max(
          0,
          Math.min(points.length - 1, dragEvent.originDayIndex + targetDelta),
        );
        setHoverIndex(newIdx);
      }
      return;
    }

    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (
      x >= padLeft - 10 &&
      x <= padLeft + plotWidth + 10 &&
      y >= PAD_TOP - 8 &&
      y <= PAD_TOP + plotHeight + 30
    ) {
      setHoverIndex(indexForClientX(e.clientX));
    } else {
      setHoverIndex(null);
    }
  };

  const handlePlotPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isDraggingBuffer) {
      setIsDraggingBuffer(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      return;
    }
    if (dragEvent) {
      const finalIdx = Math.max(
        0,
        Math.min(points.length - 1, dragEvent.originDayIndex + dragAppliedRef.current),
      );
      if (points[finalIdx]) {
        onPinDate(points[finalIdx].date);
      }
      setDragEvent(null);
      dragAppliedRef.current = 0;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handlePlotClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (isDraggingBuffer || dragEvent) return;
    const svg = svgRef.current;
    if (!svg || points.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (
      x < padLeft ||
      x > padLeft + plotWidth ||
      y < PAD_TOP ||
      y > PAD_TOP + plotHeight + 28
    ) {
      return;
    }
    const idx = indexForClientX(e.clientX);
    const clickedDate = points[idx]?.date;
    if (!clickedDate) return;
    onPinDate(pinnedDate === clickedDate ? null : clickedDate);
  };

  const beginBufferDrag = (e: React.PointerEvent) => {
    e.stopPropagation();
    setIsDraggingBuffer(true);
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const beginEventDrag = (
    e: React.PointerEvent,
    ev: ScheduledEvent,
    dayIdx: number,
  ) => {
    if (!ev.draggable) return;
    e.stopPropagation();
    dragAppliedRef.current = 0;
    setDragEvent({
      sourceId: ev.sourceId,
      sourceType: ev.sourceType,
      title: ev.title,
      startClientX: e.clientX,
      originDate: ev.date,
      originDayIndex: dayIdx,
      appliedDelta: 0,
    });
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const eventDays = useMemo(() => {
    return points
      .map((p, idx) => ({ point: p, idx }))
      .filter(({ point }) => point.events.length > 0);
  }, [points]);

  const hudWidth = Math.min(236, Math.max(180, size.width - 24));
  const hudLeftPx = useMemo(() => {
    if (activeCrosshairIndex === null) return 0;
    const cx = xForIndex(activeCrosshairIndex);
    if (cx + hudWidth + 16 > size.width) {
      return Math.max(8, cx - hudWidth - 14);
    }
    return cx + 14;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCrosshairIndex, size.width, hudWidth, padLeft, plotWidth, points.length]);

  const strokeSafe = isDark ? '#14b8a6' : '#0d9488';
  const strokeCrunch = isDark ? '#f59e0b' : '#d97706';
  const strokeOverdraft = isDark ? '#fb7185' : '#e11d48';
  const baselineColor = isDark ? '#64748b' : '#94a3b8';
  const gridColor = isDark ? 'rgba(51, 65, 85, 0.45)' : 'rgba(226, 232, 240, 0.8)';
  const axisTextColor = isDark ? '#94a3b8' : '#64748b';

  const topCategoriesText =
    variableSpendEstimate && variableSpendEstimate.byCategory.length > 0
      ? variableSpendEstimate.byCategory
          .slice(0, 3)
          .map((c) => `${c.category} ${formatCurrency(c.weeklyAverage, currency, { decimals: 0 })}/wk`)
          .join(' · ')
      : null;

  return (
    <div className="flex flex-col rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800/90 dark:bg-[#0f1623]">
      {/* Chart Header, View Mode Toggle, Legend & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-stone-100 px-4 py-3 sm:px-5 sm:py-3.5 dark:border-slate-800/80">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              Cash-Flow Forecast
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {viewMode === 'curve' ? (
                <>
                  <span className="sm:hidden">Slide finger on chart to check any day</span>
                  <span className="hidden sm:inline">
                    Hover to scrub · Click a day to pin · Drag bill markers to reschedule
                  </span>
                </>
              ) : (
                'Tap any calendar day to inspect events and move bills'
              )}
            </p>
          </div>

          {/* Crisp Curve | Calendar Segmented Toggle */}
          <div
            className="inline-flex items-center rounded-lg border border-stone-200/90 bg-stone-100/80 p-0.5 dark:border-slate-700/80 dark:bg-slate-900"
            role="tablist"
            aria-label="Forecast view mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'curve'}
              onClick={() => onChangeViewMode('curve')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                viewMode === 'curve'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Activity className="h-3 w-3" />
              Curve
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'calendar'}
              onClick={() => onChangeViewMode('calendar')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                viewMode === 'calendar'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <CalendarDays className="h-3 w-3" />
              Calendar
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Crisp Legend (Curve mode) */}
          {viewMode === 'curve' && (
            <div className="mr-1 hidden flex-wrap items-center gap-2.5 text-[11px] font-medium text-slate-600 sm:flex dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 rounded-full bg-teal-600 dark:bg-teal-400" />
                {hasActiveDecisions ? 'With Changes' : 'Balance'}
              </span>
              {hasActiveDecisions && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 border-t-[1.5px] border-dashed border-slate-400" />
                  Current Plan
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 border-t-[1.5px] border-dashed border-amber-500" />
                Comfort Floor
              </span>
              {comparedPlans.map(({ plan }) => (
                <span key={plan.id} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-0.5 w-3.5 rounded-full"
                    style={{ backgroundColor: plan.color }}
                  />
                  <span className="max-w-[110px] truncate">{plan.name}</span>
                </span>
              ))}
            </div>
          )}

          {/* Save Plan trigger (when PlanCompareBar is collapsed/empty) */}
          {onRequestSavePlan && (
            <button
              type="button"
              onClick={onRequestSavePlan}
              className="hidden items-center gap-1.5 rounded-lg border border-stone-200/90 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-violet-300 hover:bg-violet-50/70 hover:text-violet-800 md:inline-flex dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-violet-700"
              title="Save current plan to compare side by side"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
              <span>Save Plan</span>
            </button>
          )}

          {/* Share Forecast Card PNG (desktop header; lives in More sheet on mobile to avoid duplication) */}
          <button
            type="button"
            onClick={onOpenShareCard}
            className="hidden items-center gap-1.5 rounded-lg border border-stone-200/90 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50/70 hover:text-teal-800 md:inline-flex dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-teal-700 dark:hover:bg-teal-950/60 dark:hover:text-teal-300"
            title="Create privacy-safe PNG forecast share card"
          >
            <Share2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Share Card</span>
          </button>

          {/* 1-Click Calendar Reminders Export (desktop header; lives in More sheet on mobile) */}
          <button
            type="button"
            onClick={onExportCalendar}
            className="hidden items-center gap-1.5 rounded-lg border border-stone-200/90 bg-stone-50/80 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50/70 hover:text-teal-800 md:inline-flex dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-teal-700 dark:hover:bg-teal-950/60 dark:hover:text-teal-300"
            title="Download upcoming bills & weekly check-in reminders (.ics)"
          >
            <CalendarPlus className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Add Bills to Calendar</span>
          </button>
        </div>
      </div>

      {/* Weekly Everyday Spend Compact Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100/90 bg-stone-50/50 px-4 py-2.5 sm:px-5 dark:border-slate-800/80 dark:bg-slate-900/35">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
            <Coffee className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            Weekly Everyday Spend
          </span>
          <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900 ring-1 ring-stone-200/80 dark:bg-slate-800 dark:text-white dark:ring-slate-700">
            {formatCurrency(weeklyVariableSpend, currency, { decimals: 0 })}/wk
          </span>
          {weeklyVariableSpend > 0 && (
            <span className="hidden text-[11px] tabular-nums text-slate-400 sm:inline">
              (~{formatCurrency((weeklyVariableSpend * 52) / 12, currency, { decimals: 0 })}/mo groceries, dining &amp; daily)
            </span>
          )}
        </div>

        <div className="flex flex-1 items-center justify-end gap-2.5 sm:flex-initial">
          <input
            type="range"
            min={0}
            max={600}
            step={5}
            value={Math.min(600, weeklyVariableSpend)}
            onChange={(e) => onUpdateWeeklySpend(Number(e.target.value))}
            aria-label="Weekly living spend allowance"
            className="tideline-slider w-32 sm:w-44"
          />
          {variableSpendEstimate && variableSpendEstimate.weeklyAverage > 0 && (
            <button
              type="button"
              onClick={() => onUpdateWeeklySpend(variableSpendEstimate.weeklyAverage)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-200/80 bg-teal-50/70 px-2 py-1 text-[11px] font-semibold text-teal-800 transition hover:bg-teal-100 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-300"
              title={
                topCategoriesText
                  ? `Estimated from non-recurring outflows: ${topCategoriesText}`
                  : 'Auto-estimate from your non-recurring transactions'
              }
            >
              <Wand2 className="h-3 w-3" />
              <span>
                Auto ({formatCurrency(variableSpendEstimate.weeklyAverage, currency, { decimals: 0 })})
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Interactive Drag Feedback Banner */}
      {dragEvent && (
        <div className="flex items-center justify-between bg-teal-50/90 px-5 py-2 text-xs font-medium text-teal-900 dark:bg-teal-950/60 dark:text-teal-200">
          <span className="inline-flex items-center gap-2">
            <GripHorizontal className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            Rescheduling <strong className="font-semibold">{dragEvent.title}</strong>
          </span>
          <span className="font-mono tabular-nums">
            {dragEvent.appliedDelta === 0
              ? 'Drag left or right to shift date'
              : `${dragEvent.appliedDelta > 0 ? '+' : ''}${dragEvent.appliedDelta}d (${formatShortDate(
                  points[
                    Math.max(
                      0,
                      Math.min(
                        points.length - 1,
                        dragEvent.originDayIndex + dragEvent.appliedDelta,
                      ),
                    )
                  ]?.date ?? dragEvent.originDate,
                )})`}
          </span>
        </div>
      )}

      {/* Mobile-Only Docked Scrub Readout Bar (keeps active balance clear above finger) */}
      {viewMode === 'curve' && activePoint && !isDraggingBuffer && !dragEvent && (
        <div className="flex items-center justify-between gap-2 border-b border-stone-100 bg-teal-50/55 px-4 py-2 text-xs sm:hidden dark:border-slate-800 dark:bg-teal-950/30">
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            {formatShortDate(activePoint.date)}
          </span>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <strong className="font-bold text-slate-900 dark:text-white">
              {formatCurrencyExact(activePoint.scenarioBalance, currency)}
            </strong>
            {hasActiveDecisions && Math.abs(activePoint.delta) >= 0.01 && (
              <span
                className={
                  activePoint.delta > 0
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-rose-600 dark:text-rose-400'
                }
              >
                ({formatSignedCurrency(activePoint.delta, currency, { decimals: 0 })})
              </span>
            )}
          </div>
        </div>
      )}

      {/* Main Plot OR Monthly Calendar Grid */}
      {viewMode === 'calendar' ? (
        <CalendarGrid
          simulation={simulation}
          currency={currency}
          pinnedDate={pinnedDate}
          onPinDate={onPinDate}
        />
      ) : (
        <div
          ref={containerRef}
          className="relative w-full select-none overflow-hidden px-1 pt-2 sm:px-2"
        >
        <svg
          ref={svgRef}
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className={`block w-full ${
            isDraggingBuffer
              ? 'cursor-ns-resize touch-none'
              : dragEvent
                ? 'cursor-ew-resize touch-none'
                : 'cursor-crosshair touch-pan-y'
          }`}
          onPointerMove={handlePlotPointerMove}
          onPointerUp={handlePlotPointerUp}
          onPointerCancel={handlePlotPointerUp}
          onPointerLeave={() => {
            if (!isDraggingBuffer && !dragEvent) {
              setHoverIndex(null);
            }
          }}
          onClick={handlePlotClick}
        >
          <defs>
            <linearGradient
              id="tideline-curve-stroke"
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1={PAD_TOP}
              x2="0"
              y2={PAD_TOP + plotHeight}
            >
              <stop offset="0%" stopColor={strokeSafe} />
              <stop offset={`${bufferStopPct}%`} stopColor={strokeSafe} />
              <stop offset={`${Math.min(100, bufferStopPct + 0.5)}%`} stopColor={strokeCrunch} />
              <stop offset={`${zeroStopPct}%`} stopColor={strokeCrunch} />
              <stop offset={`${Math.min(100, zeroStopPct + 0.5)}%`} stopColor={strokeOverdraft} />
              <stop offset="100%" stopColor={strokeOverdraft} />
            </linearGradient>

            <linearGradient
              id="tideline-area-fill"
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1={PAD_TOP}
              x2="0"
              y2={PAD_TOP + plotHeight}
            >
              <stop offset="0%" stopColor={strokeSafe} stopOpacity={isDark ? 0.22 : 0.16} />
              <stop
                offset={`${bufferStopPct}%`}
                stopColor={strokeSafe}
                stopOpacity={isDark ? 0.05 : 0.04}
              />
              <stop
                offset={`${Math.min(100, bufferStopPct + 0.5)}%`}
                stopColor={strokeCrunch}
                stopOpacity={isDark ? 0.2 : 0.16}
              />
              <stop
                offset={`${zeroStopPct}%`}
                stopColor={strokeCrunch}
                stopOpacity={isDark ? 0.12 : 0.1}
              />
              <stop
                offset={`${Math.min(100, zeroStopPct + 0.5)}%`}
                stopColor={strokeOverdraft}
                stopOpacity={isDark ? 0.26 : 0.2}
              />
              <stop
                offset="100%"
                stopColor={strokeOverdraft}
                stopOpacity={isDark ? 0.08 : 0.06}
              />
            </linearGradient>
          </defs>

          {/* Subtle Crunch Band */}
          {bufferY < PAD_TOP + plotHeight && (
            <rect
              x={padLeft}
              y={Math.max(PAD_TOP, bufferY)}
              width={plotWidth}
              height={Math.max(
                0,
                Math.min(PAD_TOP + plotHeight, showZeroLine ? zeroY : PAD_TOP + plotHeight) -
                  Math.max(PAD_TOP, bufferY),
              )}
              fill={isDark ? 'rgba(245, 158, 11, 0.06)' : 'rgba(245, 158, 11, 0.065)'}
              pointerEvents="none"
            />
          )}

          {/* Subtle Overdraft Danger Band */}
          {showZeroLine && zeroY < PAD_TOP + plotHeight && (
            <rect
              x={padLeft}
              y={Math.max(PAD_TOP, zeroY)}
              width={plotWidth}
              height={Math.max(0, PAD_TOP + plotHeight - Math.max(PAD_TOP, zeroY))}
              fill={isDark ? 'rgba(244, 63, 94, 0.09)' : 'rgba(225, 29, 72, 0.065)'}
              pointerEvents="none"
            />
          )}

          {/* Horizontal Y-Axis Gridlines & Labels */}
          {yTicks.map((tick) => {
            const y = yForValue(tick);
            if (y < PAD_TOP - 4 || y > PAD_TOP + plotHeight + 4) return null;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  x2={padLeft + plotWidth}
                  y1={y}
                  y2={y}
                  stroke={gridColor}
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill={axisTextColor}
                  fontSize={size.width < 460 ? '10' : '11'}
                  className="tabular-nums font-medium"
                >
                  {formatCompactCurrency(tick, currency)}
                </text>
              </g>
            );
          })}

          {/* $0 Overdraft Reference Line */}
          {showZeroLine && (
            <g pointerEvents="none">
              <line
                x1={padLeft}
                x2={padLeft + plotWidth}
                y1={zeroY}
                y2={zeroY}
                stroke={strokeOverdraft}
                strokeOpacity={0.55}
                strokeWidth={1.25}
                strokeDasharray="3 3"
              />
              <rect
                x={padLeft + 6}
                y={zeroY - 10}
                width={50}
                height={18}
                rx={5}
                fill={isDark ? '#2a0f18' : '#fff1f2'}
                stroke={strokeOverdraft}
                strokeOpacity={0.4}
              />
              <text
                x={padLeft + 31}
                y={zeroY + 2.5}
                textAnchor="middle"
                fill={strokeOverdraft}
                fontSize="10"
                fontWeight={600}
                className="tabular-nums"
              >
                $0 Line
              </text>
            </g>
          )}

          {/* Area Fill Under Simulated Curve */}
          {areaPath && (
            <path d={areaPath} fill="url(#tideline-area-fill)" pointerEvents="none" />
          )}

          {/* Baseline Dashed Curve (only shown when >= 1 test decision is active) */}
          {hasActiveDecisions && baselinePath && (
            <path
              d={baselinePath}
              fill="none"
              stroke={baselineColor}
              strokeWidth={1.75}
              strokeDasharray="5 4"
              strokeLinecap="round"
              strokeLinejoin="round"
              pointerEvents="none"
            />
          )}

          {/* Compared Saved Plan Overlay Curves */}
          {comparedPaths.map(({ plan, path }) =>
            path ? (
              <path
                key={plan.id}
                d={path}
                fill="none"
                stroke={plan.color}
                strokeWidth={2.1}
                strokeOpacity={0.9}
                strokeDasharray="8 3"
                strokeLinecap="round"
                strokeLinejoin="round"
                pointerEvents="none"
              />
            ) : null,
          )}

          {/* Simulated What-If Solid Curve */}
          {scenarioPath && (
            <path
              d={scenarioPath}
              fill="none"
              stroke="url(#tideline-curve-stroke)"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              pointerEvents="none"
            />
          )}

          {/* Draggable Safety Buffer Threshold Line + Tactile Handle */}
          {bufferY >= PAD_TOP - 8 && bufferY <= PAD_TOP + plotHeight + 8 && (
            <g>
              <line
                x1={padLeft}
                x2={padLeft + plotWidth}
                y1={bufferY}
                y2={bufferY}
                stroke={strokeCrunch}
                strokeWidth={isDraggingBuffer ? 2 : 1.35}
                strokeDasharray="6 4"
                strokeOpacity={isDraggingBuffer ? 0.95 : 0.75}
                pointerEvents="none"
              />
              <g
                onPointerDown={beginBufferDrag}
                className="cursor-ns-resize touch-none"
                role="slider"
                aria-label="Safety buffer threshold"
                aria-valuenow={summary.safetyBuffer}
              >
                <rect
                  x={padLeft + plotWidth - 102}
                  y={Math.max(PAD_TOP - 4, Math.min(PAD_TOP + plotHeight - 16, bufferY - 11))}
                  width={102}
                  height={22}
                  rx={11}
                  fill={isDark ? '#271a06' : '#fffbeb'}
                  stroke={strokeCrunch}
                  strokeWidth={isDraggingBuffer ? 2 : 1.25}
                />
                  <text
                  x={padLeft + plotWidth - 51}
                  y={
                    Math.max(PAD_TOP - 4, Math.min(PAD_TOP + plotHeight - 16, bufferY - 11)) +
                    14.5
                  }
                  textAnchor="middle"
                  fill={isDark ? '#fcd34d' : '#b45309'}
                  fontSize="10"
                  fontWeight={600}
                  className="tabular-nums"
                >
                  ↕ Floor {formatCompactCurrency(summary.safetyBuffer, currency)}
                </text>
              </g>
            </g>
          )}

          {/* Event Marker Rail */}
          <line
            x1={padLeft}
            x2={padLeft + plotWidth}
            y1={PAD_TOP + plotHeight + RAIL_OFFSET_FROM_PLOT_BOTTOM}
            y2={PAD_TOP + plotHeight + RAIL_OFFSET_FROM_PLOT_BOTTOM}
            stroke={gridColor}
            strokeWidth={1}
          />

          {eventDays.map(({ point, idx }) => {
            const cx = xForIndex(idx);
            const cy = PAD_TOP + plotHeight + RAIL_OFFSET_FROM_PLOT_BOTTOM;
            const net = point.scenarioInflows - point.scenarioOutflows;
            const hasWhatIf = point.events.some((ev) => ev.isWhatIf);
            const primaryDraggable =
              point.events.find((ev) => ev.draggable && ev.amount < 0) ??
              point.events.find((ev) => ev.draggable);
            const isSelected = idx === breakdownIndex;

            const fill = hasWhatIf
              ? isDark
                ? '#a78bfa'
                : '#7c3aed'
              : net >= 0
                ? strokeSafe
                : point.isOverdraft
                  ? strokeOverdraft
                  : point.isCrunch
                    ? strokeCrunch
                    : isDark
                      ? '#94a3b8'
                      : '#475569';

            const radius = isSelected ? 5.5 : point.events.length > 1 ? 4.2 : 3.4;

            return (
              <g
                key={point.date}
                onPointerDown={
                  primaryDraggable
                    ? (e) => beginEventDrag(e, primaryDraggable, idx)
                    : undefined
                }
                className={primaryDraggable ? 'cursor-ew-resize touch-none' : 'cursor-pointer'}
              >
                <circle cx={cx} cy={cy} r={10} fill="transparent" />
                {isSelected && <circle cx={cx} cy={cy} r={9} fill={fill} fillOpacity={0.18} />}
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill={fill}
                  stroke={isDark ? '#0f1623' : '#ffffff'}
                  strokeWidth={1.5}
                >
                  <title>
                    {`${formatShortDate(point.date)}: ${point.events
                      .map((ev) => `${ev.title} (${formatSignedCurrency(ev.amount, currency)})`)
                      .join(', ')}${primaryDraggable ? ' — Drag horizontally to reschedule' : ''}`}
                  </title>
                </circle>
              </g>
            );
          })}

          {/* X-Axis Date Labels */}
          {xTickIndices.map((idx) => {
            const p = points[idx];
            if (!p) return null;
            const x = xForIndex(idx);
            return (
              <text
                key={p.date}
                x={x}
                y={size.height - 14}
                textAnchor={
                  idx === 0
                    ? 'start'
                    : idx === points.length - 1
                      ? 'end'
                      : 'middle'
                }
                fill={axisTextColor}
                fontSize={size.width < 460 ? '10' : '11'}
                className="tabular-nums"
              >
                {formatShortDate(p.date)}
              </text>
            );
          })}

          {/* Pinned Date Vertical Marker */}
          {pinnedIndex !== null && hoverIndex !== null && pinnedIndex !== hoverIndex && (
            <line
              x1={xForIndex(pinnedIndex)}
              x2={xForIndex(pinnedIndex)}
              y1={PAD_TOP}
              y2={PAD_TOP + plotHeight}
              stroke={isDark ? '#475569' : '#cbd5e1'}
              strokeWidth={1.25}
              strokeDasharray="2 3"
              pointerEvents="none"
            />
          )}

          {/* Active Hover / Pin Crosshair & Point Markers */}
          {activePoint && activeCrosshairIndex !== null && (
            <g pointerEvents="none">
              <line
                x1={xForIndex(activeCrosshairIndex)}
                x2={xForIndex(activeCrosshairIndex)}
                y1={PAD_TOP}
                y2={PAD_TOP + plotHeight + RAIL_OFFSET_FROM_PLOT_BOTTOM}
                stroke={isDark ? '#475569' : '#94a3b8'}
                strokeWidth={1}
              />
              {/* Baseline Dot */}
              {hasActiveDecisions && (
                <circle
                  cx={xForIndex(activeCrosshairIndex)}
                  cy={yForValue(activePoint.baselineBalance)}
                  r={4}
                  fill={baselineColor}
                  stroke={isDark ? '#0f1623' : '#ffffff'}
                  strokeWidth={1.5}
                />
              )}
              {/* Compared Plan Dots */}
              {comparedPaths.map(({ plan, points: cpPts }) => {
                const cpPt = cpPts[activeCrosshairIndex];
                if (!cpPt) return null;
                return (
                  <circle
                    key={plan.id}
                    cx={xForIndex(activeCrosshairIndex)}
                    cy={yForValue(cpPt.scenarioBalance)}
                    r={4.2}
                    fill={plan.color}
                    stroke={isDark ? '#0f1623' : '#ffffff'}
                    strokeWidth={1.5}
                  />
                );
              })}
              {/* Simulated Dot */}
              <circle
                cx={xForIndex(activeCrosshairIndex)}
                cy={yForValue(activePoint.scenarioBalance)}
                r={9}
                fill={
                  activePoint.isOverdraft
                    ? strokeOverdraft
                    : activePoint.isCrunch
                      ? strokeCrunch
                      : strokeSafe
                }
                fillOpacity={0.2}
              />
              <circle
                cx={xForIndex(activeCrosshairIndex)}
                cy={yForValue(activePoint.scenarioBalance)}
                r={5}
                fill={
                  activePoint.isOverdraft
                    ? strokeOverdraft
                    : activePoint.isCrunch
                      ? strokeCrunch
                      : strokeSafe
                }
                stroke={isDark ? '#0f1623' : '#ffffff'}
                strokeWidth={2}
              />
            </g>
          )}
        </svg>

        {/* Floating Hover Inspector HUD (desktop/tablet; mobile uses docked strip above chart) */}
        {hoverIndex !== null && activePoint && !isDraggingBuffer && !dragEvent && (
          <div
            style={{ left: `${hudLeftPx}px`, top: '16px', width: `${hudWidth}px` }}
            className="pointer-events-none absolute z-20 hidden rounded-xl border border-stone-200/90 bg-white/95 p-3 shadow-lg backdrop-blur-md sm:block dark:border-slate-700/80 dark:bg-[#131c2e]/95"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {formatFullDate(activePoint.date)}
              </span>
              {activePoint.isOverdraft ? (
                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                  Overdraft
                </span>
              ) : activePoint.isCrunch ? (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                  Tight Day
                </span>
              ) : null}
            </div>

            <div className="mt-2 space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">
                  {hasActiveDecisions ? 'With Changes' : 'Balance'}
                </span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatCurrencyExact(activePoint.scenarioBalance, currency)}
                </span>
              </div>
              {hasActiveDecisions && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Current Plan</span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {formatCurrencyExact(activePoint.baselineBalance, currency)}
                  </span>
                </div>
              )}
              {comparedPaths.map(({ plan, points: cpPts }) => {
                const pt = cpPts[hoverIndex];
                if (!pt) return null;
                return (
                  <div
                    key={plan.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-slate-500 dark:text-slate-400">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: plan.color }}
                      />
                      <span className="truncate">{plan.name}</span>
                    </span>
                    <span className="shrink-0 font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                      {formatCurrencyExact(pt.scenarioBalance, currency)}
                    </span>
                  </div>
                );
              })}
              {hasActiveDecisions && Math.abs(activePoint.delta) >= 0.01 && (
                <div className="flex items-center justify-between border-t border-stone-100 pt-1 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Change</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      activePoint.delta > 0
                        ? 'text-teal-600 dark:text-teal-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatSignedCurrency(activePoint.delta, currency, { decimals: 2 })}
                  </span>
                </div>
              )}
            </div>

            {activePoint.events.length > 0 && (
              <div className="mt-2 space-y-1 border-t border-stone-100 pt-2 dark:border-slate-800">
                {activePoint.events.slice(0, 3).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="truncate text-slate-700 dark:text-slate-200">
                      {ev.title}
                    </span>
                    <span
                      className={`shrink-0 font-mono font-medium tabular-nums ${
                        ev.amount >= 0
                          ? 'text-teal-600 dark:text-teal-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {formatSignedCurrency(ev.amount, currency, { decimals: 0 })}
                    </span>
                  </div>
                ))}
                {activePoint.events.length > 3 && (
                  <div className="text-[10px] text-slate-400">
                    +{activePoint.events.length - 3} more events
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* Pinned / Focused Day Inspector & Direct Reschedule Card */}
      {breakdownPoint && (
        <div className="rounded-b-2xl border-t border-stone-100 bg-stone-50/55 px-4 py-3.5 sm:px-5 dark:border-slate-800/80 dark:bg-slate-900/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Calendar className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                {formatFullDate(breakdownPoint.date)}
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                ({formatRelativeDay(breakdownPoint.date, summary.startDate)})
              </span>

              {pinnedDate === breakdownPoint.date ? (
                <button
                  type="button"
                  onClick={() => onPinDate(null)}
                  className="inline-flex items-center gap-1 rounded-full bg-teal-100/80 px-2 py-0.5 text-[10px] font-semibold text-teal-800 transition hover:bg-teal-200/80 dark:bg-teal-950 dark:text-teal-300"
                >
                  <Pin className="h-2.5 w-2.5" />
                  Pinned
                  <PinOff className="ml-0.5 h-2.5 w-2.5 opacity-70" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onPinDate(breakdownPoint.date)}
                  className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500 transition hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
                >
                  <Pin className="h-2.5 w-2.5" />
                  Pin day
                </button>
              )}

              {breakdownPoint.isOverdraft ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/80 dark:text-rose-300">
                  <ShieldAlert className="h-3 w-3" />
                  Overdraft Risk
                </span>
              ) : breakdownPoint.isCrunch ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">
                  <AlertTriangle className="h-3 w-3" />
                  Below Comfort Floor
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
              <span className="text-slate-500 dark:text-slate-400">
                Balance:{' '}
                <strong className="font-mono font-semibold text-slate-900 dark:text-white">
                  {formatCurrencyExact(breakdownPoint.scenarioBalance, currency)}
                </strong>
              </span>
              {comparedPaths.map(({ plan, points: cpPts }) => {
                const pt = cpPts[breakdownIndex];
                if (!pt) return null;
                return (
                  <span
                    key={plan.id}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400"
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: plan.color }}
                    />
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                      {formatCurrency(pt.scenarioBalance, currency, { decimals: 0 })}
                    </span>
                  </span>
                );
              })}
              {Math.abs(breakdownPoint.delta) >= 0.01 && (
                <span
                  className={`font-mono font-medium ${
                    breakdownPoint.delta > 0
                      ? 'text-teal-600 dark:text-teal-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  ({formatSignedCurrency(breakdownPoint.delta, currency, { decimals: 0 })} vs base)
                </span>
              )}
            </div>
          </div>

          {breakdownPoint.events.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              No bills or inflows scheduled on this day. Tap any event dot on the chart rail to inspect or reschedule bills.
            </p>
          ) : (
            <div className="mt-2.5 space-y-1.5">
              {breakdownPoint.events.map((ev) => {
                const shiftDays =
                  ev.sourceType === 'recurring'
                    ? ruleShiftById.get(ev.sourceId) ?? 0
                    : 0;

                const nudge = (delta: number) => {
                  if (ev.sourceType === 'recurring') {
                    onShiftRule(ev.sourceId, delta);
                  } else {
                    onShiftWhatIf(ev.sourceId, delta);
                  }
                  const targetIdx = Math.max(
                    0,
                    Math.min(points.length - 1, breakdownIndex + delta),
                  );
                  if (points[targetIdx]) {
                    onPinDate(points[targetIdx].date);
                  }
                };

                return (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200/80 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#0f1623]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {ev.draggable && (
                        <span
                          onPointerDown={(e) => beginEventDrag(e, ev, breakdownIndex)}
                          className="cursor-ew-resize touch-none rounded p-0.5 text-slate-400 hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          title="Drag horizontally across timeline to reschedule"
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>
                      )}
                      <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {ev.title}
                      </span>
                      {ev.isWhatIf ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[10px] font-medium text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/60 dark:text-violet-300">
                          <Sparkles className="h-2.5 w-2.5" />
                          Decision
                        </span>
                      ) : ev.category ? (
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${getCategoryTone(ev.category)}`}
                        >
                          {ev.category}
                        </span>
                      ) : null}
                      {shiftDays !== 0 && (
                        <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-sky-700 dark:bg-sky-950/70 dark:text-sky-300">
                          Shifted {shiftDays > 0 ? `+${shiftDays}d` : `${shiftDays}d`}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          ev.amount >= 0
                            ? 'text-teal-700 dark:text-teal-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {formatSignedCurrency(ev.amount, currency, { decimals: 2 })}
                      </span>

                      {ev.draggable && (
                        <div className="flex items-center gap-0.5 rounded-xl border border-stone-200/80 bg-stone-50 p-0.5 dark:border-slate-700/80 dark:bg-slate-800/70">
                          {([-3, -1, 1, 3] as const).map((delta) => (
                            <button
                              key={delta}
                              type="button"
                              onClick={() => nudge(delta)}
                              className="inline-flex min-h-[40px] min-w-[36px] items-center justify-center rounded-lg px-2 text-[11px] font-semibold tabular-nums text-slate-600 transition hover:bg-white hover:text-teal-700 hover:shadow-2xs sm:min-h-[28px] sm:min-w-[30px] sm:px-1.5 sm:text-[10px] dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-teal-300"
                              title={`Move ${ev.title} ${delta < 0 ? `${Math.abs(delta)}d earlier` : `${delta}d later`}`}
                            >
                              {delta > 0 ? `+${delta}d` : `${delta}d`}
                            </button>
                          ))}
                          {ev.sourceType === 'recurring' && shiftDays !== 0 && (
                            <button
                              type="button"
                              onClick={() => onResetRuleShift(ev.sourceId)}
                              className="ml-0.5 inline-flex min-h-[40px] min-w-[36px] items-center justify-center rounded-lg text-slate-400 transition hover:bg-white hover:text-slate-800 sm:min-h-[28px] sm:min-w-[28px] dark:hover:bg-slate-700 dark:hover:text-white"
                              title="Reset date shift"
                            >
                              <RotateCcw className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
