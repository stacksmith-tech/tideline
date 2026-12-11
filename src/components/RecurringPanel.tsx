import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Flame,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  addDaysIso,
  CADENCE_LABELS,
  formatCurrencyExact,
  formatShortDate,
  formatSignedCurrency,
  getCategoryTone,
} from '../state/format';
import type {
  Cadence,
  IsoDate,
  PriceHikeAlert,
  RecurringRule,
} from '../types/domain';

interface RecurringPanelProps {
  rules: readonly RecurringRule[];
  priceHikes: readonly PriceHikeAlert[];
  referenceDate: IsoDate;
  currency: string;
  hasTransactions: boolean;
  onUpsertRule: (rule: RecurringRule) => void;
  onDeleteRule: (id: string) => void;
  onResetRuleShift: (id: string) => void;
  onRerunDetection: () => void;
}

type RuleFilter = 'all' | 'bills' | 'income';

const CADENCES: Cadence[] = [
  'weekly',
  'biweekly',
  'semimonthly',
  'monthly',
  'quarterly',
  'annual',
];

export function RecurringPanel({
  rules,
  priceHikes,
  referenceDate,
  currency,
  hasTransactions,
  onUpsertRule,
  onDeleteRule,
  onResetRuleShift,
  onRerunDetection,
}: RecurringPanelProps) {
  const [filter, setFilter] = useState<RuleFilter>('all');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [highlightedMerchant, setHighlightedMerchant] = useState<string | null>(null);

  // Add form state
  const [newMerchant, setNewMerchant] = useState('');
  const [newCategory, setNewCategory] = useState('Subscriptions');
  const [newIsIncome, setNewIsIncome] = useState(false);
  const [newAmount, setNewAmount] = useState('45');
  const [newCadence, setNewCadence] = useState<Cadence>('monthly');
  const [newNextDate, setNewNextDate] = useState<IsoDate>(() =>
    addDaysIso(referenceDate, 7),
  );

  // Inline edit draft state
  const [editAmount, setEditAmount] = useState('');
  const [editNextDate, setEditNextDate] = useState('');
  const [editCadence, setEditCadence] = useState<Cadence>('monthly');

  const filteredRules = useMemo(() => {
    const list = rules.filter((r) => {
      if (filter === 'bills') return r.amount < 0;
      if (filter === 'income') return r.amount >= 0;
      return true;
    });
    return [...list].sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return Math.abs(b.amount) - Math.abs(a.amount);
    });
  }, [rules, filter]);

  const billsCount = rules.filter((r) => r.amount < 0).length;
  const incomeCount = rules.filter((r) => r.amount >= 0).length;
  const totalAnnualHikeImpact = priceHikes.reduce(
    (sum, h) => sum + h.annualizedImpact,
    0,
  );

  const startEdit = (rule: RecurringRule) => {
    setEditingId(rule.id);
    setEditAmount(String(rule.amount));
    setEditNextDate(rule.nextDate);
    setEditCadence(rule.cadence);
  };

  const commitEdit = (rule: RecurringRule) => {
    const parsed = Number.parseFloat(editAmount);
    if (!Number.isFinite(parsed) || parsed === 0) {
      setEditingId(null);
      return;
    }
    onUpsertRule({
      ...rule,
      amount: Math.round(parsed * 100) / 100,
      nextDate: editNextDate || rule.nextDate,
      cadence: editCadence,
    });
    setEditingId(null);
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = Math.abs(Number.parseFloat(newAmount) || 0);
    if (!newMerchant.trim() || raw <= 0) return;

    const rule: RecurringRule = {
      id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      merchant: newMerchant.trim(),
      category: newCategory.trim() || (newIsIncome ? 'Income' : 'Bills'),
      amount: newIsIncome ? raw : -raw,
      cadence: newCadence,
      nextDate: newNextDate || referenceDate,
      active: true,
      confidence: 1,
      isAutoDetected: false,
      dayShiftOverride: 0,
    };
    onUpsertRule(rule);
    setAdding(false);
    setNewMerchant('');
  };

  return (
    <div className="space-y-4">
      {/* Price-Creep Alert Banner & Cards */}
      {priceHikes.length > 0 && (
        <div className="rounded-xl border border-rose-200/80 bg-rose-50/55 p-4 dark:border-rose-900/60 dark:bg-rose-950/25">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 text-rose-600 dark:bg-rose-900/60 dark:text-rose-300">
                <Flame className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-xs font-semibold text-rose-950 dark:text-rose-100">
                  Subscription Price Creep Spotted ({priceHikes.length})
                </h3>
                <p className="text-[11px] text-rose-800/80 dark:text-rose-300/80">
                  Silent recurring bill increases totaling{' '}
                  <strong className="font-mono font-semibold tabular-nums">
                    +{formatCurrencyExact(totalAnnualHikeImpact, currency)}/yr
                  </strong>
                </p>
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {priceHikes.map((hike) => (
              <button
                key={hike.id}
                type="button"
                onClick={() => {
                  setFilter('bills');
                  setHighlightedMerchant((prev) =>
                    prev === hike.merchant ? null : hike.merchant,
                  );
                }}
                className="flex items-center justify-between gap-3 rounded-xl border border-rose-200/90 bg-white px-3.5 py-2.5 text-left transition hover:border-rose-300 hover:shadow-2xs dark:border-rose-900/70 dark:bg-[#131c2e] dark:hover:border-rose-700"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {hike.merchant}
                    </span>
                    <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                      +{hike.deltaPercent.toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                    <span className="text-slate-400 line-through">
                      {formatCurrencyExact(hike.previousAmount, currency)}
                    </span>
                    <ArrowRight className="h-3 w-3 text-rose-500" />
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {formatCurrencyExact(hike.currentAmount, currency)}
                    </span>
                    <span className="text-[10px] font-sans text-slate-400">
                      · spotted {formatShortDate(hike.detectedDate)}
                    </span>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div className="font-mono text-xs font-bold tabular-nums text-rose-600 dark:text-rose-400">
                    +{formatCurrencyExact(hike.annualizedImpact, currency)}/yr
                  </div>
                  <div className="text-[10px] text-slate-400">
                    +{formatCurrencyExact(hike.deltaAmount, currency)}/cycle
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-lg border border-stone-200/80 bg-stone-100/70 p-0.5 dark:border-slate-800 dark:bg-slate-900/80">
          {(
            [
              { key: 'all', label: `All (${rules.length})` },
              { key: 'bills', label: `Bills & Subs (${billsCount})` },
              { key: 'income', label: `Income (${incomeCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition ${
                filter === tab.key
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {hasTransactions && (
            <button
              type="button"
              onClick={onRerunDetection}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5 text-slate-400" />
              Re-detect
            </button>
          )}
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            {adding ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {adding ? 'Cancel' : 'Add Bill or Income'}
          </button>
        </div>
      </div>

      {/* Inline Add Rule Form */}
      {adding && (
        <form
          onSubmit={handleAddRule}
          className="grid grid-cols-1 gap-2.5 rounded-xl border border-stone-200/90 bg-stone-50/75 p-3.5 sm:grid-cols-6 dark:border-slate-800 dark:bg-slate-900/60"
        >
          <div className="sm:col-span-2">
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Merchant / Label
            </label>
            <input
              type="text"
              required
              placeholder="e.g. City Electric or Paycheck"
              value={newMerchant}
              onChange={(e) => setNewMerchant(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Type & Amount
            </label>
            <div className="mt-1 flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setNewIsIncome((v) => {
                    const next = !v;
                    setNewCategory(next ? 'Income' : 'Subscriptions');
                    return next;
                  });
                }}
                className={`h-[30px] shrink-0 rounded-lg border px-2 text-xs font-bold ${
                  newIsIncome
                    ? 'border-teal-300 bg-teal-50 text-teal-700 dark:border-teal-800 dark:bg-teal-950 dark:text-teal-300'
                    : 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-300'
                }`}
              >
                {newIsIncome ? '+' : '−'}
              </button>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                required
                value={newAmount}
                onChange={(e) => setNewAmount(e.target.value)}
                className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Frequency
            </label>
            <select
              value={newCadence}
              onChange={(e) => setNewCadence(e.target.value as Cadence)}
              className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              {CADENCES.map((c) => (
                <option key={c} value={c}>
                  {CADENCE_LABELS[c]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Next Date
            </label>
            <input
              type="date"
              required
              value={newNextDate}
              onChange={(e) => setNewNextDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              className="w-full rounded-lg bg-teal-600 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Recurring Rules Table */}
      <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-slate-800/90">
        <table className="w-full min-w-[680px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-stone-200/80 bg-stone-50/80 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
              <th className="py-2.5 pl-4 pr-2 w-12">Active</th>
              <th className="py-2.5 px-3">Merchant & Category</th>
              <th className="py-2.5 px-3">Frequency</th>
              <th className="py-2.5 px-3">Confidence</th>
              <th className="py-2.5 px-3">Next Due</th>
              <th className="py-2.5 px-3 text-right">Amount</th>
              <th className="py-2.5 pl-2 pr-4 text-right w-24">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100 bg-white dark:divide-slate-800/80 dark:bg-[#0f1623]">
            {filteredRules.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                >
                  No recurring bills or income in this view. Add one above or paste a bank statement to auto-detect them.
                </td>
              </tr>
            ) : (
              filteredRules.map((rule) => {
                const isEditing = editingId === rule.id;
                const shift = rule.dayShiftOverride ?? 0;
                const isHighlighted =
                  highlightedMerchant &&
                  rule.merchant.toLowerCase() === highlightedMerchant.toLowerCase();

                return (
                  <tr
                    key={rule.id}
                    className={`transition ${
                      !rule.active ? 'opacity-50' : ''
                    } ${
                      isHighlighted
                        ? 'bg-rose-50/60 dark:bg-rose-950/30'
                        : 'hover:bg-stone-50/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 pl-4 pr-2">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.active}
                        aria-label={`Toggle ${rule.merchant}`}
                        onClick={() => onUpsertRule({ ...rule, active: !rule.active })}
                        className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                          rule.active
                            ? 'bg-teal-600 dark:bg-teal-500'
                            : 'bg-stone-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                            rule.active ? 'translate-x-3.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </td>

                    <td className="py-2.5 px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {rule.merchant}
                        </span>
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${getCategoryTone(rule.category)}`}
                        >
                          {rule.category}
                        </span>
                        {shift !== 0 && (
                          <button
                            type="button"
                            onClick={() => onResetRuleShift(rule.id)}
                            className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-sky-700 transition hover:bg-sky-100 dark:bg-sky-950/70 dark:text-sky-300"
                            title="Click to reset drag reschedule shift"
                          >
                            Shifted {shift > 0 ? `+${shift}d` : `${shift}d`}
                            <RotateCcw className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 px-3">
                      {isEditing ? (
                        <select
                          value={editCadence}
                          onChange={(e) => setEditCadence(e.target.value as Cadence)}
                          className="rounded border border-teal-500 bg-white px-1.5 py-0.5 text-xs dark:bg-slate-900"
                        >
                          {CADENCES.map((c) => (
                            <option key={c} value={c}>
                              {CADENCE_LABELS[c]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {CADENCE_LABELS[rule.cadence]}
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 px-3">
                      {rule.isAutoDetected ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              rule.confidence >= 0.85
                                ? 'bg-teal-500'
                                : rule.confidence >= 0.7
                                  ? 'bg-amber-500'
                                  : 'bg-slate-400'
                            }`}
                          />
                          {Math.round(rule.confidence * 100)}%
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          Manual
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 tabular-nums text-slate-600 dark:text-slate-300">
                      {isEditing ? (
                        <input
                          type="date"
                          value={editNextDate}
                          onChange={(e) => setEditNextDate(e.target.value)}
                          className="rounded border border-teal-500 bg-white px-1.5 py-0.5 text-xs dark:bg-slate-900"
                        />
                      ) : (
                        formatShortDate(
                          shift !== 0 ? addDaysIso(rule.nextDate, shift) : rule.nextDate,
                        )
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      {isEditing ? (
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitEdit(rule);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="w-24 rounded border border-teal-500 bg-white px-1.5 py-0.5 text-right font-mono text-xs tabular-nums dark:bg-slate-900"
                        />
                      ) : (
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            rule.amount >= 0
                              ? 'text-teal-700 dark:text-teal-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {formatSignedCurrency(rule.amount, currency, { decimals: 2 })}
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 pl-2 pr-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => commitEdit(rule)}
                              className="rounded p-1 text-teal-600 transition hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950/60"
                              title="Save changes"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded p-1 text-slate-400 transition hover:bg-stone-100 dark:hover:bg-slate-800"
                              title="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => startEdit(rule)}
                              className="rounded p-1 text-slate-400 transition hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                              title="Edit rule"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteRule(rule.id)}
                              className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                              title="Delete rule"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
