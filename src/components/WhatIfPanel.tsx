import { useEffect, useState } from 'react';
import {
  Calendar,
  CreditCard,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { computeDebtPayoff } from '../engine';
import {
  addDaysIso,
  CADENCE_LABELS,
  formatCurrency,
  formatMonthYear,
  formatSignedCurrency,
} from '../state/format';
import type {
  Cadence,
  IsoDate,
  WhatIfItem,
  WhatIfType,
} from '../types/domain';

interface WhatIfPanelProps {
  items: readonly WhatIfItem[];
  referenceDate: IsoDate;
  currency: string;
  openComposerSignal?: number;
  onToggle: (id: string) => void;
  onUpsert: (item: WhatIfItem) => void;
  onDelete: (id: string) => void;
}

const TYPE_META: Record<
  WhatIfType,
  { label: string; shortLabel: string; color: string; icon: typeof Zap }
> = {
  one_time: {
    label: 'One-Time Purchase / Windfall',
    shortLabel: 'One-Time',
    color: '#0ea5e9',
    icon: Zap,
  },
  recurring: {
    label: 'New Recurring Bill / Savings',
    shortLabel: 'Recurring',
    color: '#8b5cf6',
    icon: Repeat,
  },
  debt_payoff: {
    label: 'Extra Debt Payoff',
    shortLabel: 'Debt Payoff',
    color: '#f59e0b',
    icon: CreditCard,
  },
  income_change: {
    label: 'Income Change / Side Gig',
    shortLabel: 'Income',
    color: '#10b981',
    icon: TrendingUp,
  },
};

const CADENCE_OPTIONS: Cadence[] = [
  'weekly',
  'biweekly',
  'semimonthly',
  'monthly',
  'quarterly',
  'annual',
];

function getSliderConfig(item: WhatIfItem): { min: number; max: number; step: number } {
  const abs = Math.abs(item.amount);
  if (item.type === 'debt_payoff') {
    return {
      min: 0,
      max: Math.max(600, Math.ceil(abs / 100) * 100 + 200),
      step: 10,
    };
  }
  if (item.type === 'one_time') {
    return {
      min: 0,
      max: Math.max(3500, Math.ceil((abs * 1.6) / 250) * 250),
      step: 25,
    };
  }
  return {
    min: 0,
    max: Math.max(1500, Math.ceil((abs * 1.8) / 100) * 100),
    step: 10,
  };
}

export function WhatIfPanel({
  items,
  referenceDate,
  currency,
  openComposerSignal = 0,
  onToggle,
  onUpsert,
  onDelete,
}: WhatIfPanelProps) {
  const [composerOpen, setComposerOpen] = useState(false);

  useEffect(() => {
    if (openComposerSignal > 0) {
      setComposerOpen(true);
    }
  }, [openComposerSignal]);

  // Composer form state
  const [type, setType] = useState<WhatIfType>('one_time');
  const [title, setTitle] = useState('');
  const [amountStr, setAmountStr] = useState('500');
  const [isPositive, setIsPositive] = useState(false);
  const [startDate, setStartDate] = useState<IsoDate>(() =>
    addDaysIso(referenceDate, 14),
  );
  const [cadence, setCadence] = useState<Cadence>('monthly');
  const [debtBalanceStr, setDebtBalanceStr] = useState('4200');
  const [debtAprStr, setDebtAprStr] = useState('22.9');
  const [debtMinStr, setDebtMinStr] = useState('125');

  const activeCount = items.filter((i) => i.enabled).length;

  const openComposer = () => {
    setType('one_time');
    setTitle('');
    setAmountStr('600');
    setIsPositive(false);
    setStartDate(addDaysIso(referenceDate, 14));
    setCadence('monthly');
    setComposerOpen(true);
  };

  const handleTypeSelect = (nextType: WhatIfType) => {
    setType(nextType);
    if (nextType === 'income_change') {
      setIsPositive(true);
      setAmountStr('500');
    } else if (nextType === 'debt_payoff') {
      setIsPositive(true);
      setAmountStr('150');
    } else if (nextType === 'recurring') {
      setIsPositive(false);
      setAmountStr('250');
    } else {
      setIsPositive(false);
      setAmountStr('600');
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const rawAmt = Math.abs(Number.parseFloat(amountStr) || 0);
    if (!title.trim() || rawAmt <= 0) return;

    const signedAmount =
      type === 'debt_payoff' ? rawAmt : isPositive ? rawAmt : -rawAmt;

    const newItem: WhatIfItem = {
      id: `wi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      type,
      enabled: true,
      amount: signedAmount,
      startDate: startDate || referenceDate,
      cadence: type === 'recurring' || type === 'income_change' ? cadence : undefined,
      debtBalance:
        type === 'debt_payoff'
          ? Math.max(100, Number.parseFloat(debtBalanceStr) || 3000)
          : undefined,
      debtApr:
        type === 'debt_payoff'
          ? Math.max(0, Number.parseFloat(debtAprStr) || 19.9)
          : undefined,
      debtMinPayment:
        type === 'debt_payoff'
          ? Math.max(25, Number.parseFloat(debtMinStr) || 100)
          : undefined,
      color: TYPE_META[type].color,
    };

    onUpsert(newItem);
    setComposerOpen(false);
    setTitle('');
  };

  return (
    <aside className="flex flex-col rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800/90 dark:bg-[#0f1623]">
      {/* Studio Header */}
      <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-3.5 dark:border-slate-800/80">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              Test a Decision
            </h2>
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {activeCount}/{items.length} on
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Try a purchase, bill change, or extra payoff live
          </p>
        </div>

        <button
          type="button"
          onClick={() => (composerOpen ? setComposerOpen(false) : openComposer())}
          className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500"
        >
          {composerOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          <span>{composerOpen ? 'Cancel' : 'Add'}</span>
        </button>
      </div>

      {/* Inline Add What-If Composer */}
      {composerOpen && (
        <form
          onSubmit={handleCreate}
          className="border-b border-stone-200/80 bg-stone-50/75 p-4 dark:border-slate-800 dark:bg-slate-900/60"
        >
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(TYPE_META) as WhatIfType[]).map((t) => {
              const meta = TYPE_META[t];
              const Icon = meta.icon;
              const selected = type === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleTypeSelect(t)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                    selected
                      ? 'border-teal-500 bg-teal-50/90 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                      : 'border-stone-200 bg-white text-slate-600 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{meta.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 space-y-2.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Scenario Title
              </label>
              <input
                type="text"
                required
                placeholder={
                  type === 'one_time'
                    ? 'e.g. Weekend Trip or Laptop Upgrade'
                    : type === 'debt_payoff'
                      ? 'e.g. Chase Sapphire Extra Payoff'
                      : type === 'income_change'
                        ? 'e.g. Consulting Retainer'
                        : 'e.g. Gym Membership or Rent Increase'
                }
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {type === 'debt_payoff' ? 'Extra / month ($)' : 'Amount ($)'}
                </label>
                <div className="mt-1 flex items-center gap-1">
                  {type !== 'debt_payoff' && (
                    <button
                      type="button"
                      onClick={() => setIsPositive((p) => !p)}
                      className={`h-[30px] shrink-0 rounded-lg border px-2 text-xs font-bold transition ${
                        isPositive
                          ? 'border-teal-300 bg-teal-50 text-teal-700 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                          : 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                      }`}
                      title="Toggle inflow (+) or outflow (-)"
                    >
                      {isPositive ? '+' : '−'}
                    </button>
                  )}
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    step="1"
                    required
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {type === 'one_time' ? 'Date' : 'Start Date'}
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

            {(type === 'recurring' || type === 'income_change') && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Frequency
                </label>
                <select
                  value={cadence}
                  onChange={(e) => setCadence(e.target.value as Cadence)}
                  className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {CADENCE_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {CADENCE_LABELS[c]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {type === 'debt_payoff' && (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    Balance ($)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="50"
                    step="50"
                    value={debtBalanceStr}
                    onChange={(e) => setDebtBalanceStr(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    APR (%)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max="45"
                    step="0.1"
                    value={debtAprStr}
                    onChange={(e) => setDebtAprStr(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    Min / mo ($)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="10"
                    step="5"
                    value={debtMinStr}
                    onChange={(e) => setDebtMinStr(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              Add to Simulation
            </button>
          </div>
        </form>
      )}

      {/* Scenario Cards List */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5 md:max-h-[540px]">
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-200 py-10 px-4 text-center dark:border-slate-800">
            <Sparkles className="h-6 w-6 text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              No test decisions yet
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Try out a trip, rent change, extra debt payment, or side gig before committing.
            </p>
            <button
              type="button"
              onClick={openComposer}
              className="mt-3 inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" />
              Test your first decision
            </button>
          </div>
        ) : (
          items.map((item) => {
            const meta = TYPE_META[item.type];
            const accent = item.color ?? meta.color;
            const sliderCfg = getSliderConfig(item);
            const sliderVal = Math.abs(item.amount);
            const debtSummary =
              item.type === 'debt_payoff'
                ? computeDebtPayoff(item, referenceDate)
                : null;
            const monthsSaved = debtSummary
              ? Math.max(0, debtSummary.baselineMonthsToPayoff - debtSummary.monthsToPayoff)
              : 0;

            const handleSliderChange = (nextAbs: number) => {
              const signed =
                item.type === 'debt_payoff'
                  ? nextAbs
                  : item.amount < 0
                    ? -nextAbs
                    : nextAbs;
              onUpsert({ ...item, amount: signed });
            };

            return (
              <div
                key={item.id}
                className={`relative overflow-hidden rounded-xl border p-3.5 transition ${
                  item.enabled
                    ? 'border-stone-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-700/80 dark:bg-[#131c2e]'
                    : 'border-stone-200/60 bg-stone-50/50 opacity-75 hover:opacity-100 dark:border-slate-800/70 dark:bg-slate-900/40'
                }`}
              >
                {/* Left Accent Stripe */}
                <span
                  className="absolute inset-y-0 left-0 w-1 transition-opacity"
                  style={{
                    backgroundColor: accent,
                    opacity: item.enabled ? 1 : 0.3,
                  }}
                />

                {/* Top Row: Title + Toggle + Delete */}
                <div className="flex items-start justify-between gap-2 pl-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {meta.shortLabel}
                      </span>
                      {item.cadence && (
                        <span className="text-[10px] text-slate-400 dark:text-slate-500">
                          {CADENCE_LABELS[item.cadence]}
                        </span>
                      )}
                      {item.type === 'debt_payoff' && item.debtBalance && (
                        <span className="text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                          {formatCurrency(item.debtBalance, currency, { decimals: 0 })} @{' '}
                          {item.debtApr ?? 0}% APR
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {/* Crisp Toggle Switch */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={item.enabled}
                      aria-label={`Toggle ${item.title}`}
                      onClick={() => onToggle(item.id)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                        item.enabled
                          ? 'bg-teal-600 dark:bg-teal-500'
                          : 'bg-stone-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                          item.enabled ? 'translate-x-[18px]' : 'translate-x-[3px]'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                      aria-label={`Delete ${item.title}`}
                      title="Remove scenario"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Inline Amount + Interactive Slider */}
                <div className="mt-3 pl-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {item.type === 'debt_payoff' ? 'Extra payment / mo' : 'Impact amount'}
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        item.type === 'debt_payoff'
                          ? 'text-amber-700 dark:text-amber-400'
                          : item.amount >= 0
                            ? 'text-teal-700 dark:text-teal-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {item.type === 'debt_payoff'
                        ? `+${formatCurrency(item.amount, currency, { decimals: 0 })}/mo`
                        : `${formatSignedCurrency(item.amount, currency, { decimals: 0 })}${
                            item.cadence === 'monthly'
                              ? '/mo'
                              : item.cadence
                                ? `/${item.cadence}`
                                : ''
                          }`}
                    </span>
                  </div>

                  <input
                    type="range"
                    min={sliderCfg.min}
                    max={sliderCfg.max}
                    step={sliderCfg.step}
                    value={Math.min(sliderCfg.max, sliderVal)}
                    onChange={(e) => handleSliderChange(Number(e.target.value))}
                    className="tideline-slider mt-1.5 w-full"
                    aria-label={`${item.title} amount slider`}
                  />

                  {/* Live Debt Payoff Savings Readout */}
                  {debtSummary && (
                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-lg border border-teal-200/70 bg-teal-50/70 p-2 text-center dark:border-teal-900/60 dark:bg-teal-950/40">
                      <div>
                        <div className="text-[10px] text-teal-700/80 dark:text-teal-300/75">
                          Interest Saved
                        </div>
                        <div className="font-mono text-xs font-bold tabular-nums text-teal-800 dark:text-teal-300">
                          {formatCurrency(debtSummary.interestSaved, currency, { decimals: 0 })}
                        </div>
                      </div>
                      <div className="border-x border-teal-200/60 dark:border-teal-800/50">
                        <div className="text-[10px] text-teal-700/80 dark:text-teal-300/75">
                          Time Saved
                        </div>
                        <div className="font-mono text-xs font-bold tabular-nums text-teal-800 dark:text-teal-300">
                          {monthsSaved > 0 ? `${monthsSaved} mo` : '0 mo'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-teal-700/80 dark:text-teal-300/75">
                          Debt Free
                        </div>
                        <div className="text-[11px] font-semibold tabular-nums text-teal-900 dark:text-teal-200">
                          {debtSummary.monthsToPayoff > 0
                            ? formatMonthYear(debtSummary.payoffDate)
                            : '—'}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Inline Date Picker Row */}
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                    <label className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                      <Calendar className="h-3 w-3" />
                      <span>{item.type === 'one_time' ? 'Date' : 'Starts'}</span>
                    </label>
                    <input
                      type="date"
                      value={item.startDate}
                      onChange={(e) => {
                        if (e.target.value) {
                          onUpsert({ ...item, startDate: e.target.value });
                        }
                      }}
                      className="rounded-md border border-stone-200/90 bg-stone-50 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-700 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    />
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
