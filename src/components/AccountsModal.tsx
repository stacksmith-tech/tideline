import { useEffect, useState } from 'react';
import {
  Check,
  CreditCard,
  Landmark,
  Pencil,
  PiggyBank,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { formatCurrency, formatCurrencyExact } from '../state/format';
import type {
  Account,
  AccountType,
  FinancialInsights,
} from '../types/domain';

interface AccountsModalProps {
  open: boolean;
  onClose: () => void;
  accounts: readonly Account[];
  insights: FinancialInsights;
  currency: string;
  onUpsertAccount: (account: Account) => void;
  onDeleteAccount: (id: string) => void;
}

const ACCOUNT_TYPE_META: Record<
  AccountType,
  { label: string; icon: typeof Landmark; pillTone: string }
> = {
  checking: {
    label: 'Checking',
    icon: Landmark,
    pillTone:
      'bg-teal-50 text-teal-700 border-teal-200/80 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/70',
  },
  savings: {
    label: 'Savings',
    icon: PiggyBank,
    pillTone:
      'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/70',
  },
  credit: {
    label: 'Credit Card',
    icon: CreditCard,
    pillTone:
      'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70',
  },
};

export function AccountsModal({
  open,
  onClose,
  accounts,
  insights,
  currency,
  onUpsertAccount,
  onDeleteAccount,
}: AccountsModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [balanceDraft, setBalanceDraft] = useState('');

  const [adding, setAdding] = useState(false);
  const [newType, setNewType] = useState<AccountType>('savings');
  const [newName, setNewName] = useState('');
  const [newBalance, setNewBalance] = useState('');
  const [newRate, setNewRate] = useState('4.25');
  const [newLimit, setNewLimit] = useState('5000');
  const [newDueDay, setNewDueDay] = useState('15');

  useEffect(() => {
    if (!open) return;
    setEditingId(null);
    setAdding(false);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const startEdit = (acct: Account) => {
    setEditingId(acct.id);
    setBalanceDraft(String(acct.balance));
  };

  const commitEdit = (acct: Account) => {
    const parsed = Number.parseFloat(balanceDraft);
    if (Number.isFinite(parsed)) {
      const normalized =
        acct.type === 'credit' ? Math.max(0, parsed) : parsed;
      onUpsertAccount({
        ...acct,
        balance: Math.round(normalized * 100) / 100,
      });
    }
    setEditingId(null);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const bal = Number.parseFloat(newBalance) || 0;
    if (!newName.trim()) return;

    const rate = Number.parseFloat(newRate);
    const limit = Number.parseFloat(newLimit);
    const due = Math.max(1, Math.min(28, Number.parseInt(newDueDay, 10) || 15));

    const created: Account = {
      id: `acct-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: newName.trim(),
      type: newType,
      balance: newType === 'credit' ? Math.max(0, bal) : bal,
      apy: newType === 'savings' && Number.isFinite(rate) && rate >= 0 ? rate : undefined,
      apr: newType === 'credit' && Number.isFinite(rate) && rate >= 0 ? rate : undefined,
      creditLimit:
        newType === 'credit' && Number.isFinite(limit) && limit > 0 ? limit : undefined,
      dueDay: newType === 'credit' ? due : undefined,
      isPrimary: false,
    };

    onUpsertAccount(created);
    setAdding(false);
    setNewName('');
    setNewBalance('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="accounts-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-stone-200/90 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-700/80 dark:bg-[#0f1623]">
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-stone-300 sm:hidden dark:bg-slate-700" />
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4 sm:px-6 dark:border-slate-800">
          <div>
            <h2
              id="accounts-modal-title"
              className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50"
            >
              Accounts &amp; Liquidity
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Primary checking stays synced with your forecast starting balance.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-stone-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close accounts modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 gap-2.5 border-b border-stone-100 bg-stone-50/75 px-5 py-3.5 sm:grid-cols-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900/50">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Cash Minus Cards
            </div>
            <div
              className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                insights.netLiquidCash >= 0
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCurrency(insights.netLiquidCash, currency, { decimals: 0 })}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Months of Backup
            </div>
            <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
              {insights.emergencyRunwayMonths !== null
                ? `${insights.emergencyRunwayMonths.toFixed(1)} mo`
                : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Total Savings
            </div>
            <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-sky-700 dark:text-sky-400">
              {formatCurrency(insights.totalSavings, currency, { decimals: 0 })}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Credit Card Debt
            </div>
            <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-rose-600 dark:text-rose-400">
              {formatCurrency(insights.totalCreditDebt, currency, { decimals: 0 })}
            </div>
          </div>
        </div>

        {/* Accounts List + Add Account Form */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 sm:px-6">
          {accounts.map((acct) => {
            const meta = ACCOUNT_TYPE_META[acct.type];
            const Icon = meta.icon;
            const isEditing = editingId === acct.id;
            const annualInterest =
              acct.type === 'savings' && acct.apy && acct.balance > 0
                ? (acct.balance * acct.apy) / 100
                : null;
            const utilization =
              acct.type === 'credit' && acct.creditLimit && acct.creditLimit > 0
                ? Math.min(100, (acct.balance / acct.creditLimit) * 100)
                : null;

            return (
              <div
                key={acct.id}
                className="rounded-xl border border-stone-200/90 bg-white p-3.5 transition hover:border-stone-300 dark:border-slate-800 dark:bg-[#131c2e] dark:hover:border-slate-700"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {acct.name}
                        </span>
                        <span
                          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${meta.pillTone}`}
                        >
                          {meta.label}
                        </span>
                        {acct.isPrimary && (
                          <span className="rounded-full bg-teal-600/10 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-400/15 dark:text-teal-300">
                            Primary · Synced
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        {acct.type === 'savings' && acct.apy !== undefined && (
                          <span className="tabular-nums">
                            {acct.apy.toFixed(2)}% APY
                            {annualInterest !== null && (
                              <strong className="ml-1 font-mono text-teal-700 dark:text-teal-400">
                                (+{formatCurrency(annualInterest, currency, { decimals: 0 })}/yr)
                              </strong>
                            )}
                          </span>
                        )}
                        {acct.type === 'credit' && (
                          <>
                            {acct.apr !== undefined && (
                              <span className="tabular-nums">{acct.apr.toFixed(1)}% APR</span>
                            )}
                            {acct.dueDay !== undefined && (
                              <span className="tabular-nums">· Due day {acct.dueDay}</span>
                            )}
                          </>
                        )}
                        {acct.type === 'checking' && (
                          <span>Used for daily cash-flow projection</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Balance + Inline Edit / Delete */}
                  <div className="flex items-center gap-2">
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          commitEdit(acct);
                        }}
                        className="flex items-center gap-1"
                      >
                        <span className="text-xs text-slate-400">$</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          autoFocus
                          value={balanceDraft}
                          onChange={(e) => setBalanceDraft(e.target.value)}
                          onBlur={() => commitEdit(acct)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="w-28 rounded-lg border border-teal-500 bg-stone-50 px-2 py-1 text-right font-mono text-xs font-semibold tabular-nums text-slate-900 outline-none dark:bg-slate-900 dark:text-white"
                        />
                        <button
                          type="submit"
                          className="rounded p-1 text-teal-600 hover:bg-teal-50 dark:text-teal-400"
                          aria-label="Save balance"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startEdit(acct)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-sm font-semibold tabular-nums transition hover:bg-stone-100 dark:hover:bg-slate-800"
                        title="Click to edit balance"
                      >
                        <span
                          className={
                            acct.type === 'credit'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-900 dark:text-white'
                          }
                        >
                          {acct.type === 'credit' && acct.balance > 0 ? '−' : ''}
                          {formatCurrencyExact(acct.balance, currency)}
                        </span>
                        <Pencil className="h-3 w-3 text-slate-400" />
                      </button>
                    )}

                    {!acct.isPrimary && (
                      <button
                        type="button"
                        onClick={() => onDeleteAccount(acct.id)}
                        className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        aria-label={`Delete ${acct.name}`}
                        title="Remove account"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Credit Utilization Bar */}
                {utilization !== null && acct.creditLimit && (
                  <div className="mt-3 border-t border-stone-100 pt-2.5 dark:border-slate-800">
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="text-slate-500 dark:text-slate-400">
                        Credit Utilization
                      </span>
                      <span
                        className={`font-semibold ${
                          utilization >= 50
                            ? 'text-rose-600 dark:text-rose-400'
                            : utilization >= 30
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-teal-700 dark:text-teal-400'
                        }`}
                      >
                        {utilization.toFixed(0)}% of{' '}
                        {formatCurrency(acct.creditLimit, currency, { decimals: 0 })}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          utilization >= 50
                            ? 'bg-rose-500'
                            : utilization >= 30
                              ? 'bg-amber-500'
                              : 'bg-teal-500'
                        }`}
                        style={{ width: `${utilization}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Inline Add Account Composer */}
          {adding ? (
            <form
              onSubmit={handleAdd}
              className="space-y-3 rounded-xl border border-teal-200/80 bg-teal-50/45 p-4 dark:border-teal-900/60 dark:bg-teal-950/25"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Add Local Account
                </span>
                <button
                  type="button"
                  onClick={() => setAdding(false)}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(['checking', 'savings', 'credit'] as AccountType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setNewType(t);
                      setNewRate(t === 'savings' ? '4.25' : t === 'credit' ? '22.9' : '');
                    }}
                    className={`rounded-lg border py-1.5 text-xs font-medium transition ${
                      newType === t
                        ? 'border-teal-500 bg-white text-teal-800 shadow-2xs dark:bg-slate-800 dark:text-teal-300'
                        : 'border-stone-200 bg-stone-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {ACCOUNT_TYPE_META[t].label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Account Name
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={
                      newType === 'savings'
                        ? 'e.g. Ally High-Yield Savings'
                        : newType === 'credit'
                          ? 'e.g. Chase Freedom Unlimited'
                          : 'e.g. Joint Checking'
                    }
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {newType === 'credit' ? 'Current Balance Owed ($)' : 'Balance ($)'}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    required
                    placeholder="2500"
                    value={newBalance}
                    onChange={(e) => setNewBalance(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {newType === 'savings' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Annual Percentage Yield (APY %)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.05"
                    min="0"
                    max="20"
                    value={newRate}
                    onChange={(e) => setNewRate(e.target.value)}
                    className="mt-1 w-32 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              )}

              {newType === 'credit' && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-medium text-slate-500">
                      APR (%)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      min="0"
                      max="45"
                      value={newRate}
                      onChange={(e) => setNewRate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-slate-500">
                      Credit Limit ($)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="100"
                      min="100"
                      value={newLimit}
                      onChange={(e) => setNewLimit(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-slate-500">
                      Due Day (1–28)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max="28"
                      value={newDueDay}
                      onChange={(e) => setNewDueDay(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                Save Account
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-stone-300 py-2.5 text-xs font-semibold text-slate-600 transition hover:border-teal-400 hover:bg-teal-50/40 hover:text-teal-800 dark:border-slate-700 dark:text-slate-300 dark:hover:border-teal-700 dark:hover:bg-teal-950/30 dark:hover:text-teal-300"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Checking, Savings, or Credit Card
            </button>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-stone-100 bg-stone-50/70 px-5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-3 dark:border-slate-800 dark:bg-slate-900/60">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
