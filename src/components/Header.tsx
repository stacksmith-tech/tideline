import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ClipboardPaste,
  Command,
  Database,
  Download,
  FilePlus2,
  KeyRound,
  Landmark,
  Lock,
  Moon,
  Redo2,
  ShieldCheck,
  Sparkles,
  Sun,
  Undo2,
  Wand2,
  Waves,
  WifiOff,
} from 'lucide-react';
import { SAMPLE_PERSONAS, type SamplePersonaId } from '../data/samples';
import { usePwaStatus } from '../pwa/registerSw';
import type { PersistenceBackend } from '../types/contracts';
import type { HorizonDays, ThemeMode } from '../types/domain';

interface HeaderProps {
  activePersona: string | null;
  horizonDays: HorizonDays;
  theme: ThemeMode;
  backend: PersistenceBackend;
  transactionCount: number;
  accountCount: number;
  runwayMonths: number | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenAccounts: () => void;
  onOpenCommandPalette: () => void;
  onSelectPersona: (id: SamplePersonaId) => void;
  onStartBlank: () => void;
  onChangeHorizon: (days: HorizonDays) => void;
  onToggleTheme: () => void;
  onOpenQuickSetup: () => void;
  onOpenImport: () => void;
  onOpenBackup: () => void;
}

const HORIZONS: Array<{ value: HorizonDays; label: string }> = [
  { value: 90, label: '90d' },
  { value: 180, label: '180d' },
  { value: 365, label: '12m' },
];

const BACKEND_LABEL: Record<PersistenceBackend, string> = {
  opfs: 'SQLite (OPFS)',
  indexeddb: 'SQLite (IndexedDB)',
  memory: 'SQLite (Memory)',
};

export function Header({
  activePersona,
  horizonDays,
  theme,
  backend,
  transactionCount,
  accountCount,
  runwayMonths,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenAccounts,
  onOpenCommandPalette,
  onSelectPersona,
  onStartBlank,
  onChangeHorizon,
  onToggleTheme,
  onOpenQuickSetup,
  onOpenImport,
  onOpenBackup,
}: HeaderProps) {
  const [personaOpen, setPersonaOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const personaRef = useRef<HTMLDivElement>(null);
  const privacyRef = useRef<HTMLDivElement>(null);
  const pwa = usePwaStatus();

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (personaRef.current && !personaRef.current.contains(e.target as Node)) {
        setPersonaOpen(false);
      }
      if (privacyRef.current && !privacyRef.current.contains(e.target as Node)) {
        setPrivacyOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const currentPersonaMeta = SAMPLE_PERSONAS.find((p) => p.id === activePersona);
  const personaButtonLabel = currentPersonaMeta
    ? currentPersonaMeta.name
    : transactionCount > 0
      ? 'My Local Ledger'
      : 'My Forecast';

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0f1623]/85">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 sm:px-5 xl:flex-nowrap xl:gap-2">
        {/* Brand + Privacy / Offline Badge + Persona Switcher */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2 xl:flex-nowrap">
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-600 to-sky-600 text-white shadow-xs ring-1 ring-teal-500/20">
              <Waves className="h-4 w-4" strokeWidth={2.4} />
            </div>
            <span className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              TideLine
            </span>
          </div>

          {/* Live Privacy / Offline Storage Badge */}
          <div className="relative shrink-0" ref={privacyRef}>
            <button
              type="button"
              onClick={() => setPrivacyOpen((o) => !o)}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium whitespace-nowrap transition ${
                !pwa.isOnline
                  ? 'border-amber-300/90 bg-amber-50/90 text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'border-teal-200/80 bg-teal-50/80 text-teal-800 hover:bg-teal-100/80 dark:border-teal-800/60 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-900/50'
              }`}
              title="Local-first storage, offline PWA & zero-server privacy details"
            >
              {!pwa.isOnline ? (
                <>
                  <WifiOff className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>Offline Mode</span>
                </>
              ) : (
                <>
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" />
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                  <span className="hidden 2xl:inline">100% Local ·</span>
                  <span>{BACKEND_LABEL[backend]}</span>
                  {pwa.swReady && (
                    <span className="hidden rounded bg-teal-100/90 px-1 py-0.2 text-[9px] font-semibold text-teal-800 xl:inline dark:bg-teal-900/70 dark:text-teal-200">
                      Offline Ready
                    </span>
                  )}
                </>
              )}
            </button>

            {privacyOpen && (
              <div className="absolute left-0 z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-stone-200 bg-white p-4 shadow-xl ring-1 ring-slate-900/5 dark:border-slate-700/80 dark:bg-[#131c2e] dark:ring-white/5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Lock className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  Zero-Cloud Local-First Architecture
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Your balances, bank imports, and What-If scenarios never leave this browser.
                  No accounts, no Plaid credentials, and zero analytics servers.
                </p>
                <div className="mt-3 space-y-2 border-t border-stone-100 pt-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-300">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                      <Database className="h-3.5 w-3.5" /> Storage Engine
                    </span>
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                      {BACKEND_LABEL[backend]}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                      <ShieldCheck className="h-3.5 w-3.5" /> Offline PWA
                    </span>
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                      {!pwa.isOnline
                        ? 'Running Offline'
                        : pwa.swReady
                          ? 'Offline Ready'
                          : 'Local Browser'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                      <KeyRound className="h-3.5 w-3.5" /> Portable Backup
                    </span>
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                      AES-256-GCM
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <span className="hidden h-4 w-px bg-stone-200 dark:bg-slate-800 md:inline-block" />

          {/* Persona / Workspace Switcher */}
          <div className="relative min-w-0" ref={personaRef}>
            <button
              type="button"
              onClick={() => setPersonaOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200/90 bg-stone-50/80 px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-stone-100 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
              <span className="max-w-[118px] truncate sm:max-w-[130px] 2xl:max-w-[165px]">
                {personaButtonLabel}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            </button>

            {personaOpen && (
              <div className="absolute left-0 z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl ring-1 ring-slate-900/5 dark:border-slate-700/80 dark:bg-[#131c2e]">
                <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Interactive Sample Personas
                </div>
                {SAMPLE_PERSONAS.map((persona) => {
                  const isActive = activePersona === persona.id;
                  return (
                    <button
                      key={persona.id}
                      type="button"
                      onClick={() => {
                        onSelectPersona(persona.id);
                        setPersonaOpen(false);
                      }}
                      className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                        isActive
                          ? 'bg-teal-50/90 dark:bg-teal-950/50'
                          : 'hover:bg-stone-50 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                        {isActive && (
                          <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {persona.name}
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                          {persona.subtitle}
                        </div>
                      </div>
                    </button>
                  );
                })}

                <div className="my-1.5 border-t border-stone-100 dark:border-slate-800" />

                <button
                  type="button"
                  onClick={() => {
                    setPersonaOpen(false);
                    onOpenQuickSetup();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-teal-700 transition hover:bg-teal-50/80 dark:text-teal-300 dark:hover:bg-teal-950/50"
                >
                  <Wand2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  Set Up Mine (60s Guided Setup)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPersonaOpen(false);
                    onOpenImport();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:text-slate-200 dark:hover:bg-slate-800/70"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  Paste from Bank / Upload CSV…
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onStartBlank();
                    setPersonaOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-stone-50 dark:text-slate-200 dark:hover:bg-slate-800/70"
                >
                  <FilePlus2 className="h-3.5 w-3.5 text-slate-400" />
                  Start Blank Workspace
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Controls: Horizon, Undo/Redo, ⌘K, Accounts, Theme, Install (PWA), Backup, 60s Setup, Paste/Import */}
        <div className="flex flex-wrap items-center gap-1.5 xl:flex-nowrap xl:shrink-0">
          {/* Horizon Segmented Control */}
          <div
            className="inline-flex shrink-0 items-center rounded-lg border border-stone-200/90 bg-stone-100/70 p-0.5 dark:border-slate-800 dark:bg-slate-900/90"
            role="group"
            aria-label="Projection horizon"
          >
            {HORIZONS.map((h) => {
              const active = horizonDays === h.value;
              return (
                <button
                  key={h.value}
                  type="button"
                  onClick={() => onChangeHorizon(h.value)}
                  className={`rounded-md px-2 py-1 text-xs font-medium tabular-nums transition ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {h.label}
                </button>
              );
            })}
          </div>

          {/* Subtle Undo / Redo Buttons */}
          <div className="inline-flex shrink-0 items-center rounded-lg border border-stone-200/90 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition hover:bg-stone-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              aria-label="Undo (Ctrl+Z)"
              title="Undo (⌘Z / Ctrl+Z)"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition hover:bg-stone-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              aria-label="Redo (Ctrl+Shift+Z)"
              title="Redo (⇧⌘Z / Ctrl+Y)"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Command Palette (⌘K) Trigger */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-stone-200/90 bg-white px-2 text-[11px] font-semibold text-slate-600 transition hover:bg-stone-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Open command palette"
            title="Command Palette (⌘K / Ctrl+K)"
          >
            <Command className="h-3 w-3" />
            <span className="font-mono">K</span>
          </button>

          {/* Accounts & Liquidity Button */}
          <button
            type="button"
            onClick={onOpenAccounts}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-200/90 bg-white px-2 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 transition hover:bg-stone-50 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            title="Manage Checking, Savings & Credit accounts"
          >
            <Landmark className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Accounts</span>
            <span className="hidden rounded bg-stone-100 px-1 py-0.2 font-mono text-[10px] font-semibold tabular-nums text-slate-600 xl:inline dark:bg-slate-800 dark:text-slate-300">
              {runwayMonths !== null ? `${runwayMonths.toFixed(1)}m` : accountCount}
            </span>
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-stone-200/90 bg-white text-slate-600 transition hover:bg-stone-50 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Subtle PWA Install App button when browser offers install */}
          {pwa.canInstall && (
            <button
              type="button"
              onClick={() => void pwa.promptInstall()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-200/90 bg-sky-50/90 px-2 py-1.5 text-xs font-semibold whitespace-nowrap text-sky-800 transition hover:bg-sky-100 dark:border-sky-800/80 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-900/60"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install</span>
            </button>
          )}

          {/* Encrypted Backup Button */}
          <button
            type="button"
            onClick={onOpenBackup}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-200/90 bg-white px-2 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 transition hover:bg-stone-50 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            aria-label="Encrypted Backup"
            title="Encrypted Backup & Restore"
          >
            <KeyRound className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span className="hidden xl:inline">Backup</span>
          </button>

          {/* 60-Second Guided Setup Button */}
          <button
            type="button"
            onClick={onOpenQuickSetup}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-200/90 bg-teal-50/90 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-teal-800 transition hover:bg-teal-100 dark:border-teal-800/80 dark:bg-teal-950/60 dark:text-teal-300 dark:hover:bg-teal-900/60"
          >
            <Wand2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>60s Setup</span>
          </button>

          {/* Primary Paste / Import Button */}
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white shadow-xs transition hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            <span>Paste / Import</span>
          </button>
        </div>
      </div>
    </header>
  );
}
