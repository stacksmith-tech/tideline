import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Coffee,
  CreditCard,
  Home,
  Plus,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { runProjection } from '../engine';
import {
  addDaysIso,
  formatCompactCurrency,
  formatCurrency,
  formatShortDate,
  formatSignedCurrency,
  nextMonthlyDayIso,
  todayIso,
} from '../state/format';
import type { QuickSetupPayload } from '../state/useTideLine';
import type {
  AppSettings,
  Cadence,
  IsoDate,
  RecurringRule,
  ThemeMode,
} from '../types/domain';

interface QuickSetupModalProps {
  open: boolean;
  isFirstRun?: boolean;
  onClose: () => void;
  onSwitchToImport?: () => void;
  currency: string;
  theme: ThemeMode;
  onComplete: (payload: QuickSetupPayload) => Promise<void> | void;
}

interface BillDraft {
  id: string;
  name: string;
  category: string;
  enabled: boolean;
  amount: number;
  dayOfMonth: number;
  custom?: boolean;
}

interface SubscriptionDraft {
  id: string;
  name: string;
  category: string;
  enabled: boolean;
  amount: number;
  dayOfMonth: number;
}

const STEPS = [
  { id: 1, label: 'Balance' },
  { id: 2, label: 'Income' },
  { id: 3, label: 'Big Bills' },
  { id: 4, label: 'Launch' },
] as const;

const BUFFER_PRESETS = [500, 1000, 1500, 2500];

const INCOME_CADENCES: Array<{ value: Cadence; label: string }> = [
  { value: 'biweekly', label: 'Biweekly (every 2 wks)' },
  { value: 'semimonthly', label: 'Semi-monthly (1st & 15th)' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'weekly', label: 'Weekly' },
];

const INITIAL_BILLS: BillDraft[] = [
  {
    id: 'rent',
    name: 'Rent / Mortgage',
    category: 'Housing',
    enabled: true,
    amount: 1800,
    dayOfMonth: 1,
  },
  {
    id: 'cc',
    name: 'Credit Card Autopay',
    category: 'Debt',
    enabled: false,
    amount: 450,
    dayOfMonth: 15,
  },
  {
    id: 'utilities',
    name: 'Utilities / Electric',
    category: 'Utilities',
    enabled: true,
    amount: 140,
    dayOfMonth: 12,
  },
  {
    id: 'car',
    name: 'Car Payment / Transit',
    category: 'Transport',
    enabled: false,
    amount: 380,
    dayOfMonth: 20,
  },
  {
    id: 'insurance',
    name: 'Insurance / Childcare',
    category: 'Insurance',
    enabled: false,
    amount: 185,
    dayOfMonth: 5,
  },
];

const INITIAL_SUBSCRIPTIONS: SubscriptionDraft[] = [
  { id: 'internet', name: 'Internet', category: 'Utilities', enabled: true, amount: 75, dayOfMonth: 18 },
  { id: 'phone', name: 'Phone', category: 'Utilities', enabled: true, amount: 65, dayOfMonth: 22 },
  { id: 'streaming', name: 'Streaming', category: 'Subscriptions', enabled: true, amount: 20, dayOfMonth: 8 },
  { id: 'spotify', name: 'Spotify', category: 'Subscriptions', enabled: false, amount: 12, dayOfMonth: 11 },
  { id: 'gym', name: 'Gym', category: 'Health', enabled: false, amount: 50, dayOfMonth: 4 },
  { id: 'cloud', name: 'Cloud Storage', category: 'Subscriptions', enabled: false, amount: 10, dayOfMonth: 19 },
];

function monthlyMultiplier(cadence: Cadence): number {
  switch (cadence) {
    case 'weekly':
      return 52 / 12;
    case 'biweekly':
      return 26 / 12;
    case 'semimonthly':
      return 2;
    case 'quarterly':
      return 1 / 3;
    case 'annual':
      return 1 / 12;
    default:
      return 1;
  }
}

export function QuickSetupModal({
  open,
  isFirstRun = false,
  onClose,
  onSwitchToImport,
  currency,
  theme,
  onComplete,
}: QuickSetupModalProps) {
  const today = useMemo(() => todayIso(), []);
  const [step, setStep] = useState<number>(1);
  const [submitting, setSubmitting] = useState(false);

  // Step 1: Starting Balance & Safety Buffer
  const [startingBalanceStr, setStartingBalanceStr] = useState('3200');
  const [safetyBufferStr, setSafetyBufferStr] = useState('1000');

  // Step 2: Income Streams
  const [primaryName, setPrimaryName] = useState('Paycheck');
  const [primaryAmountStr, setPrimaryAmountStr] = useState('2400');
  const [primaryCadence, setPrimaryCadence] = useState<Cadence>('biweekly');
  const [primaryNextDate, setPrimaryNextDate] = useState<IsoDate>(() =>
    addDaysIso(today, 5),
  );

  const [hasSecondIncome, setHasSecondIncome] = useState(false);
  const [secondName, setSecondName] = useState('Partner Paycheck / Side Gig');
  const [secondAmountStr, setSecondAmountStr] = useState('1200');
  const [secondCadence, setSecondCadence] = useState<Cadence>('monthly');
  const [secondNextDate, setSecondNextDate] = useState<IsoDate>(() =>
    addDaysIso(today, 12),
  );

  // Step 3: Big Fixed Bills
  const [bills, setBills] = useState<BillDraft[]>(INITIAL_BILLS);
  const [addingBill, setAddingBill] = useState(false);
  const [customBillName, setCustomBillName] = useState('');
  const [customBillAmount, setCustomBillAmount] = useState('120');
  const [customBillDay, setCustomBillDay] = useState('15');

  // Step 4: Subscriptions & Weekly Living Spend
  const [subs, setSubs] = useState<SubscriptionDraft[]>(INITIAL_SUBSCRIPTIONS);
  const [weeklyLivingSpend, setWeeklyLivingSpend] = useState<number>(150);

  // Reset step on re-open
  useEffect(() => {
    if (open) {
      setStep(1);
      setSubmitting(false);
    }
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const startingBalance = Math.max(
    -1_000_000,
    Number.parseFloat(startingBalanceStr) || 0,
  );
  const safetyBuffer = Math.max(0, Number.parseFloat(safetyBufferStr) || 0);

  // Build RecurringRule[] from current wizard answers for live 90-day preview
  const draftRules: RecurringRule[] = useMemo(() => {
    const out: RecurringRule[] = [];

    const primaryAmt = Math.abs(Number.parseFloat(primaryAmountStr) || 0);
    if (primaryName.trim() && primaryAmt > 0) {
      out.push({
        id: 'qs-income-primary',
        merchant: primaryName.trim(),
        category: 'Income',
        amount: Math.round(primaryAmt * 100) / 100,
        cadence: primaryCadence,
        nextDate: primaryNextDate || today,
        active: true,
        confidence: 1,
        isAutoDetected: false,
        dayShiftOverride: 0,
      });
    }

    const secondAmt = Math.abs(Number.parseFloat(secondAmountStr) || 0);
    if (hasSecondIncome && secondName.trim() && secondAmt > 0) {
      out.push({
        id: 'qs-income-secondary',
        merchant: secondName.trim(),
        category: 'Income',
        amount: Math.round(secondAmt * 100) / 100,
        cadence: secondCadence,
        nextDate: secondNextDate || today,
        active: true,
        confidence: 1,
        isAutoDetected: false,
        dayShiftOverride: 0,
      });
    }

    for (const bill of bills) {
      if (!bill.enabled || bill.amount <= 0 || !bill.name.trim()) continue;
      const day = Math.max(1, Math.min(31, Math.round(bill.dayOfMonth || 1)));
      out.push({
        id: `qs-bill-${bill.id}`,
        merchant: bill.name.trim(),
        category: bill.category,
        amount: -Math.round(Math.abs(bill.amount) * 100) / 100,
        cadence: 'monthly',
        nextDate: nextMonthlyDayIso(today, day),
        active: true,
        confidence: 1,
        isAutoDetected: false,
        dayShiftOverride: 0,
      });
    }

    for (const sub of subs) {
      if (!sub.enabled || sub.amount <= 0) continue;
      out.push({
        id: `qs-sub-${sub.id}`,
        merchant: sub.name,
        category: sub.category,
        amount: -Math.round(Math.abs(sub.amount) * 100) / 100,
        cadence: 'monthly',
        nextDate: nextMonthlyDayIso(today, sub.dayOfMonth),
        active: true,
        confidence: 1,
        isAutoDetected: false,
        dayShiftOverride: 0,
      });
    }

    return out;
  }, [
    primaryName,
    primaryAmountStr,
    primaryCadence,
    primaryNextDate,
    hasSecondIncome,
    secondName,
    secondAmountStr,
    secondCadence,
    secondNextDate,
    bills,
    subs,
    today,
  ]);

  // Live 90-day forecast simulation as the user fills out the wizard
  const previewSim = useMemo(() => {
    const previewSettings: AppSettings = {
      startingBalance,
      balanceAsOfDate: today,
      safetyBuffer,
      horizonDays: 90,
      currency,
      activePersona: null,
      theme,
      weeklyVariableSpend: weeklyLivingSpend,
    };
    return runProjection({
      settings: previewSettings,
      recurringRules: draftRules,
      whatIfItems: [],
    });
  }, [startingBalance, safetyBuffer, today, currency, theme, draftRules, weeklyLivingSpend]);

  const monthlyStats = useMemo(() => {
    let monthlyIn = 0;
    let monthlyOut = (weeklyLivingSpend * 52) / 12;
    for (const r of draftRules) {
      const m = Math.abs(r.amount) * monthlyMultiplier(r.cadence);
      if (r.amount >= 0) monthlyIn += m;
      else monthlyOut += m;
    }
    return { monthlyIn, monthlyOut, net: monthlyIn - monthlyOut };
  }, [draftRules, weeklyLivingSpend]);

  // Mini SVG sparkline geometry for Step 4 live preview card
  const sparkline = useMemo(() => {
    const pts = previewSim.points;
    const width = 460;
    const height = 88;
    const padX = 6;
    const padY = 10;
    if (pts.length < 2) {
      return { path: '', area: '', bufferY: height / 2, zeroY: height, showZero: false, width, height };
    }
    let minV = Math.min(safetyBuffer, startingBalance);
    let maxV = Math.max(safetyBuffer, startingBalance);
    for (const p of pts) {
      if (p.scenarioBalance < minV) minV = p.scenarioBalance;
      if (p.scenarioBalance > maxV) maxV = p.scenarioBalance;
    }
    if (minV < 300) minV = Math.min(minV, 0);
    const span = Math.max(200, maxV - minV);
    const yMin = minV - span * 0.12;
    const yMax = maxV + span * 0.1;

    const xAt = (i: number) => padX + (i / (pts.length - 1)) * (width - padX * 2);
    const yAt = (v: number) =>
      padY + (1 - (v - yMin) / Math.max(1, yMax - yMin)) * (height - padY * 2);

    const coords = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.scenarioBalance).toFixed(1)}`);
    const path = coords.join(' ');
    const area = `${path} L${xAt(pts.length - 1).toFixed(1)},${(height - padY).toFixed(1)} L${xAt(0).toFixed(1)},${(height - padY).toFixed(1)} Z`;

    return {
      path,
      area,
      bufferY: Math.max(padY, Math.min(height - padY, yAt(safetyBuffer))),
      zeroY: yAt(0),
      showZero: yMin <= 0 && yMax >= 0,
      width,
      height,
    };
  }, [previewSim.points, safetyBuffer, startingBalance]);

  if (!open) return null;

  const { summary } = previewSim;
  const isOverdraft = summary.scenarioMinBalance < 0;
  const isCrunch = !isOverdraft && summary.crunchDayCount > 0;

  const toggleBill = (id: string) => {
    setBills((prev) =>
      prev.map((b) => (b.id === id ? { ...b, enabled: !b.enabled } : b)),
    );
  };

  const updateBill = (id: string, patch: Partial<BillDraft>) => {
    setBills((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const removeCustomBill = (id: string) => {
    setBills((prev) => prev.filter((b) => b.id !== id));
  };

  const handleAddCustomBill = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.abs(Number.parseFloat(customBillAmount) || 0);
    const day = Math.max(1, Math.min(31, Number.parseInt(customBillDay, 10) || 1));
    if (!customBillName.trim() || amt <= 0) return;

    setBills((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        name: customBillName.trim(),
        category: 'Bills',
        enabled: true,
        amount: amt,
        dayOfMonth: day,
        custom: true,
      },
    ]);
    setCustomBillName('');
    setCustomBillAmount('100');
    setCustomBillDay('15');
    setAddingBill(false);
  };

  const toggleSub = (id: string) => {
    setSubs((prev) =>
      prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)),
    );
  };

  const updateSubAmount = (id: string, amount: number) => {
    setSubs((prev) =>
      prev.map((s) => (s.id === id ? { ...s, amount: Math.max(0, amount) } : s)),
    );
  };

  const handleLaunch = async () => {
    setSubmitting(true);
    try {
      await onComplete({
        startingBalance,
        safetyBuffer,
        weeklyVariableSpend: weeklyLivingSpend,
        recurringRules: draftRules,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const getBillIcon = (id: string) => {
    if (id === 'rent') return Home;
    if (id === 'cc') return CreditCard;
    if (id === 'utilities') return Zap;
    if (id === 'car') return Car;
    if (id === 'insurance') return ShieldCheck;
    return Calendar;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-setup-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-stone-200/90 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-700/80 dark:bg-[#0f1623]">
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-stone-300 sm:hidden dark:bg-slate-700" />
        {/* Header & Stepper */}
        <div className="border-b border-stone-100 px-6 pt-4 pb-4 dark:border-slate-800">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 to-sky-600 text-white shadow-xs">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h2
                  id="quick-setup-title"
                  className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50"
                >
                  {isFirstRun
                    ? 'Welcome to TideLine — 60-Second Cash-Flow Setup'
                    : '60-Second Personal Forecast Setup'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isFirstRun
                    ? '100% local in your browser · No bank login or PDF uploads required'
                    : 'No bank login or CSV download needed — stored 100% locally in your browser.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label="Close quick setup"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 4-Step Progress Bar */}
          <div className="mt-4 grid grid-cols-4 gap-2">
            {STEPS.map((s) => {
              const isDone = step > s.id;
              const isActive = step === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStep(s.id)}
                  className="group text-left"
                >
                  <div
                    className={`h-1.5 w-full rounded-full transition-colors ${
                      isDone || isActive
                        ? 'bg-teal-600 dark:bg-teal-500'
                        : 'bg-stone-200 dark:bg-slate-800'
                    }`}
                  />
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold tabular-nums ${
                        isDone
                          ? 'bg-teal-600 text-white dark:bg-teal-500'
                          : isActive
                            ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                            : 'bg-stone-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                      }`}
                    >
                      {isDone ? <Check className="h-2.5 w-2.5" /> : s.id}
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        isActive
                          ? 'text-slate-900 dark:text-white'
                          : 'text-slate-500 group-hover:text-slate-800 dark:text-slate-400 dark:group-hover:text-slate-200'
                      }`}
                    >
                      {s.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Compact Forecast Ticker (Steps 1-3) */}
        {step < 4 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-stone-50/75 px-6 py-2 text-[11px] dark:border-slate-800/80 dark:bg-slate-900/50">
            <span className="font-medium text-slate-500 dark:text-slate-400">
              Live 90-day preview:
            </span>
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span className="text-slate-600 dark:text-slate-300">
                Projected low:{' '}
                <strong
                  className={`font-mono font-semibold ${
                    isOverdraft
                      ? 'text-rose-600 dark:text-rose-400'
                      : isCrunch
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-teal-700 dark:text-teal-400'
                  }`}
                >
                  {formatCurrency(summary.scenarioMinBalance, currency, { decimals: 0 })}
                </strong>
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              {summary.crunchDayCount === 0 ? (
                <span className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  All clear above {formatCompactCurrency(safetyBuffer, currency)}
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    isOverdraft
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {summary.crunchDayCount} crunch day{summary.crunchDayCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Step Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {/* STEP 1: STARTING POINT */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  What&apos;s your checking balance today?
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  A rough ballpark works great — you can always edit it with one click later.
                </p>

                <div className="relative mt-3">
                  <Wallet className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-teal-600 dark:text-teal-400" />
                  <span className="pointer-events-none absolute left-11 top-1/2 -translate-y-1/2 text-2xl font-semibold text-slate-400">
                    $
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    autoFocus
                    value={startingBalanceStr}
                    onChange={(e) => setStartingBalanceStr(e.target.value)}
                    placeholder="3200"
                    className="w-full rounded-xl border border-stone-200/90 bg-stone-50/70 py-3.5 pl-16 pr-4 font-mono text-2xl font-semibold tabular-nums text-slate-900 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-stone-200/80 bg-stone-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/40">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Safety Buffer Threshold
                    </h4>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      TideLine flags any day your balance dips below this comfort floor.
                    </p>
                  </div>
                  <div className="relative w-28 shrink-0">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                      $
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="50"
                      value={safetyBufferStr}
                      onChange={(e) => setSafetyBufferStr(e.target.value)}
                      className="w-full rounded-lg border border-stone-200 bg-white py-1.5 pl-6 pr-2.5 text-right font-mono text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {BUFFER_PRESETS.map((preset) => {
                    const selected = Math.abs(safetyBuffer - preset) < 1;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSafetyBufferStr(String(preset))}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold tabular-nums transition ${
                          selected
                            ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-600 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'border-stone-200 bg-white text-slate-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {formatCurrency(preset, currency, { decimals: 0 })}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: PAYCHECK / INCOME */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  When does your paycheck land?
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Enter your net take-home deposit so TideLine maps paydays against bill due dates.
                </p>
              </div>

              <div className="rounded-xl border border-stone-200/90 bg-white p-4 dark:border-slate-800 dark:bg-[#131c2e]">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Income Label
                    </label>
                    <input
                      type="text"
                      value={primaryName}
                      onChange={(e) => setPrimaryName(e.target.value)}
                      placeholder="Paycheck"
                      className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50/70 px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Take-Home Amount ($)
                    </label>
                    <div className="relative mt-1">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-teal-600 dark:text-teal-400">
                        +$
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="10"
                        value={primaryAmountStr}
                        onChange={(e) => setPrimaryAmountStr(e.target.value)}
                        className="w-full rounded-lg border border-stone-200 bg-stone-50/70 py-2 pl-8 pr-3 font-mono text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Pay Cadence
                    </label>
                    <select
                      value={primaryCadence}
                      onChange={(e) => setPrimaryCadence(e.target.value as Cadence)}
                      className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50/70 px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      {INCOME_CADENCES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Next Payday
                    </label>
                    <input
                      type="date"
                      value={primaryNextDate}
                      onChange={(e) => setPrimaryNextDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50/70 px-2.5 py-2 text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              {/* Optional 2nd Income Stream */}
              <div className="rounded-xl border border-stone-200/80 bg-stone-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/40">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Add a 2nd income stream
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Partner paycheck, freelance retainer, or recurring side income.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hasSecondIncome}
                    onClick={() => setHasSecondIncome((v) => !v)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      hasSecondIncome
                        ? 'bg-teal-600 dark:bg-teal-500'
                        : 'bg-stone-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                        hasSecondIncome ? 'translate-x-[18px]' : 'translate-x-[3px]'
                      }`}
                    />
                  </button>
                </div>

                {hasSecondIncome && (
                  <div className="mt-3.5 grid grid-cols-1 gap-3 border-t border-stone-200/70 pt-3.5 sm:grid-cols-2 dark:border-slate-800">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        2nd Income Label
                      </label>
                      <input
                        type="text"
                        value={secondName}
                        onChange={(e) => setSecondName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Take-Home Amount ($)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="10"
                        value={secondAmountStr}
                        onChange={(e) => setSecondAmountStr(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-1.5 font-mono text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Cadence
                      </label>
                      <select
                        value={secondCadence}
                        onChange={(e) => setSecondCadence(e.target.value as Cadence)}
                        className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      >
                        {INCOME_CADENCES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Next Deposit Date
                      </label>
                      <input
                        type="date"
                        value={secondNextDate}
                        onChange={(e) => setSecondNextDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: HOUSING & BIG FIXED BILLS */}
          {step === 3 && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Housing & big monthly bills
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Toggle the bills that apply and tweak the amount &amp; due day of the month.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAddingBill((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {addingBill ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {addingBill ? 'Cancel' : 'Add Custom Bill'}
                </button>
              </div>

              {addingBill && (
                <form
                  onSubmit={handleAddCustomBill}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-teal-200/80 bg-teal-50/50 p-3 sm:grid-cols-12 dark:border-teal-900/60 dark:bg-teal-950/30"
                >
                  <input
                    type="text"
                    required
                    placeholder="Bill name (e.g. Student Loan)"
                    value={customBillName}
                    onChange={(e) => setCustomBillName(e.target.value)}
                    className="sm:col-span-5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    placeholder="Amount"
                    value={customBillAmount}
                    onChange={(e) => setCustomBillAmount(e.target.value)}
                    className="sm:col-span-3 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <input
                    type="number"
                    min="1"
                    max="31"
                    required
                    placeholder="Day"
                    value={customBillDay}
                    onChange={(e) => setCustomBillDay(e.target.value)}
                    className="sm:col-span-2 rounded-lg border border-stone-200 bg-white px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    className="sm:col-span-2 rounded-lg bg-teal-600 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                  >
                    Add
                  </button>
                </form>
              )}

              <div className="space-y-2">
                {bills.map((bill) => {
                  const Icon = getBillIcon(bill.id);
                  return (
                    <div
                      key={bill.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition ${
                        bill.enabled
                          ? 'border-stone-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-700/80 dark:bg-[#131c2e]'
                          : 'border-stone-200/60 bg-stone-50/50 opacity-75 hover:opacity-100 dark:border-slate-800/70 dark:bg-slate-900/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleBill(bill.id)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                            bill.enabled
                              ? 'border-teal-600 bg-teal-600 text-white dark:border-teal-500 dark:bg-teal-500'
                              : 'border-stone-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                          }`}
                        >
                          {bill.enabled && <Check className="h-3 w-3" />}
                        </span>
                        <Icon className="h-4 w-4 shrink-0 text-slate-400" />
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {bill.name}
                        </span>
                      </button>

                      <div className="flex items-center gap-2">
                        <div className="relative w-24">
                          <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                            $
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="5"
                            disabled={!bill.enabled}
                            value={bill.amount}
                            onChange={(e) =>
                              updateBill(bill.id, {
                                amount: Math.max(0, Number.parseFloat(e.target.value) || 0),
                              })
                            }
                            aria-label={`${bill.name} amount`}
                            className="w-full rounded-lg border border-stone-200 bg-stone-50 py-1 pl-5 pr-2 text-right font-mono text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-teal-500 focus:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                          />
                        </div>

                        <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>Day</span>
                          <input
                            type="number"
                            min="1"
                            max="31"
                            disabled={!bill.enabled}
                            value={bill.dayOfMonth}
                            onChange={(e) =>
                              updateBill(bill.id, {
                                dayOfMonth: Math.max(
                                  1,
                                  Math.min(31, Number.parseInt(e.target.value, 10) || 1),
                                ),
                              })
                            }
                            aria-label={`${bill.name} due day`}
                            className="w-12 rounded-lg border border-stone-200 bg-stone-50 px-1.5 py-1 text-center font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 focus:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                          />
                        </div>

                        {bill.custom && (
                          <button
                            type="button"
                            onClick={() => removeCustomBill(bill.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                            aria-label={`Remove ${bill.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 4: SUBSCRIPTIONS & LIVE 90-DAY LAUNCH REVIEW */}
          {step === 4 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Quick-tap everyday subscriptions
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Tap to include and adjust monthly amounts inline.
                </p>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {subs.map((sub) => (
                    <div
                      key={sub.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                        sub.enabled
                          ? 'border-teal-400/80 bg-teal-50/60 dark:border-teal-600/80 dark:bg-teal-950/40'
                          : 'border-stone-200/80 bg-white hover:border-stone-300 dark:border-slate-800 dark:bg-slate-900/50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSub(sub.id)}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-white ${
                            sub.enabled
                              ? 'border-teal-600 bg-teal-600 dark:border-teal-500 dark:bg-teal-500'
                              : 'border-stone-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                          }`}
                        >
                          {sub.enabled && <Check className="h-2.5 w-2.5" />}
                        </span>
                        <span className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                          {sub.name}
                        </span>
                      </button>

                      <div className="relative w-14 shrink-0">
                        <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">
                          $
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={sub.amount}
                          onChange={(e) =>
                            updateSubAmount(
                              sub.id,
                              Number.parseFloat(e.target.value) || 0,
                            )
                          }
                          aria-label={`${sub.name} monthly cost`}
                          className="w-full rounded-md border border-stone-200/90 bg-white py-0.5 pl-3.5 pr-1 text-right font-mono text-[11px] font-semibold tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Weekly Living Spend Slider (Groceries, Dining, Everyday) */}
              <div className="rounded-xl border border-stone-200/90 bg-white p-3.5 dark:border-slate-800 dark:bg-[#131c2e]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Coffee className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Weekly Living Spend
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Groceries, coffee, dining &amp; day-to-day spending
                      </div>
                    </div>
                  </div>
                  <span className="rounded-md bg-stone-100 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-slate-900 dark:bg-slate-800 dark:text-white">
                    {formatCurrency(weeklyLivingSpend, currency, { decimals: 0 })}/wk
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={600}
                  step={5}
                  value={weeklyLivingSpend}
                  onChange={(e) => setWeeklyLivingSpend(Number(e.target.value))}
                  aria-label="Weekly living spend slider"
                  className="tideline-slider mt-2.5 w-full"
                />
              </div>

              {/* Live 90-Day Forecast Preview Card */}
              <div className="rounded-2xl border border-stone-200/90 bg-stone-50/70 p-4 dark:border-slate-700/80 dark:bg-[#131c2e]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Your Live 90-Day Forecast Preview
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {draftRules.length} recurring rule{draftRules.length === 1 ? '' : 's'} simulated day-by-day
                    </div>
                  </div>
                  {summary.crunchDayCount === 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-100/90 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      All Clear
                    </span>
                  ) : isOverdraft ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Overdraft Risk ({summary.crunchDayCount}d)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {summary.crunchDayCount} Crunch Day{summary.crunchDayCount === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                {/* Mini Sparkline Chart */}
                <div className="mt-3 rounded-xl border border-stone-200/70 bg-white px-3 py-2 dark:border-slate-800 dark:bg-[#0f1623]">
                  <svg
                    viewBox={`0 0 ${sparkline.width} ${sparkline.height}`}
                    className="h-20 w-full overflow-visible"
                    aria-label="90-day balance forecast sparkline"
                  >
                    {sparkline.showZero && (
                      <line
                        x1={0}
                        x2={sparkline.width}
                        y1={sparkline.zeroY}
                        y2={sparkline.zeroY}
                        stroke="#e11d48"
                        strokeOpacity={0.45}
                        strokeWidth={1}
                        strokeDasharray="3 3"
                      />
                    )}
                    <line
                      x1={0}
                      x2={sparkline.width}
                      y1={sparkline.bufferY}
                      y2={sparkline.bufferY}
                      stroke="#d97706"
                      strokeOpacity={0.7}
                      strokeWidth={1.2}
                      strokeDasharray="5 4"
                    />
                    {sparkline.area && (
                      <path
                        d={sparkline.area}
                        fill={
                          isOverdraft
                            ? 'rgba(225, 29, 72, 0.10)'
                            : isCrunch
                              ? 'rgba(217, 119, 6, 0.10)'
                              : 'rgba(13, 148, 136, 0.12)'
                        }
                      />
                    )}
                    {sparkline.path && (
                      <path
                        d={sparkline.path}
                        fill="none"
                        stroke={
                          isOverdraft ? '#e11d48' : isCrunch ? '#d97706' : '#0d9488'
                        }
                        strokeWidth={2.25}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </svg>
                </div>

                {/* 3 Crisp Preview Metrics */}
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-stone-200/70 bg-white px-3 py-2 dark:border-slate-800 dark:bg-[#0f1623]">
                    <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      90d Projected Low
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                        isOverdraft
                          ? 'text-rose-600 dark:text-rose-400'
                          : isCrunch
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {formatCurrency(summary.scenarioMinBalance, currency, { decimals: 0 })}
                    </div>
                    <div className="text-[10px] tabular-nums text-slate-400">
                      on {formatShortDate(summary.scenarioMinDate)}
                    </div>
                  </div>

                  <div className="rounded-xl border border-stone-200/70 bg-white px-3 py-2 dark:border-slate-800 dark:bg-[#0f1623]">
                    <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Est. Monthly Net
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                        monthlyStats.net >= 0
                          ? 'text-teal-700 dark:text-teal-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatSignedCurrency(monthlyStats.net, currency, { decimals: 0 })}
                    </div>
                    <div className="text-[10px] tabular-nums text-slate-400">
                      {formatCompactCurrency(monthlyStats.monthlyIn, currency)} in ·{' '}
                      {formatCompactCurrency(monthlyStats.monthlyOut, currency)} out
                    </div>
                  </div>

                  <div className="rounded-xl border border-stone-200/70 bg-white px-3 py-2 dark:border-slate-800 dark:bg-[#0f1623]">
                    <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      90d End Balance
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatCurrency(summary.endScenarioBalance, currency, { decimals: 0 })}
                    </div>
                    <div className="text-[10px] tabular-nums text-slate-400">
                      Buffer {formatCompactCurrency(safetyBuffer, currency)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 bg-stone-50/70 px-5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-3.5 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex flex-wrap items-center gap-2">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg px-2.5 py-2 text-xs font-medium text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  {isFirstRun ? 'Skip' : 'Cancel'}
                </button>
                {isFirstRun && onSwitchToImport && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onSwitchToImport();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-semibold text-teal-700 transition hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950/50"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    <span>
                      <span className="hidden sm:inline">Prefer pasting? </span>
                      Paste / Import →
                    </span>
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(4, s + 1))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleLaunch()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-50 dark:bg-teal-500 dark:hover:bg-teal-400"
              >
                <Rocket className="h-3.5 w-3.5" />
                {submitting ? 'Launching…' : 'Launch My Forecast'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
