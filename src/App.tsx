import { useMemo, useRef, useState } from 'react';
import { ClipboardPaste, Sparkles, Wand2, Waves, X } from 'lucide-react';
import { AffordabilityBar } from './components/AffordabilityBar';
import { BackupModal } from './components/BackupModal';
import { Header } from './components/Header';
import { ImportModal } from './components/ImportModal';
import { KpiStrip } from './components/KpiStrip';
import { LowerWorkspace, type WorkspaceTab } from './components/LowerWorkspace';
import { PlanCompareBar } from './components/PlanCompareBar';
import { QuickSetupModal } from './components/QuickSetupModal';
import { ReconcileModal } from './components/ReconcileModal';
import { TimelineChart } from './components/TimelineChart';
import { ToastContainer } from './components/ToastContainer';
import { WhatIfPanel } from './components/WhatIfPanel';
import { SAMPLE_PERSONAS, todayIso } from './data/samples';
import { generateCalendarIcs } from './engine';
import { useTideLine } from './state/useTideLine';
import type { IsoDate } from './types/domain';

export function App() {
  const {
    state,
    simulation,
    savedPlans,
    comparedPlanIds,
    comparedPlans,
    variableSpendEstimate,
    isReady,
    backend,
    existingFingerprints,
    toasts,
    addToast,
    dismissToast,
    updateSettings,
    toggleTheme,
    loadPersona,
    startBlank,
    applyQuickSetup,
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
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('recurring');
  const [pinnedDate, setPinnedDate] = useState<IsoDate | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const lowerWorkspaceRef = useRef<HTMLDivElement>(null);

  const expectedBalanceToday = useMemo(() => {
    const today = todayIso();
    const todayPt = simulation.points.find((p) => p.date === today);
    return todayPt ? todayPt.scenarioBalance : state.settings.startingBalance;
  }, [simulation.points, state.settings.startingBalance]);

  const handleJumpToPriceHikes = () => {
    setActiveTab('recurring');
    lowerWorkspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleExportCalendar = () => {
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
  };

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
      />

      <main className="mx-auto max-w-[1440px] space-y-4 px-3.5 py-4 sm:space-y-5 sm:px-6 sm:py-5">
        {/* Subtle Sample Persona Switcher Strip */}
        {activePersonaMeta && !bannerDismissed && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-stone-200/80 bg-white/90 px-4 py-2.5 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.02)] dark:border-slate-800/80 dark:bg-[#0f1623]/90">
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
        )}

        {/* Executive KPI Ribbon (Safe to Spend Today, Starting Balance + Check-In, Crunch, Net Impact) */}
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
          onJumpToPriceHikes={handleJumpToPriceHikes}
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

        {/* Hero Simulation Workspace: Plan Compare + Timeline Chart (8 cols) + What-If Studio (4 cols) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          <div className="space-y-3.5 lg:col-span-8">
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
              pinnedDate={pinnedDate}
              onPinDate={setPinnedDate}
              onUpdateSafetyBuffer={(safetyBuffer) =>
                updateSettings({ safetyBuffer })
              }
              onUpdateWeeklySpend={(weeklyVariableSpend) =>
                updateSettings({ weeklyVariableSpend })
              }
              onExportCalendar={handleExportCalendar}
              onShiftRule={shiftRule}
              onResetRuleShift={resetRuleShift}
              onShiftWhatIf={shiftWhatIfDate}
            />
          </div>

          <div className="lg:col-span-4">
            <WhatIfPanel
              items={state.whatIfItems}
              referenceDate={state.settings.balanceAsOfDate}
              currency={state.settings.currency}
              onToggle={toggleWhatIf}
              onUpsert={upsertWhatIfItem}
              onDelete={deleteWhatIfItem}
            />
          </div>
        </div>

        {/* Lower Tabbed Workspace: Recurring & Price Hikes + Transactions Ledger */}
        <div ref={lowerWorkspaceRef}>
          <LowerWorkspace
            activeTab={activeTab}
            onChangeTab={setActiveTab}
            rules={state.recurringRules}
            priceHikes={state.priceHikes}
            transactions={state.transactions}
            referenceDate={state.settings.balanceAsOfDate}
            currency={state.settings.currency}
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
            Zero cloud accounts · Offline PWA · Encrypted AES-256-GCM backups
          </span>
        </footer>
      </main>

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

      {/* Encrypted Backup / Restore Modal */}
      <BackupModal
        open={backupOpen}
        onClose={() => setBackupOpen(false)}
        onExportBackup={exportBackup}
        onRestoreBackup={restoreBackup}
      />

      {/* Floating Toasts */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
