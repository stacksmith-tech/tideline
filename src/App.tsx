import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CalendarDays,
  CalendarPlus,
  ClipboardPaste,
  KeyRound,
  Landmark,
  ListOrdered,
  Moon,
  Redo2,
  RefreshCw,
  Repeat,
  Share2,
  Sparkles,
  Sun,
  Undo2,
  UserCheck,
  Wand2,
  Waves,
  X,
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
import { QuickSetupModal } from './components/QuickSetupModal';
import { ReconcileModal } from './components/ReconcileModal';
import { ShareCardModal } from './components/ShareCardModal';
import {
  TimelineChart,
  type ForecastViewMode,
} from './components/TimelineChart';
import { ToastContainer } from './components/ToastContainer';
import { WhatIfPanel } from './components/WhatIfPanel';
import { SAMPLE_PERSONAS, todayIso } from './data/samples';
import { generateCalendarIcs } from './engine';
import { formatCurrency } from './state/format';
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
    loadPersona,
    startBlank,
    applyQuickSetup,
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
  const [pinnedDate, setPinnedDate] = useState<IsoDate | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const lowerWorkspaceRef = useRef<HTMLDivElement>(null);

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
    const ics = generateCalendarIcs(simulation, {
      includeBills: true,
      includeCrunchAlerts: true,
      calendarName: 'TideLine Bills & Alerts',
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
      'Calendar (.ics) downloaded',
      'Open tideline-bills-and-alerts.ics to add bill due dates & crunch alerts to Apple, Google, or Outlook Calendar.',
      'success',
    );
  }, [simulation, addToast]);

  const handleExecuteNudge = useCallback(
    (nudge: SmartNudge) => {
      const action = nudge.action;
      if (!action) return;

      if (action.type === 'shift_rule') {
        shiftRule(action.ruleId, action.deltaDays);
        addToast(
          `Applied: ${action.label}`,
          `${nudge.impactLabel} — press Ctrl+Z anytime to undo.`,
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
          `Scheduled on ${action.date} to bridge the cash dip.`,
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
          addToast(
            `Enabled "${target.title}"`,
            nudge.impactLabel,
            'success',
          );
        }
      }
    },
    [shiftRule, upsertWhatIfItem, handleJumpToTab, state.whatIfItems, toggleWhatIf, addToast],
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
        label: 'Switch to Cash-Flow Curve View',
        subtitle: 'Interactive 60fps balance line with drag-reschedule',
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
        subtitle: 'Emergency runway, category spend, and 1-click fixes',
        keywords: 'insights runway nudges spending',
        icon: <Sparkles className="h-4 w-4" />,
        onSelect: () => handleJumpToTab('insights'),
      },
      {
        id: 'tab-recurring',
        group: 'View',
        label: 'Jump to Recurring & Price Hikes',
        subtitle: 'Manage bills, income cadence, and subscription creep',
        keywords: 'recurring bills subscriptions hikes',
        icon: <Repeat className="h-4 w-4" />,
        onSelect: () => handleJumpToTab('recurring'),
      },
      {
        id: 'tab-transactions',
        group: 'View',
        label: 'Jump to Transactions Ledger',
        subtitle: 'Search all local SQLite bank transactions',
        keywords: 'transactions ledger history search',
        icon: <ListOrdered className="h-4 w-4" />,
        onSelect: () => handleJumpToTab('transactions'),
      },
      // Actions
      {
        id: 'action-reconcile',
        group: 'Actions',
        label: 'Check-In Balance (5-Second Reconcile)',
        subtitle: 'Sync today’s actual checking balance against forecast',
        keywords: 'reconcile checkin sync balance',
        icon: <RefreshCw className="h-4 w-4" />,
        onSelect: () => setReconcileOpen(true),
      },
      {
        id: 'action-accounts',
        group: 'Actions',
        label: 'Manage Accounts (Checking, Savings, Credit)',
        subtitle: 'Edit balances, APY, APR, and credit utilization',
        keywords: 'accounts savings checking credit card debt',
        icon: <Landmark className="h-4 w-4" />,
        onSelect: () => setAccountsOpen(true),
      },
      {
        id: 'action-quick-setup',
        group: 'Actions',
        label: '60-Second Guided Quick Setup',
        subtitle: 'Build a personal forecast with zero uploads',
        keywords: 'setup wizard onboarding quick',
        icon: <Wand2 className="h-4 w-4" />,
        onSelect: () => setQuickSetupOpen(true),
      },
      {
        id: 'action-import',
        group: 'Actions',
        label: 'Paste from Bank / Import CSV or OFX',
        subtitle: 'Copy-paste straight off any bank page or drop a file',
        keywords: 'paste import csv ofx bank statement',
        icon: <ClipboardPaste className="h-4 w-4" />,
        onSelect: () => setImportOpen(true),
      },
      {
        id: 'action-share',
        group: 'Actions',
        label: 'Share Privacy-Safe Forecast Card (PNG)',
        subtitle: 'Download a blurred or full 1200×675 forecast snapshot',
        keywords: 'share png image card screenshot privacy',
        icon: <Share2 className="h-4 w-4" />,
        onSelect: () => setShareOpen(true),
      },
      {
        id: 'action-ics',
        group: 'Actions',
        label: 'Export Calendar Reminders (.ics)',
        subtitle: 'Download upcoming bills & crunch alerts for Apple/Google Cal',
        keywords: 'export ics calendar reminders',
        icon: <CalendarPlus className="h-4 w-4" />,
        onSelect: handleExportCalendar,
      },
      {
        id: 'action-backup',
        group: 'Actions',
        label: 'Encrypted Local Backup / Restore',
        subtitle: 'AES-256-GCM passphrase-protected .tideline.enc vault',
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
      // Theme & Personas
      {
        id: 'theme-toggle',
        group: 'Theme & Personas',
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
        id: 'persona-alex',
        group: 'Theme & Personas',
        label: 'Load Sample Persona: Alex — City Renter',
        subtitle: 'Biweekly salary, rent crunch, 2 price hikes, 3 accounts',
        keywords: 'alex sample persona renter',
        icon: <UserCheck className="h-4 w-4" />,
        onSelect: () => {
          setPinnedDate(null);
          setBannerDismissed(false);
          void loadPersona('alex');
        },
      },
      {
        id: 'persona-sam',
        group: 'Theme & Personas',
        label: 'Load Sample Persona: Sam — Freelancer Buffer',
        subtitle: 'Irregular invoices, quarterly IRS tax, studio rent',
        keywords: 'sam sample persona freelancer',
        icon: <UserCheck className="h-4 w-4" />,
        onSelect: () => {
          setPinnedDate(null);
          setBannerDismissed(false);
          void loadPersona('sam');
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
      loadPersona,
      handleJumpToTab,
      handleExportCalendar,
    ],
  );

  const activePersonaMeta = SAMPLE_PERSONAS.find(
    (p) => p.id === state.settings.activePersona,
  );

  if (!isReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafaf9] text-slate-700 dark:bg-[#090d16] dark:text-slate-300">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 to-sky-600 text-white shadow-sm">
            <Waves className="h-5 w-5 animate-pulse" />
          </div>
          <p className="text-xs font-medium tracking-wide text-slate-500 dark:text-slate-400">
            Opening local SQLite vault…
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen overflow-x-clip bg-[#fafaf9] text-slate-900 transition-colors dark:bg-[#090d16] dark:text-slate-100">
      <Header
        activePersona={state.settings.activePersona}
        horizonDays={state.settings.horizonDays}
        theme={state.settings.theme}
        backend={backend}
        transactionCount={state.transactions.length}
        accountCount={accounts.length}
        runwayMonths={insights.emergencyRunwayMonths}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={undo}
        onRedo={redo}
        onOpenAccounts={() => setAccountsOpen(true)}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onSelectPersona={(id) => {
          setPinnedDate(null);
          setBannerDismissed(false);
          void loadPersona(id);
        }}
        onStartBlank={() => {
          setPinnedDate(null);
          void startBlank();
        }}
        onChangeHorizon={(horizonDays) => updateSettings({ horizonDays })}
        onToggleTheme={toggleTheme}
        onOpenQuickSetup={() => setQuickSetupOpen(true)}
        onOpenImport={() => setImportOpen(true)}
        onOpenBackup={() => setBackupOpen(true)}
        onOpenShareCard={() => setShareOpen(true)}
        onExportCalendar={handleExportCalendar}
      />

      <main className="mx-auto max-w-[1440px] space-y-4 px-3.5 pt-3.5 pb-24 sm:space-y-5 sm:px-6 sm:pt-5 md:pb-10">
        {/* Subtle Sample Persona Switcher Strip (ultra-compact single row on mobile) */}
        {activePersonaMeta && !bannerDismissed && (
          <>
            {/* Mobile compact single-row sandbox pill */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-stone-200/80 bg-white/95 px-3 py-2 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.02)] md:hidden dark:border-slate-800/80 dark:bg-[#0f1623]/95">
              <div className="flex min-w-0 items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                  Sample: <strong className="font-semibold text-slate-900 dark:text-white">{state.settings.activePersona === 'sam' ? 'Sam' : 'Alex'}</strong>
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setQuickSetupOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-teal-500"
                >
                  <Wand2 className="h-3 w-3" />
                  60s Setup
                </button>
                <button
                  type="button"
                  onClick={() => setBannerDismissed(true)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800"
                  aria-label="Dismiss sandbox banner"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Desktop full sandbox switcher bar */}
            <div className="hidden flex-wrap items-center justify-between gap-2.5 rounded-xl border border-stone-200/80 bg-white/90 px-4 py-2.5 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.02)] md:flex dark:border-slate-800/80 dark:bg-[#0f1623]/90">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                  <Sparkles className="h-3 w-3" />
                  Sample Sandbox
                </span>
                <span className="text-slate-600 dark:text-slate-300">
                  Exploring{' '}
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {activePersonaMeta.name}
                  </strong>{' '}
                  — {activePersonaMeta.subtitle}.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {SAMPLE_PERSONAS.map((persona) => {
                  const isCurrent = persona.id === state.settings.activePersona;
                  return (
                    <button
                      key={persona.id}
                      type="button"
                      onClick={() => {
                        setPinnedDate(null);
                        void loadPersona(persona.id);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                        isCurrent
                          ? 'bg-slate-900 text-white dark:bg-slate-700'
                          : 'border border-stone-200 bg-stone-50 text-slate-600 hover:bg-stone-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {persona.id === 'alex' ? 'Alex (Renter)' : 'Sam (Freelancer)'}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setQuickSetupOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-2xs transition hover:bg-teal-700 dark:bg-teal-500 dark:hover:bg-teal-400"
                >
                  <Wand2 className="h-3 w-3" />
                  Set Up Mine (60s)
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-[11px] font-semibold text-teal-700 transition hover:bg-teal-100 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-300"
                >
                  <ClipboardPaste className="h-3 w-3" />
                  Paste / Import
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinnedDate(null);
                    void startBlank();
                  }}
                  className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-stone-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  Start Blank
                </button>
                <button
                  type="button"
                  onClick={() => setBannerDismissed(true)}
                  className="ml-0.5 rounded p-1 text-slate-400 transition hover:bg-stone-100 hover:text-slate-600 dark:hover:bg-slate-800"
                  aria-label="Dismiss sandbox banner"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}

        {/* Executive KPI Ribbon + Affordability Bar (Forecast tab on mobile; always visible on md+) */}
        <div
          className={
            mobileTab === 'forecast'
              ? 'space-y-3.5 sm:space-y-5'
              : 'hidden md:block md:space-y-5'
          }
        >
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

          {/* "Can I Afford This?" Instant Checker Bar */}
          <AffordabilityBar
            settings={state.settings}
            recurringRules={state.recurringRules}
            whatIfItems={state.whatIfItems}
            onAddWhatIf={(item) => {
              upsertWhatIfItem(item);
              addToast(
                `Added "${item.title}" to What-If Studio`,
                `Scheduled for ${item.startDate} — toggle or slide amount anytime.`,
                'success',
              );
            }}
          />
        </div>

        {/* Hero Simulation Workspace: Plan Compare + Forecast (Curve/Calendar) + What-If Studio */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          <div
            className={
              mobileTab === 'forecast'
                ? 'space-y-3.5 lg:col-span-8'
                : 'hidden md:block md:space-y-3.5 lg:col-span-8'
            }
          >
            <PlanCompareBar
              savedPlans={savedPlans}
              comparedPlanIds={comparedPlanIds}
              comparedPlans={comparedPlans}
              currentSimulation={simulation}
              currency={state.settings.currency}
              onToggleCompare={toggleComparePlan}
              onSavePlan={saveCurrentPlan}
              onApplyPlan={(id) => void applySavedPlan(id)}
              onDeletePlan={deleteSavedPlan}
            />

            <TimelineChart
              simulation={simulation}
              recurringRules={state.recurringRules}
              comparedPlans={comparedPlans}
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
            {/* Mobile-only Sticky Live Impact Mini-Bar while sliding What-Ifs */}
            <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top)+0.25rem)] z-20 grid grid-cols-3 gap-2 rounded-2xl border border-stone-200/90 bg-white/95 p-2.5 text-center shadow-sm backdrop-blur-md md:hidden dark:border-slate-700/80 dark:bg-[#0f1623]/95">
              <div>
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Safe Today
                </div>
                <div className="font-mono text-sm font-bold tabular-nums text-teal-700 dark:text-teal-300">
                  {formatCurrency(simulation.summary.safeToSpendToday, state.settings.currency, {
                    decimals: 0,
                  })}
                </div>
              </div>
              <div className="border-x border-stone-200/80 dark:border-slate-800">
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  {state.settings.horizonDays}d Low
                </div>
                <div
                  className={`font-mono text-sm font-bold tabular-nums ${
                    simulation.summary.scenarioMinBalance < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : simulation.summary.scenarioMinBalance < state.settings.safetyBuffer
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatCurrency(simulation.summary.scenarioMinBalance, state.settings.currency, {
                    decimals: 0,
                  })}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Crunch
                </div>
                <div
                  className={`font-mono text-sm font-bold tabular-nums ${
                    simulation.summary.crunchDayCount === 0
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {simulation.summary.crunchDayCount === 0
                    ? 'All Clear'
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
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200/70 pt-4 pb-8 text-[11px] text-slate-400 dark:border-slate-800/70 dark:text-slate-500">
          <span>
            TideLine — Local-first cash-flow &amp; What-If simulator. Everything runs inside your browser.
          </span>
          <span className="tabular-nums">
            Zero cloud accounts · Offline PWA · Encrypted AES-256-GCM backups · ⌘K Palette
          </span>
        </footer>
      </main>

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

      {/* 60-Second Guided Quick Setup Wizard */}
      <QuickSetupModal
        open={quickSetupOpen}
        onClose={() => setQuickSetupOpen(false)}
        currency={state.settings.currency}
        theme={state.settings.theme}
        onComplete={async (payload) => {
          setPinnedDate(null);
          await applyQuickSetup(payload);
        }}
      />

      {/* 5-Second Reconcile Balance Check-In Modal */}
      <ReconcileModal
        open={reconcileOpen}
        onClose={() => setReconcileOpen(false)}
        expectedBalance={expectedBalanceToday}
        currency={state.settings.currency}
        lastReconciledAt={state.settings.lastReconciledAt}
        onReconcile={reconcileBalance}
      />

      {/* Smart Paste / CSV / OFX Import Modal */}
      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        existingFingerprints={existingFingerprints}
        activePersona={state.settings.activePersona}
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
        activeWhatIfCount={state.whatIfItems.filter((w) => w.enabled).length}
        nudgeCount={insights.smartNudges.length}
        quickAddOpen={quickAddOpen}
        onSelectTab={(tab) => {
          setMobileTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onToggleQuickAdd={setQuickAddOpen}
        onQuickReconcile={() => setReconcileOpen(true)}
        onQuickImport={() => setImportOpen(true)}
        onQuickSetup={() => setQuickSetupOpen(true)}
        onQuickAddWhatIf={() => {
          setMobileTab('whatifs');
          setWhatIfComposerSignal((n) => n + 1);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenAccounts={() => setAccountsOpen(true)}
        onOpenBackup={() => setBackupOpen(true)}
      />

      {/* Floating Toasts */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
