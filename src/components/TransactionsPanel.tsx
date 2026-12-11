import { useMemo, useState } from 'react';
import { Search, Upload, X } from 'lucide-react';
import {
  formatCurrencyExact,
  formatShortDate,
  formatSignedCurrency,
  getCategoryTone,
} from '../state/format';
import type { Transaction } from '../types/domain';

interface TransactionsPanelProps {
  transactions: readonly Transaction[];
  currency: string;
  onOpenImport: () => void;
}

type FlowFilter = 'all' | 'inflows' | 'outflows';

const PAGE_SIZE = 40;

export function TransactionsPanel({
  transactions,
  currency,
  onOpenImport,
}: TransactionsPanelProps) {
  const [search, setSearch] = useState('');
  const [flow, setFlow] = useState<FlowFilter>('all');
  const [category, setCategory] = useState<string>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const tx of transactions) {
      if (tx.category) set.add(tx.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [transactions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions
      .filter((tx) => {
        if (flow === 'inflows' && tx.amount < 0) return false;
        if (flow === 'outflows' && tx.amount >= 0) return false;
        if (category !== 'all' && tx.category !== category) return false;
        if (q) {
          return (
            tx.merchant.toLowerCase().includes(q) ||
            tx.rawDescription.toLowerCase().includes(q) ||
            tx.category.toLowerCase().includes(q) ||
            tx.date.includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, search, flow, category]);

  const totals = useMemo(() => {
    let inflows = 0;
    let outflows = 0;
    for (const tx of filtered) {
      if (tx.amount >= 0) inflows += tx.amount;
      else outflows += Math.abs(tx.amount);
    }
    return { inflows, outflows, net: inflows - outflows };
  }, [filtered]);

  const visibleRows = filtered.slice(0, visibleCount);

  return (
    <div className="space-y-3.5">
      {/* Search & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search merchant or raw bank description…"
              className="w-64 rounded-lg border border-stone-200/90 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-900 outline-none transition focus:border-teal-500 sm:w-72 dark:border-slate-700/80 dark:bg-slate-900 dark:text-white"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex items-center rounded-lg border border-stone-200/80 bg-stone-100/70 p-0.5 dark:border-slate-800 dark:bg-slate-900/80">
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'inflows', label: 'Inflows' },
                { key: 'outflows', label: 'Outflows' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setFlow(opt.key);
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  flow === opt.key
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="rounded-lg border border-stone-200/90 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-teal-500 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200"
            aria-label="Filter by category"
          >
            <option value="all">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {/* Filtered Totals Strip */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
          <span>
            <strong className="font-semibold text-slate-800 dark:text-slate-200">
              {filtered.length}
            </strong>{' '}
            {filtered.length === 1 ? 'item' : 'items'}
          </span>
          <span className="text-teal-700 dark:text-teal-400">
            +{formatCurrencyExact(totals.inflows, currency)}
          </span>
          <span className="text-slate-700 dark:text-slate-300">
            −{formatCurrencyExact(totals.outflows, currency)}
          </span>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="overflow-x-auto rounded-xl border border-stone-200/80 dark:border-slate-800/90">
        <table className="w-full min-w-[640px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-stone-200/80 bg-stone-50/80 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
              <th className="py-2.5 pl-4 pr-3 w-28">Date</th>
              <th className="py-2.5 px-3">Merchant & Bank Memo</th>
              <th className="py-2.5 px-3 w-36">Category</th>
              <th className="py-2.5 px-3 w-24">Source</th>
              <th className="py-2.5 pl-3 pr-4 text-right w-32">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100 bg-white dark:divide-slate-800/80 dark:bg-[#0f1623]">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-12 text-center">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {transactions.length === 0
                      ? 'No logged spending or imported activity yet.'
                      : 'No items match your current filters.'}
                  </p>
                  {transactions.length === 0 && (
                    <button
                      type="button"
                      onClick={onOpenImport}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import CSV / OFX Statement
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              visibleRows.map((tx) => (
                <tr
                  key={tx.id}
                  className="transition hover:bg-stone-50/70 dark:hover:bg-slate-800/40"
                >
                  <td className="py-2.5 pl-4 pr-3 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {formatShortDate(tx.date)}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {tx.merchant}
                    </div>
                    {tx.rawDescription && tx.rawDescription !== tx.merchant && (
                      <div
                        className="mt-0.5 max-w-md truncate font-mono text-[10px] text-slate-400 dark:text-slate-500"
                        title={tx.rawDescription}
                      >
                        {tx.rawDescription}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium ${getCategoryTone(tx.category)}`}
                    >
                      {tx.category}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-medium capitalize text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      {tx.source}
                    </span>
                  </td>
                  <td className="py-2.5 pl-3 pr-4 text-right">
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        tx.amount >= 0
                          ? 'text-teal-700 dark:text-teal-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {formatSignedCurrency(tx.amount, currency, { decimals: 2 })}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > visibleCount && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="rounded-lg border border-stone-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Show more ({filtered.length - visibleCount} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
