import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Receipt,
  Smartphone,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { ManualTransactionInput } from '../state/useTideLine';

export interface QuickLogPrefill {
  amount: string;
  merchant?: string;
  category?: string;
  isIncome?: boolean;
}

interface QuickLogModalProps {
  open: boolean;
  onClose: () => void;
  prefill?: QuickLogPrefill | null;
  onLog: (input: ManualTransactionInput) => Promise<void> | void;
}

const EXPENSE_CATEGORIES = [
  'Groceries',
  'Dining',
  'Gas',
  'Shopping',
  'Bills',
  'Other',
];

const INCOME_CATEGORIES = ['Paycheck', 'Freelance', 'Refund', 'Gift', 'Other'];

export function QuickLogModal({
  open,
  onClose,
  prefill,
  onLog,
}: QuickLogModalProps) {
  const [amountStr, setAmountStr] = useState('');
  const [isIncome, setIsIncome] = useState(false);
  const [merchant, setMerchant] = useState('');
  const [category, setCategory] = useState('Groceries');
  const [shortcutOpen, setShortcutOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (prefill) {
      setAmountStr(prefill.amount);
      setIsIncome(Boolean(prefill.isIncome));
      setMerchant(prefill.merchant ?? '');
      const validCats = prefill.isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
      setCategory(
        prefill.category && validCats.includes(prefill.category)
          ? prefill.category
          : validCats[0],
      );
    } else {
      setAmountStr('');
      setIsIncome(false);
      setMerchant('');
      setCategory('Groceries');
    }
    setCopiedUrl(false);
    setSaving(false);
  }, [open, prefill]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const parsedAmount = Number.parseFloat(amountStr.replace(/[^0-9.]/g, ''));
  const valid = Number.isFinite(parsedAmount) && parsedAmount > 0;
  const categories = isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://tideline-pi.vercel.app';
  const shortcutTemplateUrl = `${origin}/?spend=[Amount]&merchant=[Merchant]`;

  const handleToggleType = (nextIncome: boolean) => {
    setIsIncome(nextIncome);
    const list = nextIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    if (!list.includes(category)) {
      setCategory(list[0]);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(shortcutTemplateUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSaving(true);
    try {
      await onLog({
        amount: parsedAmount,
        isIncome,
        merchant: merchant.trim(),
        category,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-log-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-stone-200/90 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-700/80 dark:bg-[#0f1623]">
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-stone-300 sm:hidden dark:bg-slate-700" />

        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                isIncome
                  ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400'
                  : 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
              }`}
            >
              <Receipt className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="quick-log-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-50"
              >
                {prefill ? 'Confirm Apple Pay Spend' : 'Log a Spend'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Updates your checking balance &amp; Safe to Spend right away
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close quick log"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5"
        >
          {/* Expense / Income Toggle */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => handleToggleType(false)}
              className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                !isIncome
                  ? 'bg-white text-rose-700 shadow-xs dark:bg-slate-800 dark:text-rose-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <TrendingDown className="h-3.5 w-3.5" />
              Spend
            </button>
            <button
              type="button"
              onClick={() => handleToggleType(true)}
              className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                isIncome
                  ? 'bg-white text-teal-700 shadow-xs dark:bg-slate-800 dark:text-teal-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              Income
            </button>
          </div>

          {/* Prominent Amount Input with iOS Decimal Keypad */}
          <div>
            <label
              htmlFor="quick-log-amount"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              How much?
            </label>
            <div className="relative mt-1.5">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-semibold text-slate-400">
                {isIncome ? '+$' : '$'}
              </span>
              <input
                id="quick-log-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                autoFocus
                required
                placeholder="45.00"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="w-full rounded-xl border border-stone-200/90 bg-stone-50/70 py-3 pl-12 pr-4 font-mono text-2xl font-bold tabular-nums text-slate-900 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
          </div>

          {/* 1-Tap Category Chips */}
          <div>
            <div className="mb-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              Category
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => {
                const selected = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition ${
                      selected
                        ? 'border-teal-500 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/70 dark:text-teal-200'
                        : 'border-stone-200 bg-white text-slate-600 hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Note / Place */}
          <div>
            <label
              htmlFor="quick-log-note"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Where / Note <span className="text-slate-400">(optional)</span>
            </label>
            <input
              id="quick-log-note"
              type="text"
              placeholder={
                isIncome ? 'e.g. Side gig, Venmo split…' : 'e.g. Coffee, Trader Joe’s…'
              }
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200/90 bg-stone-50/70 px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <button
            type="submit"
            disabled={!valid || saving}
            className={`min-h-[46px] w-full rounded-xl text-sm font-semibold text-white shadow-xs transition disabled:cursor-not-allowed disabled:opacity-45 ${
              isIncome
                ? 'bg-teal-600 hover:bg-teal-700 dark:bg-teal-500 dark:hover:bg-teal-400'
                : 'bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500'
            }`}
          >
            {saving
              ? 'Saving…'
              : valid
                ? isIncome
                  ? `Log +$${parsedAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
                  : `Log $${parsedAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} Spend`
                : 'Enter an amount'}
          </button>

          {/* Collapsible iPhone Apple Pay Shortcut Automation Guide */}
          <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 dark:border-slate-800 dark:bg-slate-900/40">
            <button
              type="button"
              onClick={() => setShortcutOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              <span className="inline-flex items-center gap-2">
                <Smartphone className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                Automate with iPhone Apple Pay Shortcut
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                  shortcutOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {shortcutOpen && (
              <div className="space-y-2 border-t border-stone-200/70 px-3.5 py-3 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
                <p>
                  In the iPhone <strong>Shortcuts</strong> app → <strong>Automation</strong> →{' '}
                  <strong>Transaction</strong> (Apple Pay), add <strong>Open URLs</strong> with:
                </p>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-[10px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                  <span className="truncate">{shortcutTemplateUrl}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex shrink-0 items-center gap-1 rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-stone-200 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="h-3 w-3 text-teal-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <p className="text-[10px] text-slate-400">
                  Replace <code className="font-mono">[Amount]</code> &amp;{' '}
                  <code className="font-mono">[Merchant]</code> with the Shortcut Transaction
                  variables for 1-tap logging right after tapping Apple Pay.
                </p>
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
