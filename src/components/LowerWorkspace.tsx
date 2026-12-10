import { Flame, ListOrdered, Repeat, Sparkles } from 'lucide-react';
import { InsightsPanel } from './InsightsPanel';
import { RecurringPanel } from './RecurringPanel';
import { TransactionsPanel } from './TransactionsPanel';
import type {
  FinancialInsights,
  IsoDate,
  PriceHikeAlert,
  RecurringRule,
  SmartNudge,
  Transaction,
} from '../types/domain';

export type WorkspaceTab = 'insights' | 'recurring' | 'transactions';

interface LowerWorkspaceProps {
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  insights: FinancialInsights;
  rules: readonly RecurringRule[];
  priceHikes: readonly PriceHikeAlert[];
  transactions: readonly Transaction[];
  referenceDate: IsoDate;
  currency: string;
  onExecuteNudge: (nudge: SmartNudge) => void;
  onOpenAccounts: () => void;
  onUpsertRule: (rule: RecurringRule) => void;
  onDeleteRule: (id: string) => void;
  onResetRuleShift: (id: string) => void;
  onRerunDetection: () => void;
  onOpenImport: () => void;
}

export function LowerWorkspace({
  activeTab,
  onChangeTab,
  insights,
  rules,
  priceHikes,
  transactions,
  referenceDate,
  currency,
  onExecuteNudge,
  onOpenAccounts,
  onUpsertRule,
  onDeleteRule,
  onResetRuleShift,
  onRerunDetection,
  onOpenImport,
}: LowerWorkspaceProps) {
  const nudgeCount = insights.smartNudges.length;

  return (
    <section className="rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800/90 dark:bg-[#0f1623]">
      {/* Tab Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 overflow-x-auto border-b border-stone-100 px-4 pt-3 sm:px-5 dark:border-slate-800/80">
        <div className="flex items-center gap-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'insights'}
            onClick={() => onChangeTab('insights')}
            className={`relative inline-flex shrink-0 items-center gap-1.5 px-3 pb-3 pt-1 text-xs font-semibold transition ${
              activeTab === 'insights'
                ? 'text-slate-900 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Insights</span>
            {nudgeCount > 0 && (
              <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-teal-800 dark:bg-teal-950/80 dark:text-teal-300">
                {nudgeCount}
              </span>
            )}
            {activeTab === 'insights' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-teal-600 dark:bg-teal-400" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'recurring'}
            onClick={() => onChangeTab('recurring')}
            className={`relative inline-flex shrink-0 items-center gap-1.5 px-3 pb-3 pt-1 text-xs font-semibold transition ${
              activeTab === 'recurring'
                ? 'text-slate-900 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
            <span>Recurring &amp; Hikes</span>
            <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {rules.length}
            </span>
            {priceHikes.length > 0 && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-rose-700 dark:bg-rose-950/80 dark:text-rose-300">
                <Flame className="h-2.5 w-2.5" />
                {priceHikes.length}
              </span>
            )}
            {activeTab === 'recurring' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-teal-600 dark:bg-teal-400" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'transactions'}
            onClick={() => onChangeTab('transactions')}
            className={`relative inline-flex shrink-0 items-center gap-1.5 px-3 pb-3 pt-1 text-xs font-semibold transition ${
              activeTab === 'transactions'
                ? 'text-slate-900 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <ListOrdered className="h-3.5 w-3.5" />
            <span>Transactions</span>
            <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {transactions.length}
            </span>
            {activeTab === 'transactions' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-teal-600 dark:bg-teal-400" />
            )}
          </button>
        </div>
      </div>

      {/* Active Panel */}
      <div className="p-4 sm:p-5">
        {activeTab === 'insights' ? (
          <InsightsPanel
            insights={insights}
            currency={currency}
            onExecuteNudge={onExecuteNudge}
            onOpenAccounts={onOpenAccounts}
          />
        ) : activeTab === 'recurring' ? (
          <RecurringPanel
            rules={rules}
            priceHikes={priceHikes}
            referenceDate={referenceDate}
            currency={currency}
            hasTransactions={transactions.length > 0}
            onUpsertRule={onUpsertRule}
            onDeleteRule={onDeleteRule}
            onResetRuleShift={onResetRuleShift}
            onRerunDetection={onRerunDetection}
          />
        ) : (
          <TransactionsPanel
            transactions={transactions}
            currency={currency}
            onOpenImport={onOpenImport}
          />
        )}
      </div>
    </section>
  );
}
