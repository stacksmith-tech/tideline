import { useEffect, useRef, useState } from 'react';
import { Download, EyeOff, Share2, ShieldCheck, X } from 'lucide-react';
import { formatCurrency, formatShortDate } from '../state/format';
import type {
  FinancialInsights,
  PlanComparisonResult,
  SimulationResult,
  ThemeMode,
} from '../types/domain';

interface ShareCardModalProps {
  open: boolean;
  onClose: () => void;
  simulation: SimulationResult;
  insights: FinancialInsights;
  comparedPlans: readonly PlanComparisonResult[];
  currency: string;
  theme: ThemeMode;
  onDownloaded?: () => void;
}

const CARD_W = 1200;
const CARD_H = 675;

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function ShareCardModal({
  open,
  onClose,
  simulation,
  insights,
  comparedPlans,
  currency,
  theme,
  onDownloaded,
}: ShareCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [privacyMode, setPrivacyMode] = useState(true);
  const [cardTheme, setCardTheme] = useState<'dark' | 'light'>(
    theme === 'light' ? 'light' : 'dark',
  );

  useEffect(() => {
    if (open) {
      setCardTheme(theme === 'light' ? 'light' : 'dark');
    }
  }, [open, theme]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  // Draw crisp 1200x675 Canvas summary card whenever options or data change
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isDark = cardTheme === 'dark';
    const { summary, points } = simulation;

    // Background canvas
    ctx.fillStyle = isDark ? '#090d16' : '#fafaf9';
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    // Subtle radial top accent glow
    const glow = ctx.createRadialGradient(220, 40, 20, 220, 40, 520);
    glow.addColorStop(0, isDark ? 'rgba(20, 184, 166, 0.16)' : 'rgba(13, 148, 136, 0.10)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, CARD_W, CARD_H);

    // Outer card frame
    roundRectPath(ctx, 32, 32, CARD_W - 64, CARD_H - 64, 28);
    ctx.fillStyle = isDark ? '#0f1623' : '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = isDark ? '#1e293b' : '#e7e5e4';
    ctx.stroke();

    // Brand wave emblem
    roundRectPath(ctx, 68, 66, 44, 44, 12);
    const brandGrad = ctx.createLinearGradient(68, 66, 112, 110);
    brandGrad.addColorStop(0, '#0d9488');
    brandGrad.addColorStop(1, '#0284c7');
    ctx.fillStyle = brandGrad;
    ctx.fill();

    // Mini wave lines inside emblem
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(76, 88);
    ctx.quadraticCurveTo(83, 80, 90, 88);
    ctx.quadraticCurveTo(97, 96, 104, 88);
    ctx.stroke();

    ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
    ctx.font = '700 26px Inter, -apple-system, sans-serif';
    ctx.fillText('TideLine', 126, 91);

    ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
    ctx.font = '500 14px Inter, -apple-system, sans-serif';
    ctx.fillText(
      `${summary.horizonDays}-Day Cash-Flow Forecast Snapshot`,
      126,
      111,
    );

    // Privacy / Local badge top right
    const badgeLabel = privacyMode
      ? 'PRIVACY MODE · EXACT $ HIDDEN'
      : '100% LOCAL · ZERO CLOUD';
    ctx.font = '600 13px Inter, -apple-system, sans-serif';
    const badgeWidth = ctx.measureText(badgeLabel).width + 32;
    roundRectPath(ctx, CARD_W - 68 - badgeWidth, 72, badgeWidth, 32, 16);
    ctx.fillStyle = isDark ? 'rgba(20, 184, 166, 0.14)' : '#f0fdfa';
    ctx.fill();
    ctx.strokeStyle = isDark ? 'rgba(45, 212, 191, 0.35)' : '#99f6e4';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = isDark ? '#5eead4' : '#0f766e';
    ctx.fillText(badgeLabel, CARD_W - 68 - badgeWidth + 16, 93);

    // 3 Hero Stat Tiles
    const tileY = 142;
    const tileH = 112;
    const tileGap = 20;
    const tileW = (CARD_W - 136 - tileGap * 2) / 3;

    const deltaPct =
      Math.abs(summary.endBaselineBalance) > 1
        ? ((summary.endScenarioBalance - summary.endBaselineBalance) /
            Math.abs(summary.endBaselineBalance)) *
          100
        : 0;

    const tiles = [
      {
        label: 'SAFE TO SPEND TODAY',
        value: privacyMode
          ? summary.safeToSpendToday > 0
            ? '$•,•••'
            : '$0'
          : formatCurrency(summary.safeToSpendToday, currency, { decimals: 0 }),
        sub: privacyMode
          ? summary.safeToSpendToday > 0
            ? 'Above safety buffer'
            : 'Buffer threshold active'
          : `Above ${formatCurrency(summary.safetyBuffer, currency, { decimals: 0 })} buffer`,
        color:
          summary.scenarioMinBalance < 0
            ? '#f43f5e'
            : summary.crunchDayCount > 0
              ? '#f59e0b'
              : '#14b8a6',
      },
      {
        label: 'EMERGENCY RUNWAY',
        value:
          insights.emergencyRunwayMonths !== null
            ? `${insights.emergencyRunwayMonths.toFixed(1)} mo`
            : '∞ mo',
        sub: privacyMode
          ? `${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}% vs baseline`
          : `Net liquid: ${formatCurrency(insights.netLiquidCash, currency, { decimals: 0 })}`,
        color: isDark ? '#f8fafc' : '#0f172a',
      },
      {
        label: `${summary.horizonDays}-DAY FORECAST STATUS`,
        value:
          summary.crunchDayCount === 0
            ? 'All Clear'
            : `${summary.crunchDayCount} Crunch Day${summary.crunchDayCount === 1 ? '' : 's'}`,
        sub:
          summary.crunchDayCount === 0
            ? 'Zero dips below safety buffer'
            : `First dip on ${formatShortDate(summary.firstCrunchDate ?? summary.scenarioMinDate)}`,
        color:
          summary.crunchDayCount === 0
            ? '#14b8a6'
            : summary.firstOverdraftDate
              ? '#f43f5e'
              : '#f59e0b',
      },
    ];

    tiles.forEach((tile, idx) => {
      const tx = 68 + idx * (tileW + tileGap);
      roundRectPath(ctx, tx, tileY, tileW, tileH, 16);
      ctx.fillStyle = isDark ? '#131c2e' : '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = isDark ? '#1e293b' : '#e7e5e4';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
      ctx.font = '600 12px Inter, -apple-system, sans-serif';
      ctx.fillText(tile.label, tx + 22, tileY + 30);

      ctx.fillStyle = tile.color;
      ctx.font = '700 32px JetBrains Mono, monospace';
      ctx.fillText(tile.value, tx + 22, tileY + 72);

      ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
      ctx.font = '500 13px Inter, -apple-system, sans-serif';
      ctx.fillText(tile.sub, tx + 22, tileY + 95);
    });

    // Chart Panel
    const chartX = 68;
    const chartY = 278;
    const chartW = CARD_W - 136;
    const chartH = 290;

    roundRectPath(ctx, chartX, chartY, chartW, chartH, 18);
    ctx.fillStyle = isDark ? '#111927' : '#fcfcfb';
    ctx.fill();
    ctx.strokeStyle = isDark ? '#1e293b' : '#e7e5e4';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (points.length >= 2) {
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
      if (minV < 300) minV = Math.min(minV, 0);
      const span = Math.max(300, maxV - minV);
      const yMin = minV - span * 0.14;
      const yMax = maxV + span * 0.14;

      const padX = 28;
      const padTop = 28;
      const padBot = 36;
      const plotW = chartW - padX * 2;
      const plotH = chartH - padTop - padBot;

      const xAt = (i: number) => chartX + padX + (i / (points.length - 1)) * plotW;
      const yAt = (v: number) =>
        chartY + padTop + (1 - (v - yMin) / Math.max(1, yMax - yMin)) * plotH;

      // Subtle gridlines
      ctx.strokeStyle = isDark ? 'rgba(51,65,85,0.4)' : 'rgba(226,232,240,0.85)';
      ctx.lineWidth = 1;
      for (let g = 0; g <= 3; g++) {
        const gy = chartY + padTop + (plotH * g) / 3;
        ctx.beginPath();
        ctx.moveTo(chartX + padX, gy);
        ctx.lineTo(chartX + chartW - padX, gy);
        ctx.stroke();
      }

      // Safety buffer dashed line
      const bufY = yAt(summary.safetyBuffer);
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(chartX + padX, bufY);
      ctx.lineTo(chartX + chartW - padX, bufY);
      ctx.stroke();
      ctx.restore();

      // Baseline dashed curve
      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.strokeStyle = isDark ? '#64748b' : '#94a3b8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      points.forEach((p, i) => {
        const px = xAt(i);
        const py = yAt(p.baselineBalance);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();

      // Compared plans curves
      comparedPlans.forEach(({ plan, result }) => {
        ctx.save();
        ctx.setLineDash([10, 4]);
        ctx.strokeStyle = plan.color;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        result.points.forEach((p, i) => {
          const px = xAt(Math.min(i, points.length - 1));
          const py = yAt(p.scenarioBalance);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      });

      // Area fill under simulated curve
      const areaGrad = ctx.createLinearGradient(0, chartY + padTop, 0, chartY + padTop + plotH);
      areaGrad.addColorStop(0, isDark ? 'rgba(20, 184, 166, 0.24)' : 'rgba(13, 148, 136, 0.18)');
      areaGrad.addColorStop(1, 'rgba(13, 148, 136, 0.01)');
      ctx.fillStyle = areaGrad;
      ctx.beginPath();
      points.forEach((p, i) => {
        const px = xAt(i);
        const py = yAt(p.scenarioBalance);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.lineTo(xAt(points.length - 1), chartY + padTop + plotH);
      ctx.lineTo(xAt(0), chartY + padTop + plotH);
      ctx.closePath();
      ctx.fill();

      // Solid simulated curve
      ctx.strokeStyle =
        summary.scenarioMinBalance < 0
          ? '#f43f5e'
          : summary.crunchDayCount > 0
            ? '#f59e0b'
            : '#14b8a6';
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      points.forEach((p, i) => {
        const px = xAt(i);
        const py = yAt(p.scenarioBalance);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      // Start & End Date labels
      ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
      ctx.font = '500 13px Inter, -apple-system, sans-serif';
      ctx.fillText(formatShortDate(points[0].date), chartX + padX, chartY + chartH - 12);
      const endLabel = formatShortDate(points[points.length - 1].date);
      const endW = ctx.measureText(endLabel).width;
      ctx.fillText(endLabel, chartX + chartW - padX - endW, chartY + chartH - 12);
    }

    // Footer Strip (Plan comparison summary + privacy tagline)
    const footerY = 608;
    ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
    ctx.font = '500 14px Inter, -apple-system, sans-serif';
    const leftFooter =
      comparedPlans.length > 0
        ? `Comparing: Current vs ${comparedPlans.map((c) => c.plan.name).join(' · ')}`
        : `Weekly living spend: ${
            privacyMode
              ? 'Included'
              : `${formatCurrency(summary.weeklyVariableSpend, currency, { decimals: 0 })}/wk`
          }`;
    ctx.fillText(leftFooter, 68, footerY);

    const rightFooter = 'Generated 100% locally in-browser · Zero cloud servers';
    const rightW = ctx.measureText(rightFooter).width;
    ctx.fillText(rightFooter, CARD_W - 68 - rightW, footerY);
  }, [open, simulation, insights, comparedPlans, currency, privacyMode, cardTheme]);

  if (!open) return null;

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tideline-forecast-card.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onDownloaded?.();
    }, 'image/png');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-card-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-stone-200/90 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-700/80 dark:bg-[#0f1623]">
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-stone-300 sm:hidden dark:bg-slate-700" />
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4 sm:px-6 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400">
              <Share2 className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="share-card-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-50"
              >
                Privacy-Safe Forecast Share Card
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Rendered 100% client-side as a crisp 1200×675 PNG.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close share card modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Controls + Live Canvas Preview */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-stone-200/80 bg-stone-50/75 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900/50">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
              <input
                type="checkbox"
                checked={privacyMode}
                onChange={(e) => setPrivacyMode(e.target.checked)}
                className="rounded border-stone-300 text-teal-600 focus:ring-teal-500"
              />
              <EyeOff className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Privacy Mode (Blur Exact $)</span>
            </label>

            <div className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setCardTheme('dark')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  cardTheme === 'dark'
                    ? 'bg-slate-900 text-white dark:bg-slate-700'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Dark Card
              </button>
              <button
                type="button"
                onClick={() => setCardTheme('light')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  cardTheme === 'light'
                    ? 'bg-stone-100 text-slate-900 dark:bg-slate-600 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Light Card
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-stone-200/90 shadow-md dark:border-slate-800">
            <canvas
              ref={canvasRef}
              width={CARD_W}
              height={CARD_H}
              className="block aspect-[16/9] h-auto w-full"
            />
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
            <span>
              Image is rendered directly on your device canvas — never uploaded to any server.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-stone-100 bg-stone-50/70 px-5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-3.5 dark:border-slate-800 dark:bg-slate-900/60">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Download className="h-3.5 w-3.5" />
            Download PNG
          </button>
        </div>
      </div>
    </div>
  );
}
