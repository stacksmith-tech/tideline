import {
  Activity,
  ClipboardPaste,
  KeyRound,
  Landmark,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';

export type MobilePrimaryTab = 'forecast' | 'whatifs' | 'insights';

interface MobileTabBarProps {
  activeTab: MobilePrimaryTab;
  activeWhatIfCount: number;
  nudgeCount: number;
  quickAddOpen: boolean;
  onSelectTab: (tab: MobilePrimaryTab) => void;
  onToggleQuickAdd: (open: boolean) => void;
  onQuickReconcile: () => void;
  onQuickImport: () => void;
  onQuickSetup: () => void;
  onQuickAddWhatIf: () => void;
  onOpenAccounts: () => void;
  onOpenBackup: () => void;
}

export function MobileTabBar({
  activeTab,
  activeWhatIfCount,
  nudgeCount,
  quickAddOpen,
  onSelectTab,
  onToggleQuickAdd,
  onQuickReconcile,
  onQuickImport,
  onQuickSetup,
  onQuickAddWhatIf,
  onOpenAccounts,
  onOpenBackup,
}: MobileTabBarProps) {
  return (
    <>
      {/* Native iOS Quick Actions Bottom Sheet */}
      {quickAddOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-slate-950/55 backdrop-blur-xs md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Quick actions"
          onClick={(e) => {
            if (e.target === e.currentTarget) onToggleQuickAdd(false);
          }}
        >
          <div className="w-full rounded-t-3xl border-t border-stone-200/90 bg-white px-4 pt-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-700/80 dark:bg-[#0f1623]">
            {/* iOS Grabber */}
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-stone-300 dark:bg-slate-700" />

            <div className="flex items-center justify-between px-1 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  Quick Actions
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  100% local · Instant updates
                </p>
              </div>
              <button
                type="button"
                onClick={() => onToggleQuickAdd(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-stone-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300"
                aria-label="Close quick actions"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 4 Big Thumb-Friendly Action Tiles */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onToggleQuickAdd(false);
                  onQuickReconcile();
                }}
                className="flex flex-col items-start gap-2 rounded-2xl border border-stone-200/90 bg-stone-50/80 p-3.5 text-left active:scale-[0.98] dark:border-slate-800 dark:bg-[#131c2e]"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-100/90 text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                  <RefreshCw className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Check-In Balance
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    5-second sync
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleQuickAdd(false);
                  onQuickImport();
                }}
                className="flex flex-col items-start gap-2 rounded-2xl border border-stone-200/90 bg-stone-50/80 p-3.5 text-left active:scale-[0.98] dark:border-slate-800 dark:bg-[#131c2e]"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-100/90 text-sky-700 dark:bg-sky-950 dark:text-sky-300">
                  <ClipboardPaste className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Paste / Import
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Bank page or CSV
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleQuickAdd(false);
                  onQuickSetup();
                }}
                className="flex flex-col items-start gap-2 rounded-2xl border border-stone-200/90 bg-stone-50/80 p-3.5 text-left active:scale-[0.98] dark:border-slate-800 dark:bg-[#131c2e]"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100/90 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                  <Wand2 className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    60s Quick Setup
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Guided wizard
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleQuickAdd(false);
                  onQuickAddWhatIf();
                }}
                className="flex flex-col items-start gap-2 rounded-2xl border border-stone-200/90 bg-stone-50/80 p-3.5 text-left active:scale-[0.98] dark:border-slate-800 dark:bg-[#131c2e]"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-100/90 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                  <SlidersHorizontal className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Add What-If
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Test a scenario
                  </div>
                </div>
              </button>
            </div>

            {/* Secondary Quick Links: Accounts & Backup */}
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-stone-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  onToggleQuickAdd(false);
                  onOpenAccounts();
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-stone-200/90 bg-white text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              >
                <Landmark className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                Accounts
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleQuickAdd(false);
                  onOpenBackup();
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-stone-200/90 bg-white text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              >
                <KeyRound className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                Encrypted Backup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fixed Frosted-Glass iOS Bottom Tab Bar (Mobile Only) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200/85 bg-white/90 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden dark:border-slate-800/90 dark:bg-[#0f1623]/92"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
          <button
            type="button"
            onClick={() => {
              onToggleQuickAdd(false);
              onSelectTab('forecast');
            }}
            aria-current={activeTab === 'forecast' && !quickAddOpen ? 'page' : undefined}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl transition ${
              activeTab === 'forecast' && !quickAddOpen
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Activity className="h-5 w-5" strokeWidth={activeTab === 'forecast' ? 2.4 : 2} />
            <span className="text-[10px] font-semibold">Forecast</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleQuickAdd(false);
              onSelectTab('whatifs');
            }}
            aria-current={activeTab === 'whatifs' && !quickAddOpen ? 'page' : undefined}
            className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl transition ${
              activeTab === 'whatifs' && !quickAddOpen
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <div className="relative">
              <SlidersHorizontal
                className="h-5 w-5"
                strokeWidth={activeTab === 'whatifs' ? 2.4 : 2}
              />
              {activeWhatIfCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-teal-600 px-1 text-[9px] font-bold tabular-nums text-white dark:bg-teal-500">
                  {activeWhatIfCount}
                </span>
              )}
            </div>
            <span className="text-[10px] font-semibold">What-Ifs</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleQuickAdd(false);
              onSelectTab('insights');
            }}
            aria-current={activeTab === 'insights' && !quickAddOpen ? 'page' : undefined}
            className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl transition ${
              activeTab === 'insights' && !quickAddOpen
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <div className="relative">
              <Sparkles
                className="h-5 w-5"
                strokeWidth={activeTab === 'insights' ? 2.4 : 2}
              />
              {nudgeCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold tabular-nums text-white">
                  {nudgeCount}
                </span>
              )}
            </div>
            <span className="text-[10px] font-semibold">Insights</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleQuickAdd(!quickAddOpen)}
            aria-expanded={quickAddOpen}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl transition ${
              quickAddOpen
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-white shadow-xs dark:bg-teal-500 dark:text-slate-950">
              <Plus className={`h-4 w-4 transition-transform ${quickAddOpen ? 'rotate-45' : ''}`} />
            </span>
            <span className="text-[10px] font-semibold">Quick Add</span>
          </button>
        </div>
      </nav>
    </>
  );
}
