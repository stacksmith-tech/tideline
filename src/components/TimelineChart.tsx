import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  GripHorizontal,
  GripVertical,
  Pin,
  PinOff,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  formatCompactCurrency,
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
  RecurringRule,
  ScheduledEvent,
  SimulationResult,
  ThemeMode,
} from '../types/domain';

interface TimelineChartProps {
  simulation: SimulationResult;
  recurringRules: readonly RecurringRule[];
  currency: string;
  theme: ThemeMode;
  pinnedDate: IsoDate | null;
  onPinDate: (date: IsoDate | null) => void;
  onUpdateSafetyBuffer: (buffer: number) => void;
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

const PAD_LEFT = 62;
const PAD_RIGHT = 24;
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
  currency,
  theme,
  pinnedDate,
  onPinDate,
  onUpdateSafetyBuffer,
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
        const height = rect.width < 540 ? 290 : 340;
        setSize({ width: Math.round(rect.width), height });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const plotWidth = Math.max(120, size.width - PAD_LEFT - PAD_RIGHT);
  const plotHeight = Math.max(120, size.height - PAD_TOP - PAD_BOTTOM);

  // Domain & scales
  const { yMin, yMax, yTicks } = useMemo(() => {
    let minV = Math.min(summary.safetyBuffer, summary.startBalance);
    let maxV = Math.max(summary.safetyBuffer, summary.startBalance);
    for (const p of points) {
      if (p.baselineBalance < minV) minV = p.baselineBalance;
      if (p.scenarioBalance < minV) minV = p.scenarioBalance;
      if (p.baselineBalance > maxV) maxV = p.baselineBalance;
      if (p.scenarioBalance > maxV) maxV = p.scenarioBalance;
    }
    // Always keep $0 visible if balance dips within $400 of $0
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
  }, [points, summary.safetyBuffer, summary.startBalance]);

  const xForIndex = (idx: number) => {
    if (points.length <= 1) return PAD_LEFT;
    return PAD_LEFT + (idx / (points.length - 1)) * plotWidth;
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
    const ratio = (x - PAD_LEFT) / plotWidth;
    const clamped = Math.max(0, Math.min(1, ratio));
    return Math.round(clamped * (points.length - 1));
  };

  // Build SVG paths
  const { baselinePath, scenarioPath, areaPath } = useMemo(() => {
    if (points.length === 0) {
      return { baselinePath: '', scenarioPath: '', areaPath: '' };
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
    return { baselinePath: baseStr, scenarioPath: scenStr, areaPath: areaStr };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, plotWidth, plotHeight, yMin, yMax]);

  // X-axis tick indices
  const xTickIndices = useMemo(() => {
    if (points.length <= 1) return [0];
    const desiredCount = size.width < 520 ? 5 : size.width < 820 ? 7 : 9;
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

  // Active inspected point: hovered > pinned > first crunch > next event day > day 0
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

  // Key threshold Y coordinates
  const bufferY = yForValue(summary.safetyBuffer);
  const zeroY = yForValue(0);
  const showZeroLine = yMin <= 0 && yMax >= 0;

  // Gradient stop percentages in userSpaceOnUse
  const bufferStopPct = Math.max(
    0,
    Math.min(100, ((bufferY - PAD_TOP) / plotHeight) * 100),
  );
  const zeroStopPct = Math.max(
    bufferStopPct,
    Math.min(100, ((zeroY - PAD_TOP) / plotHeight) * 100),
  );

  // Pointer handlers for chart scrubbing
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
      x >= PAD_LEFT - 10 &&
      x <= PAD_LEFT + plotWidth + 10 &&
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
      x < PAD_LEFT ||
      x > PAD_LEFT + plotWidth ||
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

  // Event rail points (days that have >= 1 scheduled event)
  const eventDays = useMemo(() => {
    return points
      .map((p, idx) => ({ point: p, idx }))
      .filter(({ point }) => point.events.length > 0);
  }, [points]);

  // Compute smart HUD placement when hovering
  const hudLeftPx = useMemo(() => {
    if (activeCrosshairIndex === null) return 0;
    const cx = xForIndex(activeCrosshairIndex);
    const hudWidth = 236;
    if (cx + hudWidth + 20 > size.width) {
      return Math.max(8, cx - hudWidth - 14);
    }
    return cx + 14;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCrosshairIndex, size.width, plotWidth, points.length]);

  const strokeSafe = isDark ? '#14b8a6' : '#0d9488';
  const strokeCrunch = isDark ? '#f59e0b' : '#d97706';
  const strokeOverdraft = isDark ? '#fb7185' : '#e11d48';
  const baselineColor = isDark ? '#64748b' : '#94a3b8';
  const gridColor = isDark ? 'rgba(51, 65, 85, 0.45)' : 'rgba(226, 232, 240, 0.8)';
  const axisTextColor = isDark ? '#94a3b8' : '#64748b';

  return (
    <div className="flex flex-col rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800/90 dark:bg-[#0f1623]">
      {/* Chart Header & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-5 py-3.5 dark:border-slate-800/80">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Cash-Flow Forecast
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Hover to scrub · Click any day to pin · Drag bill markers horizontally to reschedule
          </p>
        </div>

        {/* Crisp Legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full bg-teal-600 dark:bg-teal-400" />
            Simulated
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-[1.5px] border-dashed border-slate-400" />
            Baseline
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-[1.5px] border-dashed border-amber-500" />
            Safety Buffer
          </span>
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

      {/* Main SVG Plot Container */}
      <div
        ref={containerRef}
        className="relative w-full select-none px-2 pt-2"
      >
        <svg
          ref={svgRef}
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className={`block w-full overflow-visible ${
            isDraggingBuffer
              ? 'cursor-ns-resize'
              : dragEvent
                ? 'cursor-ew-resize'
                : 'cursor-crosshair'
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
            {/* Dynamic vertical stroke gradient aligned to safetyBuffer and $0 */}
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

            {/* Dynamic subtle area fill under simulated curve */}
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

          {/* Subtle Crunch Band (between safetyBuffer and 0) */}
          {bufferY < PAD_TOP + plotHeight && (
            <rect
              x={PAD_LEFT}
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

          {/* Subtle Overdraft Danger Band (below $0) */}
          {showZeroLine && zeroY < PAD_TOP + plotHeight && (
            <rect
              x={PAD_LEFT}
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
                  x1={PAD_LEFT}
                  x2={PAD_LEFT + plotWidth}
                  y1={y}
                  y2={y}
                  stroke={gridColor}
                  strokeWidth={1}
                />
                <text
                  x={PAD_LEFT - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  fill={axisTextColor}
                  fontSize="11"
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
                x1={PAD_LEFT}
                x2={PAD_LEFT + plotWidth}
                y1={zeroY}
                y2={zeroY}
                stroke={strokeOverdraft}
                strokeOpacity={0.55}
                strokeWidth={1.25}
                strokeDasharray="3 3"
              />
              <rect
                x={PAD_LEFT + 6}
                y={zeroY - 10}
                width={52}
                height={18}
                rx={5}
                fill={isDark ? '#2a0f18' : '#fff1f2'}
                stroke={strokeOverdraft}
                strokeOpacity={0.4}
              />
              <text
                x={PAD_LEFT + 32}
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

          {/* Baseline Dashed Curve */}
          {baselinePath && (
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
                x1={PAD_LEFT}
                x2={PAD_LEFT + plotWidth}
                y1={bufferY}
                y2={bufferY}
                stroke={strokeCrunch}
                strokeWidth={isDraggingBuffer ? 2 : 1.35}
                strokeDasharray="6 4"
                strokeOpacity={isDraggingBuffer ? 0.95 : 0.75}
                pointerEvents="none"
              />
              {/* Draggable Pill Handle on Right Edge */}
              <g
                onPointerDown={beginBufferDrag}
                className="cursor-ns-resize"
                role="slider"
                aria-label="Safety buffer threshold"
                aria-valuenow={summary.safetyBuffer}
              >
                <rect
                  x={PAD_LEFT + plotWidth - 104}
                  y={Math.max(PAD_TOP - 4, Math.min(PAD_TOP + plotHeight - 16, bufferY - 11))}
                  width={104}
                  height={22}
                  rx={11}
                  fill={isDark ? '#271a06' : '#fffbeb'}
                  stroke={strokeCrunch}
                  strokeWidth={isDraggingBuffer ? 2 : 1.25}
                />
                <text
                  x={PAD_LEFT + plotWidth - 52}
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
                  ↕ Buffer {formatCompactCurrency(summary.safetyBuffer, currency)}
                </text>
              </g>
            </g>
          )}

          {/* Event Marker Rail along the bottom of the plot */}
          <line
            x1={PAD_LEFT}
            x2={PAD_LEFT + plotWidth}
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
            const primaryDraggable = point.events.find((ev) => ev.draggable && ev.amount < 0)
              ?? point.events.find((ev) => ev.draggable);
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
                className={primaryDraggable ? 'cursor-ew-resize' : 'cursor-pointer'}
              >
                {/* Invisible generous hit target for effortless dragging */}
                <circle cx={cx} cy={cy} r={10} fill="transparent" />
                {isSelected && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={9}
                    fill={fill}
                    fillOpacity={0.18}
                  />
                )}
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
                fontSize="11"
                className="tabular-nums"
              >
                {formatShortDate(p.date)}
              </text>
            );
          })}

          {/* Pinned Date Vertical Marker (when pinned and hovering elsewhere) */}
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

          {/* Active Hover / Pin Crosshair & Glowing Point Markers */}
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
              <circle
                cx={xForIndex(activeCrosshairIndex)}
                cy={yForValue(activePoint.baselineBalance)}
                r={4}
                fill={baselineColor}
                stroke={isDark ? '#0f1623' : '#ffffff'}
                strokeWidth={1.5}
              />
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

        {/* Floating Hover Inspector HUD */}
        {hoverIndex !== null && activePoint && !isDraggingBuffer && !dragEvent && (
          <div
            style={{ left: `${hudLeftPx}px`, top: '16px' }}
            className="pointer-events-none absolute z-20 w-[236px] rounded-xl border border-stone-200/90 bg-white/95 p-3 shadow-lg backdrop-blur-md dark:border-slate-700/80 dark:bg-[#131c2e]/95"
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
                  Crunch
                </span>
              ) : null}
            </div>

            <div className="mt-2 space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Simulated</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatCurrencyExact(activePoint.scenarioBalance, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Baseline</span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {formatCurrencyExact(activePoint.baselineBalance, currency)}
                </span>
              </div>
              {Math.abs(activePoint.delta) >= 0.01 && (
                <div className="flex items-center justify-between border-t border-stone-100 pt-1 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">What-If Delta</span>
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

      {/* Pinned / Focused Day Inspector & Direct Reschedule Card */}
      {breakdownPoint && (
        <div className="border-t border-stone-100 bg-stone-50/55 px-5 py-3.5 rounded-b-2xl dark:border-slate-800/80 dark:bg-slate-900/40">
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
                  Below Safety Buffer
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span className="text-slate-500 dark:text-slate-400">
                Balance:{' '}
                <strong className="font-mono font-semibold text-slate-900 dark:text-white">
                  {formatCurrencyExact(breakdownPoint.scenarioBalance, currency)}
                </strong>
              </span>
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
              No bills or inflows scheduled on this day. Click any event dot on the chart rail to inspect or reschedule bills.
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
                          className="cursor-ew-resize rounded p-0.5 text-slate-400 hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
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
                          What-If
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
                        <div className="flex items-center gap-0.5 rounded-lg border border-stone-200/80 bg-stone-50 p-0.5 dark:border-slate-700/80 dark:bg-slate-800/70">
                          {([-3, -1, 1, 3] as const).map((delta) => (
                            <button
                              key={delta}
                              type="button"
                              onClick={() => nudge(delta)}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600 transition hover:bg-white hover:text-teal-700 hover:shadow-2xs dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-teal-300"
                              title={`Shift ${ev.title} by ${delta > 0 ? `+${delta}` : delta} day${Math.abs(delta) === 1 ? '' : 's'}`}
                            >
                              {delta > 0 ? `+${delta}d` : `${delta}d`}
                            </button>
                          ))}
                          {ev.sourceType === 'recurring' && shiftDays !== 0 && (
                            <button
                              type="button"
                              onClick={() => onResetRuleShift(ev.sourceId)}
                              className="ml-0.5 rounded p-1 text-slate-400 transition hover:bg-white hover:text-slate-800 dark:hover:bg-slate-700 dark:hover:text-white"
                              title="Reset date shift"
                            >
                              <RotateCcw className="h-3 w-3" />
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
