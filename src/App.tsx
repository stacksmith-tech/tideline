import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  ClipboardPaste,
  KeyRound,
  Landmark,
  ListOrdered,
  Lock,
  Moon,
  Receipt,
  Redo2,
  RefreshCw,
  Repeat,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Sun,
  Undo2,
  Wand2,
  Waves,
} from 'lucide-react';
import { AccountsModal } from './components/AccountsModal';
import { AffordabilityBar } from './components/AffordabilityBar';
import { BackupModal } from './components/BackupModal';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import { Header } from './components/Header';
import { ImportModal } from './components/ImportModal';
import { KpiStrip } from './components/KpiStrip';
import { LowerWorkspace, type WorkspaceTab } from './components/LowerWorkspace';
import {
  MobileTabBar,
  type MobilePrimaryTab,
} from './components/MobileTabBar';
import { PlanCompareBar } from './components/PlanCompareBar';
import { QuickLogModal, type QuickLogPrefill } from './components/QuickLogModal';
import { QuickSetupModal } from './components/QuickSetupModal';
import { ReconcileModal } from './components/ReconcileModal';
import { ShareCardModal } from './components/ShareCardModal';
import {
  TimelineChart,
  type ForecastViewMode,
} from './components/TimelineChart';
import { ToastContainer } from './components/ToastContainer';
import { WeekAheadCard } from './components/WeekAheadCard';
import { WhatIfPanel } from './components/WhatIfPanel';
import { generateCalendarIcs, summarizeWeekAhead } from './engine';
import { formatCurrency, todayIso } from './state/format';
import { useTideLine } from './state/useTideLine';
import type { IsoDate, SmartNudge } from './types/domain';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export function App() {
  const {
    state,
    simulation,
    savedPlans,
    accounts,
    insights,
    comparedPlanIds,
    comparedPlans,
    variableSpendEstimate,
    isEmptyWorkspace,
    canUndo,
    canRedo,
    isReady,
    backend,
    existingFingerprints,
    toasts,
    addToast,
    dismissToast,
    undo,
    redo,
    updateSettings,
    toggleTheme,
    resetToBlank,
    quickStartWithBalance,
    applyQuickSetup,
    logManualTransaction,
    upsertAccount,
    deleteAccount,
    upsertRule,
    deleteRule,
    shiftRule,
    resetRuleShift,
    upsertWhatIfItem,
    toggleWhatIf,
    deleteWhatIfItem,
    shiftWhatIfDate,
    toggleComparePlan,
    saveCurrentPlan,
    applySavedPlan,
    deleteSavedPlan,
    reconcileBalance,
    rerunDetection,
    importTransactions,
    exportBackup,
    restoreBackup,
  } = useTideLine();

  const [quickSetupOpen, setQuickSetupOpen] = useState(false);
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogPrefill, setQuickLogPrefill] = useState<QuickLogPrefill | null>(
    null,
  );
  const [importOpen, setImportOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [forecastView, setForecastView] = useState<ForecastViewMode>('curve');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('insights');
  const [mobileTab, setMobileTab] = useState<MobilePrimaryTab>('forecast');
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [whatIfComposerSignal, setWhatIfComposerSignal] = useState(0);
  const [planCompareRevealed, setPlanCompareRevealed] = useState(false);
  const [planComposerSignal, setPlanComposerSignal] = useState(0);
  const [pinnedDate, setPinnedDate] = useState<IsoDate | null>(null);
  const [fastBalanceStr, setFastBalanceStr] = useState('');
  const [paletteResetArmed, setPaletteResetArmed] = useState(false);

  const lowerWorkspaceRef = useRef<HTMLDivElement>(null);
  const hasAutoOpenedSetupRef = useRef(false);
  const hasHandledDeepLinkRef = useRef(false);

  // iPhone Apple Pay Shortcut deep-link: ?spend=45&merchant=Trader+Joes&category=Groceries&type=income
  useEffect(() => {
    if (!isReady || hasHandledDeepLinkRef.current) return;
    hasHandledDeepLinkRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const spendRaw = params.get('spend');
    if (spendRaw) {
      const parsed = Number.parseFloat(spendRaw.replace(/[^0-9.]/g, ''));
      if (Number.isFinite(parsed) && parsed > 0) {
        hasAutoOpenedSetupRef.current = true;
        setQuickLogPrefill({
          amount: String(parsed),
          merchant: params.get('merchant') ?? '',
          category: params.get('category') ?? undefined,
          isIncome: params.get('type') === 'income',
        });
        setQuickLogOpen(true);
        const cleanUrl = `${window.location.pathname}${window.location.hash}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    }
  }, [isReady]);

  // Immediately open 60-Second Setup on first load when workspace is empty (once per session)
  useEffect(() => {
    if (isReady && isEmptyWorkspace && !hasAutoOpenedSetupRef.current) {
      hasAutoOpenedSetupRef.current = true;
      setQuickSetupOpen(true);
    }
  }, [isReady, isEmptyWorkspace]);

  // Reset palette confirm arm when closed
  useEffect(() => {
    if (!paletteOpen) {
      setPaletteResetArmed(false);
    }
  }, [paletteOpen]);

  // Global keyboard shortcuts: Cmd/Ctrl+K (Palette), Cmd/Ctrl+Z (Undo), Cmd/Ctrl+Shift+Z / Ctrl+Y (Redo)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }

      if (isEditableElement(e.target)) return;

      if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }

      if (e.key.toLowerCase() === 'y' && e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        redo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo]);

  const weekAhead = useMemo(() => summarizeWeekAhead(simulation), [simulation]);
  const activeDecisionCount = useMemo(
    () => state.whatIfItems.filter((w) => w.enabled).length,
    [state.whatIfItems],
  );

  const expectedBalanceToday = useMemo(() => {
    const today = todayIso();
    const todayPt = simulation.points.find((p) => p.date === today);
    return todayPt ? todayPt.scenarioBalance : state.settings.startingBalance;
  }, [simulation.points, state.settings.startingBalance]);

  const handleJumpToTab = useCallback((tab: WorkspaceTab) => {
    setActiveTab(tab);
    setMobileTab('insights');
    lowerWorkspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const handleExportCalendar = useCallback(() => {
    const appUrl =
      typeof window !== 'undefined' ? window.location.origin : undefined;
    const ics = generateCalendarIcs(simulation, {
      includeBills: true,
      includeCrunchAlerts: true,
      includeWeeklyCheckIn: true,
      appUrl,
      calendarName: 'TideLine Bills & Check-Ins',
    });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tideline-bills-and-alerts.ics';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    addToast(
      'Calendar reminders downloaded',
      'Includes upcoming bill dates, tight-day alerts, and a Sunday 2-min check-in.',
      'success',
    );
  }, [simulation, addToast]);

  const handleResetWorkspace = useCallback(() => {
    setPinnedDate(null);
    setPlanCompareRevealed(false);
    void resetToBlank();
  }, [resetToBlank]);

  const handleExecuteNudge = useCallback(
    (nudge: SmartNudge) => {
      const action = nudge.action;
      if (!action) return;

      if (action.type === 'shift_rule') {
        shiftRule(action.ruleId, action.deltaDays);
        addToast(
          `Applied: ${action.label}`,
          `${nudge.impactLabel} — tap Undo anytime to revert.`,
          'success',
        );
        return;
      }

      if (action.type === 'transfer_savings') {
        upsertWhatIfItem({
          id: `wi-savings-bridge-${Date.now()}`,
          title: 'Transfer from Savings',
          type: 'one_time',
          enabled: true,
          amount: Math.abs(action.amount),
          startDate: action.date,
          color: '#0ea5e9',
        });
        addToast(
          `Added $${action.amount.toLocaleString('en-US')} Savings Transfer`,
          `Scheduled on ${action.date} to cover the dip.`,
          'success',
        );
        return;
      }

      if (action.type === 'open_tab') {
        handleJumpToTab(action.tab);
        return;
      }

      if (action.type === 'toggle_what_if') {
        const target = state.whatIfItems.find((w) => w.id === action.whatIfId);
        if (target && !target.enabled) {
          toggleWhatIf(target.id);
          addToast(`Enabled "${target.title}"`, nudge.impactLabel, 'success');
        }
      }
    },
    [
      shiftRule,
      upsertWhatIfItem,
      handleJumpToTab,
      state.whatIfItems,
      toggleWhatIf,
      addToast,
    ],
  );

  const commands: CommandItem[] = useMemo(
    () => [
      // View
      {
        id: 'view-calendar',
        group: 'View',
        label: 'Switch to Monthly Calendar View',
        subtitle: 'Inspect daily balances & bills on a 7-column calendar',
        keywords: 'calendar month grid schedule',
        icon: <CalendarDays className="h-4 w-4" />,
        onSelect: () => {
          setForecastView('calendar');
          setMobileTab('forecast');
        },
      },
      {
        id: 'view-curve',
        group: 'View',
        label: 'Switch to Balance Curve View',
        subtitle: 'Interactive cash-flow line with bill rescheduling',
        keywords: 'chart curve graph timeline',
        icon: <Activity className="h-4 w-4" />,
        onSelect: () => {
          setForecastView('curve');
          setMobileTab('forecast');
        },
      },
      {
        id: 'tab-insights',
        group: 'View',
        label: 'Jump to Insights & Smart Nudges',
        subtitle: 'Months of backup, category spend, and 1-tap fixes',
        keywords: 'insights runway nudges spending',
        icon: <Sparkles className="h-4 w-4" />,
        onSelect: () => handleJumpToTab('insights'),
      },
      {
        id: 'tab-recurring',
        group: 'View',
        label: 'Jump to Recurring & Price Hikes',
        subtitle: 'Manage bills, paydays, and subscription hikes',
        keywords: 'recurring bills subscriptions hikes',
        icon: <Repeat className="h-4 w-4" />,
        onSelect: () => handleJumpToTab('recurring'),
      },
      {
        id: 'tab-transactions',
        group: 'View',
        label: 'Jump to Transactions',
        subtitle: 'Search logged spends and imported bank activity',
        keywords: 'transactions ledger history search',
        icon: <ListOrdered className="h-4 w-4" />,
        onSelect: () => handleJumpToTab('transactions'),
      },
      // Actions
      {
        id: 'action-log-spend',
        group: 'Actions',
        label: 'Log a Spend or Income (2 seconds)',
        subtitle: 'Quickly log a purchase and update Safe to Spend',
        keywords: 'log spend expense coffee groceries manual',
        icon: <Receipt className="h-4 w-4" />,
        onSelect: () => {
          setQuickLogPrefill(null);
          setQuickLogOpen(true);
        },
      },
      {
        id: 'action-reconcile',
        group: 'Actions',
        label: 'Balance Check-In (5 seconds)',
        subtitle: 'Sync today’s actual checking balance against your plan',
        keywords: 'reconcile checkin sync balance',
        icon: <RefreshCw className="h-4 w-4" />,
        onSelect: () => setReconcileOpen(true),
      },
      {
        id: 'action-accounts',
        group: 'Actions',
        label: 'Manage Accounts (Checking, Savings, Cards)',
        subtitle: 'Edit balances, interest rates, and card limits',
        keywords: 'accounts savings checking credit card debt',
        icon: <Landmark className="h-4 w-4" />,
        onSelect: () => setAccountsOpen(true),
      },
      {
        id: 'action-quick-setup',
        group: 'Actions',
        label: '60-Second Guided Setup',
        subtitle: 'Update your balance, paycheck, and recurring bills',
        keywords: 'setup wizard onboarding quick',
        icon: <Wand2 className="h-4 w-4" />,
        onSelect: () => setQuickSetupOpen(true),
      },
      {
        id: 'action-import',
        group: 'Actions',
        label: 'Paste from Bank / Bank Statement File',
        subtitle: 'Copy-paste from your bank or drop a PDF, CSV, or OFX statement',
        keywords: 'paste import pdf csv ofx bank statement',
        icon: <ClipboardPaste className="h-4 w-4" />,
        onSelect: () => setImportOpen(true),
      },
      {
        id: 'action-share',
        group: 'Actions',
        label: 'Share Privacy-Safe Forecast Card (PNG)',
        subtitle: 'Download a blurred or full forecast snapshot',
        keywords: 'share png image card screenshot privacy',
        icon: <Share2 className="h-4 w-4" />,
        onSelect: () => setShareOpen(true),
      },
      {
        id: 'action-ics',
        group: 'Actions',
        label: 'Add Bills & Weekly Check-In to Calendar',
        subtitle: 'Download reminders for Apple, Google, or Outlook Calendar',
        keywords: 'export ics calendar reminders',
        icon: <CalendarPlus className="h-4 w-4" />,
        onSelect: handleExportCalendar,
      },
      {
        id: 'action-backup',
        group: 'Actions',
        label: 'Encrypted Backup / Restore',
        subtitle: 'Save or restore a passphrase-locked backup file',
        keywords: 'backup restore encrypt export',
        icon: <KeyRound className="h-4 w-4" />,
        onSelect: () => setBackupOpen(true),
      },
      {
        id: 'action-undo',
        group: 'Actions',
        label: 'Undo Last Change',
        shortcut: '⌘Z',
        disabled: !canUndo,
        icon: <Undo2 className="h-4 w-4" />,
        onSelect: undo,
      },
      {
        id: 'action-redo',
        group: 'Actions',
        label: 'Redo Change',
        shortcut: '⇧⌘Z',
        disabled: !canRedo,
        icon: <Redo2 className="h-4 w-4" />,
        onSelect: redo,
      },
      // Theme & Workspace
      {
        id: 'theme-toggle',
        group: 'Theme & Workspace',
        label:
          state.settings.theme === 'dark'
            ? 'Switch to Light Theme'
            : 'Switch to Dark Theme',
        keywords: 'theme dark light appearance mode',
        icon:
          state.settings.theme === 'dark' ? (
            <Sun className="h-4 w-4" />
          ) : (
            <Moon className="h-4 w-4" />
          ),
        onSelect: toggleTheme,
      },
      {
        id: 'workspace-reset',
        group: 'Theme & Workspace',
        label: paletteResetArmed
          ? 'Confirm: Erase Everything & Start Fresh'
          : 'Reset Workspace & Start Fresh',
        subtitle: paletteResetArmed
          ? 'Run again to permanently clear local data on this device'
          : 'Requires a second confirmation so nothing is lost by accident',
        keywords: 'reset clear blank wipe fresh',
        icon: <RotateCcw className="h-4 w-4 text-rose-500" />,
        onSelect: () => {
          if (!paletteResetArmed) {
            setPaletteResetArmed(true);
            addToast(
              'Confirm reset',
              'Open Quick Menu (⌘K) and select Reset again to erase everything.',
              'warning',
            );
            return;
          }
          setPaletteResetArmed(false);
          handleResetWorkspace();
        },
      },
    ],
    [
      canUndo,
      canRedo,
      undo,
      redo,
      state.settings.theme,
      toggleTheme,
      paletteResetArmed,
      handleJumpToTab,
      handleExportCalendar,
      handleResetWorkspace,
      addToast,
    ],
  );

  const handleFastBalanceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseFloat(fastBalanceStr.replace(/[^0-9.-]/g, ''));
    if (!Number.isFinite(parsed) || parsed === 0) return;
    void quickStartWithBalance(parsed);
    setFastBalanceStr('');
  };

  if (!isReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafaf9] text-slate-700 dark:bg-[#090d16] dark:text-slate-300">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 to-sky-600 text-white shadow-sm">
            <Waves className="h-5 w-5 animate-pulse" />
          </div>
          <p className="text-xs font-medium tracking-wide text-slate-500 dark:text-slate-400">
            Loading your money plan…
          </p>
        </div>
      </div>
    );
  }

  const showPlanCompare = savedPlans.length > 0 || planCompareRevealed;

  return (
    <div className="min-h-screen overflow-x-clip bg-[#fafaf9] text-slate-900 transition-colors dark:bg-[#090d16] dark:text-slate-100">
      <Header
        horizonDays={state.settings.horizonDays}
        theme={state.settings.theme}
        backend={backend}
        accountCount={accounts.length}
        runwayMonths={insights.emergencyRunwayMonths}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onOpenAccounts={() => setAccountsOpen(true)}
        onOpenQuickLog={() => {
          setQuickLogPrefill(null);
          setQuickLogOpen(true);
        }}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onResetWorkspace={handleResetWorkspace}
        onChangeHorizon={(horizonDays) => updateSettings({ horizonDays })}
        onToggleTheme={toggleTheme}
        onOpenQuickSetup={() => setQuickSetupOpen(true)}
        onOpenImport={() => setImportOpen(true)}
        onOpenBackup={() => setBackupOpen(true)}
        onOpenShareCard={() => setShareOpen(true)}
        onExportCalendar={handleExportCalendar}
      />

      {isEmptyWorkspace ? (
        /* Calm, Focused Welcome Empty State (with 1-field fast balance start) */
        <main className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-xl flex-col items-center justify-center px-4 py-10 pb-28 md:pb-14">
          <div className="w-full rounded-3xl border border-stone-200/90 bg-white p-6 text-center shadow-sm sm:p-9 dark:border-slate-800 dark:bg-[#0f1623]">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-600 to-sky-600 text-white shadow-sm ring-1 ring-teal-500/20">
              <Waves className="h-7 w-7" strokeWidth={2.2} />
            </div>

            <h1 className="mt-5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl dark:text-slate-50">
              Ready for your 3-month forecast
            </h1>
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-500 sm:text-sm dark:text-slate-400">
              See what&apos;s safe to spend today, spot tight weeks early, and test money
              decisions — privately on this device.
            </p>

            {/* 1-Field Fast Start */}
            <form
              onSubmit={handleFastBalanceSubmit}
              className="mt-6 rounded-2xl border border-stone-200/90 bg-stone-50/75 p-3.5 text-left dark:border-slate-800 dark:bg-slate-900/50"
            >
              <label
                htmlFor="fast-start-balance"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Just enter today&apos;s checking balance
              </label>
              <div className="mt-2 flex items-center gap-2">
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
                    $
                  </span>
                  <input
                    id="fast-start-balance"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    placeholder="2,500"
                    value={fastBalanceStr}
                    onChange={(e) => setFastBalanceStr(e.target.value)}
                    className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-7 pr-3 font-mono text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!fastBalanceStr.trim()}
                  className="inline-flex min-h-[42px] shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-40 dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  Start
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>

            <div className="mt-4 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setQuickSetupOpen(true)}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-700 dark:bg-teal-500 dark:hover:bg-teal-400"
              >
                <Wand2 className="h-4 w-4" />
                Start 60-Second Setup
              </button>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-stone-200/90 bg-stone-50/80 px-4 py-2.5 text-xs font-semibold text-slate-800 transition hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  <ClipboardPaste className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  Paste / Import from Bank
                </button>
                <button
                  type="button"
                  onClick={() => setBackupOpen(true)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-stone-200/90 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-stone-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <KeyRound className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  Restore Encrypted Backup
                </button>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t border-stone-100 pt-4 text-[11px] text-slate-400 dark:border-slate-800 dark:text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                Private on this device
              </span>
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                No bank logins required
              </span>
            </div>
          </div>
        </main>
      ) : (
        <main className="mx-auto max-w-[1440px] space-y-3.5 px-3.5 pt-3.5 pb-24 sm:space-y-4 sm:px-6 sm:pt-5 md:pb-10">
          {/* Forecast Hero Strip: Week Ahead + KPI Strip + Collapsed Affordability Bar */}
          <div
            className={
              mobileTab === 'forecast'
                ? 'space-y-3 sm:space-y-4'
                : 'hidden md:block md:space-y-4'
            }
          >
            <WeekAheadCard
              weekAhead={weekAhead}
              currency={state.settings.currency}
              onSelectDate={(date) => setPinnedDate(date)}
            />

            <KpiStrip
              settings={state.settings}
              simulation={simulation}
              whatIfItems={state.whatIfItems}
              priceHikes={state.priceHikes}
              onUpdateStartingBalance={(startingBalance) =>
                updateSettings({ startingBalance })
              }
              onUpdateSafetyBuffer={(safetyBuffer) => updateSettings({ safetyBuffer })}
              onOpenReconcile={() => setReconcileOpen(true)}
              onJumpToPriceHikes={() => handleJumpToTab('recurring')}
              onSelectDate={(date) => setPinnedDate(date)}
            />

            {/* Single-line "Can I afford $___?" Checker Bar (expands on focus/type) */}
            <AffordabilityBar
              settings={state.settings}
              recurringRules={state.recurringRules}
              whatIfItems={state.whatIfItems}
              onAddWhatIf={(item) => {
                upsertWhatIfItem(item);
                addToast(
                  `Added "${item.title}" to Test a Decision`,
                  `Scheduled for ${item.startDate} — toggle or slide anytime.`,
                  'success',
                );
              }}
            />
          </div>

          {/* Hero Simulation Workspace: Plan Compare (when saved) + Forecast (Curve/Calendar) + Test a Decision */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
            <div
              className={
                mobileTab === 'forecast'
                  ? 'space-y-3.5 lg:col-span-8'
                  : 'hidden md:block md:space-y-3.5 lg:col-span-8'
              }
            >
              {showPlanCompare && (
                <PlanCompareBar
                  savedPlans={savedPlans}
                  comparedPlanIds={comparedPlanIds}
                  comparedPlans={comparedPlans}
                  currentSimulation={simulation}
                  currency={state.settings.currency}
                  openComposerSignal={planComposerSignal}
                  onToggleCompare={toggleComparePlan}
                  onSavePlan={saveCurrentPlan}
                  onApplyPlan={(id) => void applySavedPlan(id)}
                  onDeletePlan={deleteSavedPlan}
                />
              )}

              <TimelineChart
                simulation={simulation}
                recurringRules={state.recurringRules}
                comparedPlans={comparedPlans}
                hasActiveDecisions={activeDecisionCount > 0}
                weeklyVariableSpend={state.settings.weeklyVariableSpend ?? 0}
                variableSpendEstimate={variableSpendEstimate}
                currency={state.settings.currency}
                theme={state.settings.theme}
                viewMode={forecastView}
                onChangeViewMode={setForecastView}
                pinnedDate={pinnedDate}
                onPinDate={setPinnedDate}
                onUpdateSafetyBuffer={(safetyBuffer) =>
                  updateSettings({ safetyBuffer })
                }
                onUpdateWeeklySpend={(weeklyVariableSpend) =>
                  updateSettings({ weeklyVariableSpend })
                }
                onExportCalendar={handleExportCalendar}
                onOpenShareCard={() => setShareOpen(true)}
                onRequestSavePlan={
                  !showPlanCompare
                    ? () => {
                        setPlanCompareRevealed(true);
                        setPlanComposerSignal((n) => n + 1);
                      }
                    : undefined
                }
                onShiftRule={shiftRule}
                onResetRuleShift={resetRuleShift}
                onShiftWhatIf={shiftWhatIfDate}
              />
            </div>

            <div
              className={
                mobileTab === 'whatifs'
                  ? 'space-y-3 lg:col-span-4'
                  : 'hidden md:block lg:col-span-4'
              }
            >
              {/* Mobile-only Sticky Live Impact Mini-Bar while sliding Decisions */}
              <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top)+0.25rem)] z-20 grid grid-cols-3 gap-2 rounded-2xl border border-stone-200/90 bg-white/95 p-2.5 text-center shadow-sm backdrop-blur-md md:hidden dark:border-slate-700/80 dark:bg-[#0f1623]/95">
                <div>
                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    Safe Today
                  </div>
                  <div className="font-mono text-sm font-bold tabular-nums text-teal-700 dark:text-teal-300">
                    {formatCurrency(
                      simulation.summary.safeToSpendToday,
                      state.settings.currency,
                      { decimals: 0 },
                    )}
                  </div>
                </div>
                <div className="border-x border-stone-200/80 dark:border-slate-800">
                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    Lowest
                  </div>
                  <div
                    className={`font-mono text-sm font-bold tabular-nums ${
                      simulation.summary.scenarioMinBalance < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : simulation.summary.scenarioMinBalance <
                            state.settings.safetyBuffer
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {formatCurrency(
                      simulation.summary.scenarioMinBalance,
                      state.settings.currency,
                      { decimals: 0 },
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    Tight Days
                  </div>
                  <div
                    className={`font-mono text-sm font-bold tabular-nums ${
                      simulation.summary.crunchDayCount === 0
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {simulation.summary.crunchDayCount === 0
                      ? 'All Good'
                      : `${simulation.summary.crunchDayCount}d`}
                  </div>
                </div>
              </div>

              <WhatIfPanel
                items={state.whatIfItems}
                referenceDate={state.settings.balanceAsOfDate}
                currency={state.settings.currency}
                openComposerSignal={whatIfComposerSignal}
                onToggle={toggleWhatIf}
                onUpsert={upsertWhatIfItem}
                onDelete={deleteWhatIfItem}
              />
            </div>
          </div>

          {/* Lower Tabbed Workspace: Insights + Recurring & Hikes + Transactions */}
          <div
            ref={lowerWorkspaceRef}
            className={mobileTab === 'insights' ? 'block' : 'hidden md:block'}
          >
            <LowerWorkspace
              activeTab={activeTab}
              onChangeTab={setActiveTab}
              insights={insights}
              rules={state.recurringRules}
              priceHikes={state.priceHikes}
              transactions={state.transactions}
              referenceDate={state.settings.balanceAsOfDate}
              currency={state.settings.currency}
              onExecuteNudge={handleExecuteNudge}
              onOpenAccounts={() => setAccountsOpen(true)}
              onUpsertRule={upsertRule}
              onDeleteRule={deleteRule}
              onResetRuleShift={resetRuleShift}
              onRerunDetection={() => void rerunDetection()}
              onOpenImport={() => setImportOpen(true)}
            />
          </div>

          {/* Subtle Privacy Footer */}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200/70 pt-4 pb-4 text-[11px] text-slate-400 dark:border-slate-800/70 dark:text-slate-500">
            <span>TideLine — Private personal cash-flow planner on your device.</span>
            <span className="tabular-nums">
              No cloud accounts · Works offline · Encrypted local backups
            </span>
          </footer>
        </main>
      )}

      {/* 2-Second Quick Log Spend Modal (also triggered by ?spend= Apple Pay Shortcut) */}
      <QuickLogModal
        open={quickLogOpen}
        onClose={() => {
          setQuickLogOpen(false);
          setQuickLogPrefill(null);
        }}
        prefill={quickLogPrefill}
        onLog={logManualTransaction}
      />

      {/* Multi-Account Checking / Savings / Credit Modal */}
      <AccountsModal
        open={accountsOpen}
        onClose={() => setAccountsOpen(false)}
        accounts={accounts}
        insights={insights}
        currency={state.settings.currency}
        onUpsertAccount={upsertAccount}
        onDeleteAccount={deleteAccount}
      />

      {/* 60-Second Guided Quick Setup Wizard (preserves data when re-opened!) */}
      <QuickSetupModal
        open={quickSetupOpen}
        isFirstRun={isEmptyWorkspace}
        existingState={
          isEmptyWorkspace
            ? null
            : {
                settings: state.settings,
                recurringRules: state.recurringRules,
              }
        }
        onClose={() => setQuickSetupOpen(false)}
        onSwitchToImport={() => setImportOpen(true)}
        currency={state.settings.currency}
        theme={state.settings.theme}
        onComplete={async (payload) => {
          setPinnedDate(null);
          await applyQuickSetup(payload);
        }}
      />

      {/* 5-Second Balance Check-In Modal (with self-calibrating weekly spend option) */}
      <ReconcileModal
        open={reconcileOpen}
        onClose={() => setReconcileOpen(false)}
        expectedBalance={expectedBalanceToday}
        currency={state.settings.currency}
        lastReconciledAt={state.settings.lastReconciledAt}
        onReconcile={reconcileBalance}
      />

      {/* Smart Paste / Bank Statement File Import Modal */}
      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        existingFingerprints={existingFingerprints}
        referenceDate={state.settings.balanceAsOfDate}
        currentBalance={state.settings.startingBalance}
        currency={state.settings.currency}
        onCommitImport={importTransactions}
      />

      {/* Privacy-Safe Shareable Forecast PNG Modal */}
      <ShareCardModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        simulation={simulation}
        insights={insights}
        comparedPlans={comparedPlans}
        currency={state.settings.currency}
        theme={state.settings.theme}
        onDownloaded={() =>
          addToast(
            'Forecast card PNG downloaded',
            'Saved as tideline-forecast-card.png.',
            'success',
          )
        }
      />

      {/* Encrypted Backup / Restore Modal */}
      <BackupModal
        open={backupOpen}
        onClose={() => setBackupOpen(false)}
        onExportBackup={exportBackup}
        onRestoreBackup={restoreBackup}
      />

      {/* Global Command Palette (⌘K / Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
      />

      {/* Native iOS Fixed Bottom Tab Bar + Quick Actions Sheet (Mobile Only) */}
      <MobileTabBar
        activeTab={mobileTab}
        activeWhatIfCount={activeDecisionCount}
        nudgeCount={insights.smartNudges.length}
        quickAddOpen={quickAddOpen}
        onSelectTab={(tab) => {
          setMobileTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onToggleQuickAdd={setQuickAddOpen}
        onQuickLogSpend={() => {
          setQuickLogPrefill(null);
          setQuickLogOpen(true);
        }}
        onQuickReconcile={() => setReconcileOpen(true)}
        onQuickImport={() => setImportOpen(true)}
        onQuickAddWhatIf={() => {
          setMobileTab('whatifs');
          setWhatIfComposerSignal((n) => n + 1);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenAccounts={() => setAccountsOpen(true)}
      />

      {/* Floating Toasts */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
