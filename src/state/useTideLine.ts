import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDaysIso, todayIso } from './format';
import {
  computeFinancialInsights,
  detectRecurringAndHikes,
  estimateWeeklyVariableSpend,
  runPlanProjection,
  runProjection,
  shiftRuleDate,
} from '../engine';
import { computeTransactionFingerprint } from '../ingest';
import { createTideLineStore } from '../storage';
import type {
  AddTransactionsResult,
  PersistenceBackend,
  TideLineStoreApi,
} from '../types/contracts';
import type {
  Account,
  AppSettings,
  BackupEnvelope,
  FinancialInsights,
  FullAppState,
  ImportedTransactionDraft,
  PlanComparisonResult,
  RecurringRule,
  SavedPlan,
  SimulationResult,
  ThemeMode,
  Transaction,
  VariableSpendEstimate,
  WhatIfItem,
} from '../types/domain';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

export interface ImportOptions {
  rerunDetection: boolean;
  newStartingBalance?: number;
}

export interface QuickSetupPayload {
  startingBalance: number;
  safetyBuffer: number;
  weeklyVariableSpend?: number;
  recurringRules: RecurringRule[];
  mode?: 'create' | 'update';
}

export interface ManualTransactionInput {
  amount: number;
  isIncome: boolean;
  merchant: string;
  category: string;
  date?: string;
}

export interface ReconcileOptions {
  bumpWeeklySpend?: number;
  logDifferenceAsSpend?: boolean;
}

interface UndoSnapshot {
  settings: AppSettings;
  recurringRules: RecurringRule[];
  whatIfItems: WhatIfItem[];
  savedPlans: SavedPlan[];
  accounts: Account[];
}

const MAX_UNDO_HISTORY = 25;

function createEmptyState(
  overrides?: Partial<Pick<AppSettings, 'theme' | 'horizonDays' | 'currency'>>,
): FullAppState {
  return {
    settings: {
      startingBalance: 0,
      balanceAsOfDate: todayIso(),
      safetyBuffer: 500,
      horizonDays: overrides?.horizonDays ?? 90,
      currency: overrides?.currency ?? 'USD',
      activePersona: null,
      theme: overrides?.theme ?? 'light',
      weeklyVariableSpend: 0,
    },
    transactions: [],
    recurringRules: [],
    whatIfItems: [],
    priceHikes: [],
    savedPlans: [],
    accounts: [],
  };
}

const INITIAL_EMPTY_STATE: FullAppState = createEmptyState();

function makeDefaultPrimaryChecking(balance: number): Account {
  return {
    id: 'checking-main',
    name: 'Primary Checking',
    type: 'checking',
    balance: Math.round(balance * 100) / 100,
    isPrimary: true,
  };
}

function findPrimaryCheckingIndex(accounts: readonly Account[]): number {
  const primaryIdx = accounts.findIndex((a) => a.type === 'checking' && a.isPrimary);
  if (primaryIdx >= 0) return primaryIdx;
  return accounts.findIndex((a) => a.type === 'checking');
}

function ensureSyncedAccounts(
  accounts: readonly Account[] | undefined,
  startingBalance: number,
): Account[] {
  const list = accounts ? accounts.map((a) => ({ ...a })) : [];
  if (list.length === 0) {
    return [makeDefaultPrimaryChecking(startingBalance)];
  }
  const idx = findPrimaryCheckingIndex(list);
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      balance: Math.round(startingBalance * 100) / 100,
      isPrimary: true,
    };
    return list;
  }
  return [makeDefaultPrimaryChecking(startingBalance), ...list];
}

function takeSnapshot(s: FullAppState): UndoSnapshot {
  return structuredClone({
    settings: s.settings,
    recurringRules: s.recurringRules,
    whatIfItems: s.whatIfItems,
    savedPlans: s.savedPlans ?? [],
    accounts: s.accounts ?? [],
  });
}

function mergeDetectedRules(
  existingRules: readonly RecurringRule[],
  detectedRules: readonly RecurringRule[],
): RecurringRule[] {
  const manualRules = existingRules.filter((r) => !r.isAutoDetected);
  const existingAutoByKey = new Map<string, RecurringRule>();
  for (const r of existingRules) {
    if (r.isAutoDetected) {
      const key = `${r.merchant.toLowerCase()}|${r.amount >= 0 ? 'in' : 'out'}`;
      existingAutoByKey.set(key, r);
    }
  }

  const mergedAuto = detectedRules.map((det) => {
    const key = `${det.merchant.toLowerCase()}|${det.amount >= 0 ? 'in' : 'out'}`;
    const prev = existingAutoByKey.get(key);
    if (prev) {
      return {
        ...det,
        id: prev.id,
        active: prev.active,
        dayShiftOverride: prev.dayShiftOverride ?? 0,
        notes: prev.notes ?? det.notes,
      };
    }
    return det;
  });

  return [...manualRules, ...mergedAuto];
}

export function useTideLine() {
  const storeRef = useRef<TideLineStoreApi | null>(null);
  const [state, setState] = useState<FullAppState>(INITIAL_EMPTY_STATE);
  const stateRef = useRef<FullAppState>(INITIAL_EMPTY_STATE);
  stateRef.current = state;

  const [isReady, setIsReady] = useState(false);
  const [backend, setBackend] = useState<PersistenceBackend>('memory');
  const [comparedPlanIds, setComparedPlanIds] = useState<string[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [initError, setInitError] = useState<string | null>(null);

  // Undo / Redo stacks (up to 25 snapshots)
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<UndoSnapshot[]>([]);
  const lastCoalesceRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });

  const recordUndoPoint = useCallback((coalesceKey?: string) => {
    const now = Date.now();
    if (
      coalesceKey &&
      lastCoalesceRef.current.key === coalesceKey &&
      now - lastCoalesceRef.current.ts < 650
    ) {
      lastCoalesceRef.current.ts = now;
      return;
    }
    lastCoalesceRef.current = { key: coalesceKey ?? '', ts: now };
    const snap = takeSnapshot(stateRef.current);
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_HISTORY - 1)), snap]);
    setRedoStack([]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (title: string, description?: string, tone: ToastTone = 'info') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  // Sync theme to document root for Tailwind `dark:` variant
  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.settings.theme]);

  // Initialize local SQLite store, migrate away any removed legacy demo profiles, and leave empty workspaces clean
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const store = createTideLineStore();
        storeRef.current = store;
        await store.init();
        if (cancelled) return;

        setBackend(store.getPersistenceBackend());
        const loaded = await store.loadState();
        if (cancelled) return;

        const isLegacySampleProfile =
          loaded.settings.activePersona === 'alex' ||
          loaded.settings.activePersona === 'sam';

        if (isLegacySampleProfile) {
          const wiped = createEmptyState({
            theme: loaded.settings.theme,
            horizonDays: loaded.settings.horizonDays,
            currency: loaded.settings.currency,
          });
          await store.replaceAllData(wiped);
          if (!cancelled) {
            setState(wiped);
            setIsReady(true);
          }
          return;
        }

        const isEmptyFirstRun =
          loaded.transactions.length === 0 &&
          loaded.recurringRules.length === 0 &&
          loaded.whatIfItems.length === 0 &&
          (loaded.accounts ?? []).length === 0 &&
          loaded.settings.startingBalance === 0 &&
          !loaded.settings.lastReconciledAt;

        if (isEmptyFirstRun) {
          const prefersDark =
            typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-color-scheme: dark)').matches;
          const freshEmpty = createEmptyState({
            theme: prefersDark ? 'dark' : loaded.settings.theme,
            horizonDays: loaded.settings.horizonDays,
            currency: loaded.settings.currency,
          });
          if (!cancelled) {
            setState(freshEmpty);
            setIsReady(true);
          }
          return;
        }

        let hydrated: FullAppState = {
          ...loaded,
          accounts:
            loaded.accounts && loaded.accounts.length > 0
              ? loaded.accounts
              : [makeDefaultPrimaryChecking(loaded.settings.startingBalance)],
        };
        if (hydrated.priceHikes.length === 0 && hydrated.transactions.length > 0) {
          const detected = detectRecurringAndHikes(
            hydrated.transactions,
            hydrated.settings.balanceAsOfDate,
          );
          if (detected.priceHikes.length > 0) {
            hydrated = {
              ...hydrated,
              priceHikes: detected.priceHikes,
            };
          }
        }
        setState(hydrated);
        setIsReady(true);
      } catch (err) {
        if (!cancelled) {
          console.error('TideLine store bootstrap failed:', err);
          setInitError(
            err instanceof Error ? err.message : 'Failed to initialize local database.',
          );
          setState(createEmptyState());
          setIsReady(true);
        }
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

  const isEmptyWorkspace = useMemo(
    () =>
      state.transactions.length === 0 &&
      state.recurringRules.length === 0 &&
      (state.accounts ?? []).length === 0 &&
      state.settings.startingBalance === 0 &&
      !state.settings.lastReconciledAt,
    [
      state.transactions.length,
      state.recurringRules.length,
      state.accounts,
      state.settings.startingBalance,
      state.settings.lastReconciledAt,
    ],
  );

  // Run deterministic daily cash-flow projection synchronously on every state change
  const simulation: SimulationResult = useMemo(
    () =>
      runProjection({
        settings: state.settings,
        recurringRules: state.recurringRules,
        whatIfItems: state.whatIfItems,
      }),
    [state.settings, state.recurringRules, state.whatIfItems],
  );

  const savedPlans: SavedPlan[] = useMemo(
    () => state.savedPlans ?? [],
    [state.savedPlans],
  );

  const accounts: Account[] = useMemo(() => {
    if (state.accounts && state.accounts.length > 0) {
      return state.accounts;
    }
    if (isEmptyWorkspace) {
      return [];
    }
    return [makeDefaultPrimaryChecking(state.settings.startingBalance)];
  }, [state.accounts, isEmptyWorkspace, state.settings.startingBalance]);

  const comparedPlans: PlanComparisonResult[] = useMemo(() => {
    if (comparedPlanIds.length === 0 || savedPlans.length === 0) return [];
    const activeIds = new Set(comparedPlanIds);
    const input = {
      settings: state.settings,
      recurringRules: state.recurringRules,
      whatIfItems: state.whatIfItems,
    };
    return savedPlans
      .filter((plan) => activeIds.has(plan.id))
      .map((plan) => runPlanProjection(input, plan));
  }, [
    comparedPlanIds,
    savedPlans,
    state.settings,
    state.recurringRules,
    state.whatIfItems,
  ]);

  const variableSpendEstimate: VariableSpendEstimate = useMemo(
    () =>
      estimateWeeklyVariableSpend(
        state.transactions,
        state.recurringRules,
        state.settings.balanceAsOfDate,
      ),
    [state.transactions, state.recurringRules, state.settings.balanceAsOfDate],
  );

  const insights: FinancialInsights = useMemo(
    () =>
      computeFinancialInsights(
        {
          ...state,
          accounts,
        },
        simulation,
      ),
    [state, accounts, simulation],
  );

  const existingFingerprints = useMemo(
    () => new Set(state.transactions.map((t) => t.fingerprint)),
    [state.transactions],
  );

  const undo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    const currentSnap = takeSnapshot(stateRef.current);
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-(MAX_UNDO_HISTORY - 1)), currentSnap]);

    const nextState: FullAppState = {
      ...stateRef.current,
      settings: previous.settings,
      recurringRules: previous.recurringRules,
      whatIfItems: previous.whatIfItems,
      savedPlans: previous.savedPlans,
      accounts: previous.accounts,
    };
    setState(nextState);
    void storeRef.current?.replaceAllData(nextState).catch((err) => {
      console.error('Failed to persist undo state:', err);
    });
    addToast('Undid last change', 'Tap Redo anytime to bring it back.', 'info');
  }, [undoStack, addToast]);

  const redo = useCallback(() => {
    if (redoStack.length === 0) return;
    const restored = redoStack[redoStack.length - 1];
    const currentSnap = takeSnapshot(stateRef.current);
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_HISTORY - 1)), currentSnap]);

    const nextState: FullAppState = {
      ...stateRef.current,
      settings: restored.settings,
      recurringRules: restored.recurringRules,
      whatIfItems: restored.whatIfItems,
      savedPlans: restored.savedPlans,
      accounts: restored.accounts,
    };
    setState(nextState);
    void storeRef.current?.replaceAllData(nextState).catch((err) => {
      console.error('Failed to persist redo state:', err);
    });
    addToast('Redid change', undefined, 'info');
  }, [redoStack, addToast]);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>, opts?: { skipUndo?: boolean; coalesceKey?: string }) => {
      if (!opts?.skipUndo && !('theme' in patch && Object.keys(patch).length === 1)) {
        const key =
          opts?.coalesceKey ??
          ('weeklyVariableSpend' in patch
            ? 'weeklyVariableSpend'
            : 'safetyBuffer' in patch
              ? 'safetyBuffer'
              : undefined);
        recordUndoPoint(key);
      }

      setState((prev) => {
        const nextSettings: AppSettings = { ...prev.settings, ...patch };
        void storeRef.current?.saveSettings(nextSettings).catch((err) => {
          console.error('Failed to persist settings:', err);
        });

        let nextAccounts = prev.accounts;
        if (patch.startingBalance !== undefined) {
          const synced = ensureSyncedAccounts(prev.accounts, nextSettings.startingBalance);
          const primaryIdx = findPrimaryCheckingIndex(synced);
          if (primaryIdx >= 0) {
            void storeRef.current?.upsertAccount(synced[primaryIdx]).catch((err) => {
              console.error('Failed to sync primary checking account:', err);
            });
          }
          nextAccounts = synced;
        }

        return {
          ...prev,
          settings: nextSettings,
          accounts: nextAccounts,
        };
      });
    },
    [recordUndoPoint],
  );

  const toggleTheme = useCallback(() => {
    setState((prev) => {
      const nextTheme: ThemeMode = prev.settings.theme === 'dark' ? 'light' : 'dark';
      const nextSettings: AppSettings = { ...prev.settings, theme: nextTheme };
      void storeRef.current?.saveSettings(nextSettings).catch(() => {});
      return { ...prev, settings: nextSettings };
    });
  }, []);

  const resetToBlank = useCallback(async () => {
    recordUndoPoint();
    const blankState = createEmptyState({
      horizonDays: state.settings.horizonDays,
      currency: state.settings.currency,
      theme: state.settings.theme,
    });
    setState(blankState);
    setComparedPlanIds([]);
    try {
      await storeRef.current?.replaceAllData(blankState);
    } catch (err) {
      console.error('Failed to reset local DB:', err);
    }
    addToast(
      'Workspace reset',
      'Run 60s Setup or paste from your bank to build a fresh forecast.',
      'info',
    );
  }, [
    state.settings.horizonDays,
    state.settings.currency,
    state.settings.theme,
    recordUndoPoint,
    addToast,
  ]);

  const quickStartWithBalance = useCallback(
    async (startingBalance: number) => {
      recordUndoPoint();
      const roundedStart = Math.round(startingBalance * 100) / 100;
      const nextState: FullAppState = {
        ...stateRef.current,
        settings: {
          ...stateRef.current.settings,
          startingBalance: roundedStart,
          balanceAsOfDate: todayIso(),
          activePersona: null,
        },
        accounts: ensureSyncedAccounts(stateRef.current.accounts, roundedStart),
      };
      setState(nextState);
      try {
        await storeRef.current?.replaceAllData(nextState);
      } catch (err) {
        console.error('Failed to persist quick balance start:', err);
      }
      addToast(
        'Balance saved!',
        'Add your paycheck or bills anytime to see your full 3-month curve.',
        'success',
      );
    },
    [recordUndoPoint, addToast],
  );

  const applyQuickSetup = useCallback(
    async (payload: QuickSetupPayload) => {
      recordUndoPoint();
      const roundedStart = Math.round(payload.startingBalance * 100) / 100;
      const current = stateRef.current;
      const shouldPreserveExisting =
        payload.mode === 'update' ||
        (payload.mode !== 'create' &&
          (current.transactions.length > 0 ||
            current.whatIfItems.length > 0 ||
            (current.savedPlans ?? []).length > 0 ||
            (current.accounts ?? []).length > 1));

      const nextAccounts = shouldPreserveExisting
        ? ensureSyncedAccounts(current.accounts, roundedStart)
        : [makeDefaultPrimaryChecking(roundedStart)];

      const nextState: FullAppState = {
        settings: {
          ...current.settings,
          startingBalance: roundedStart,
          balanceAsOfDate: todayIso(),
          safetyBuffer: Math.max(0, Math.round(payload.safetyBuffer * 100) / 100),
          horizonDays: current.settings.horizonDays,
          currency: current.settings.currency,
          activePersona: null,
          theme: current.settings.theme,
          weeklyVariableSpend: Math.max(
            0,
            Math.round((payload.weeklyVariableSpend ?? 0) * 100) / 100,
          ),
        },
        transactions: shouldPreserveExisting ? current.transactions : [],
        recurringRules: payload.recurringRules,
        whatIfItems: shouldPreserveExisting ? current.whatIfItems : [],
        priceHikes: shouldPreserveExisting ? current.priceHikes : [],
        savedPlans: shouldPreserveExisting ? (current.savedPlans ?? []) : [],
        accounts: nextAccounts,
      };
      setState(nextState);
      if (!shouldPreserveExisting) {
        setComparedPlanIds([]);
      }
      try {
        await storeRef.current?.replaceAllData(nextState);
      } catch (err) {
        console.error('Failed to persist quick setup:', err);
      }
      const incomeCount = payload.recurringRules.filter((r) => r.amount > 0).length;
      const billCount = payload.recurringRules.filter((r) => r.amount < 0).length;
      addToast(
        shouldPreserveExisting ? 'Money plan updated!' : 'Your personal forecast is live!',
        `Tracking ${incomeCount} income stream${incomeCount === 1 ? '' : 's'} and ${billCount} recurring bill${billCount === 1 ? '' : 's'} privately on this device.`,
        'success',
      );
    },
    [recordUndoPoint, addToast],
  );

  const logManualTransaction = useCallback(
    async (input: ManualTransactionInput) => {
      const absAmt = Math.abs(input.amount);
      if (!Number.isFinite(absAmt) || absAmt <= 0) return;

      recordUndoPoint();
      const signedAmount =
        Math.round((input.isIncome ? absAmt : -absAmt) * 100) / 100;
      const txDate = input.date || todayIso();
      const merchant =
        input.merchant.trim() ||
        (input.isIncome ? 'Logged Income' : `${input.category} Spend`);
      const uniqueSalt = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const baseFingerprint = computeTransactionFingerprint({
        date: txDate,
        amount: signedAmount,
        merchant,
        rawDescription: merchant,
      });

      const tx: Transaction = {
        id: `tx-manual-${uniqueSalt}`,
        date: txDate,
        amount: signedAmount,
        rawDescription: merchant,
        merchant,
        category: input.category || (input.isIncome ? 'Income' : 'Other'),
        accountId: 'checking-main',
        fingerprint: `${baseFingerprint}|manual-${uniqueSalt}`,
        source: 'manual',
      };

      const current = stateRef.current;
      const nextBalance =
        Math.round((current.settings.startingBalance + signedAmount) * 100) / 100;
      const nextSettings: AppSettings = {
        ...current.settings,
        startingBalance: nextBalance,
        activePersona: null,
      };
      const nextTransactions = [tx, ...current.transactions].sort((a, b) =>
        b.date.localeCompare(a.date),
      );
      const nextAccounts = ensureSyncedAccounts(current.accounts, nextBalance);

      const nextState: FullAppState = {
        ...current,
        settings: nextSettings,
        transactions: nextTransactions,
        accounts: nextAccounts,
      };
      setState(nextState);
      try {
        await storeRef.current?.replaceAllData(nextState);
      } catch (err) {
        console.error('Failed to persist manual transaction:', err);
      }

      const formatted = `$${absAmt.toLocaleString('en-US', {
        minimumFractionDigits: absAmt % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      })}`;
      addToast(
        input.isIncome ? `Logged +${formatted} income` : `Logged ${formatted} spend`,
        `${merchant} · Checking updated to $${nextBalance.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
        'success',
      );
    },
    [recordUndoPoint, addToast],
  );

  const upsertAccount = useCallback(
    (account: Account) => {
      recordUndoPoint();
      setState((prev) => {
        const currentList =
          prev.accounts && prev.accounts.length > 0
            ? prev.accounts
            : [makeDefaultPrimaryChecking(prev.settings.startingBalance)];
        const existsIdx = currentList.findIndex((a) => a.id === account.id);
        const normalized: Account = {
          ...account,
          balance: Math.round(account.balance * 100) / 100,
        };
        const nextAccounts =
          existsIdx >= 0
            ? currentList.map((a) => (a.id === normalized.id ? normalized : a))
            : [...currentList, normalized];

        void storeRef.current?.upsertAccount(normalized).catch((err) => {
          console.error('Failed to persist account:', err);
        });

        const primaryIdx = findPrimaryCheckingIndex(nextAccounts);
        const isPrimaryChecking =
          primaryIdx >= 0 && nextAccounts[primaryIdx].id === normalized.id;

        if (isPrimaryChecking && normalized.balance !== prev.settings.startingBalance) {
          const nextSettings: AppSettings = {
            ...prev.settings,
            startingBalance: normalized.balance,
          };
          void storeRef.current?.saveSettings(nextSettings).catch((err) => {
            console.error('Failed to sync startingBalance from primary checking:', err);
          });
          return {
            ...prev,
            settings: nextSettings,
            accounts: nextAccounts,
          };
        }

        return {
          ...prev,
          accounts: nextAccounts,
        };
      });
    },
    [recordUndoPoint],
  );

  const deleteAccount = useCallback(
    (id: string) => {
      recordUndoPoint();
      setState((prev) => {
        const currentList = prev.accounts ?? [];
        const target = currentList.find((a) => a.id === id);
        if (!target || target.isPrimary) return prev;
        void storeRef.current?.deleteAccount(id).catch((err) => {
          console.error('Failed to delete account:', err);
        });
        return {
          ...prev,
          accounts: currentList.filter((a) => a.id !== id),
        };
      });
    },
    [recordUndoPoint],
  );

  const upsertRule = useCallback(
    (rule: RecurringRule) => {
      recordUndoPoint();
      setState((prev) => {
        const idx = prev.recurringRules.findIndex((r) => r.id === rule.id);
        const nextRules =
          idx >= 0
            ? prev.recurringRules.map((r) => (r.id === rule.id ? rule : r))
            : [rule, ...prev.recurringRules];
        void storeRef.current?.upsertRecurringRule(rule).catch((err) => {
          console.error('Failed to persist recurring rule:', err);
        });
        return { ...prev, recurringRules: nextRules };
      });
    },
    [recordUndoPoint],
  );

  const deleteRule = useCallback(
    (id: string) => {
      recordUndoPoint();
      setState((prev) => {
        void storeRef.current?.deleteRecurringRule(id).catch((err) => {
          console.error('Failed to delete recurring rule:', err);
        });
        return {
          ...prev,
          recurringRules: prev.recurringRules.filter((r) => r.id !== id),
        };
      });
    },
    [recordUndoPoint],
  );

  const shiftRule = useCallback(
    (ruleId: string, deltaDays: number) => {
      if (deltaDays === 0) return;
      recordUndoPoint(`shift-${ruleId}`);
      setState((prev) => {
        let updated: RecurringRule | null = null;
        const nextRules = prev.recurringRules.map((r) => {
          if (r.id !== ruleId) return r;
          updated = shiftRuleDate(r, deltaDays);
          return updated;
        });
        if (updated) {
          void storeRef.current?.upsertRecurringRule(updated).catch((err) => {
            console.error('Failed to persist shifted rule:', err);
          });
        }
        return { ...prev, recurringRules: nextRules };
      });
    },
    [recordUndoPoint],
  );

  const resetRuleShift = useCallback(
    (ruleId: string) => {
      recordUndoPoint();
      setState((prev) => {
        let updated: RecurringRule | null = null;
        const nextRules = prev.recurringRules.map((r) => {
          if (r.id !== ruleId) return r;
          updated = { ...r, dayShiftOverride: 0 };
          return updated;
        });
        if (updated) {
          void storeRef.current?.upsertRecurringRule(updated).catch(() => {});
        }
        return { ...prev, recurringRules: nextRules };
      });
    },
    [recordUndoPoint],
  );

  const upsertWhatIfItem = useCallback(
    (item: WhatIfItem) => {
      recordUndoPoint(`whatif-${item.id}`);
      setState((prev) => {
        const idx = prev.whatIfItems.findIndex((w) => w.id === item.id);
        const nextItems =
          idx >= 0
            ? prev.whatIfItems.map((w) => (w.id === item.id ? item : w))
            : [item, ...prev.whatIfItems];
        void storeRef.current?.upsertWhatIf(item).catch((err) => {
          console.error('Failed to persist What-If:', err);
        });
        return { ...prev, whatIfItems: nextItems };
      });
    },
    [recordUndoPoint],
  );

  const toggleWhatIf = useCallback(
    (id: string) => {
      recordUndoPoint();
      setState((prev) => {
        let updated: WhatIfItem | null = null;
        const nextItems = prev.whatIfItems.map((w) => {
          if (w.id !== id) return w;
          updated = { ...w, enabled: !w.enabled };
          return updated;
        });
        if (updated) {
          void storeRef.current?.upsertWhatIf(updated).catch(() => {});
        }
        return { ...prev, whatIfItems: nextItems };
      });
    },
    [recordUndoPoint],
  );

  const deleteWhatIfItem = useCallback(
    (id: string) => {
      recordUndoPoint();
      setState((prev) => {
        void storeRef.current?.deleteWhatIf(id).catch(() => {});
        return {
          ...prev,
          whatIfItems: prev.whatIfItems.filter((w) => w.id !== id),
        };
      });
    },
    [recordUndoPoint],
  );

  const shiftWhatIfDate = useCallback(
    (id: string, deltaDays: number) => {
      if (deltaDays === 0) return;
      recordUndoPoint(`shift-wi-${id}`);
      setState((prev) => {
        let updated: WhatIfItem | null = null;
        const nextItems = prev.whatIfItems.map((w) => {
          if (w.id !== id) return w;
          updated = {
            ...w,
            startDate: addDaysIso(w.startDate, deltaDays),
            endDate: w.endDate ? addDaysIso(w.endDate, deltaDays) : undefined,
          };
          return updated;
        });
        if (updated) {
          void storeRef.current?.upsertWhatIf(updated).catch(() => {});
        }
        return { ...prev, whatIfItems: nextItems };
      });
    },
    [recordUndoPoint],
  );

  const toggleComparePlan = useCallback((planId: string) => {
    setComparedPlanIds((prev) =>
      prev.includes(planId)
        ? prev.filter((id) => id !== planId)
        : [...prev, planId],
    );
  }, []);

  const saveCurrentPlan = useCallback(
    (name: string, color: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      recordUndoPoint();
      const enabledWhatIfIds = state.whatIfItems
        .filter((w) => w.enabled)
        .map((w) => w.id);
      const amountOverrides: Record<string, number> = {};
      for (const w of state.whatIfItems) {
        amountOverrides[w.id] = w.amount;
      }
      const plan: SavedPlan = {
        id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        color,
        enabledWhatIfIds,
        amountOverrides,
        weeklyVariableSpend: state.settings.weeklyVariableSpend ?? 0,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        savedPlans: [...(prev.savedPlans ?? []), plan],
      }));
      setComparedPlanIds((prev) =>
        prev.includes(plan.id) ? prev : [...prev, plan.id],
      );
      void storeRef.current?.upsertSavedPlan(plan).catch((err) => {
        console.error('Failed to save plan:', err);
      });
      addToast(
        `Saved "${trimmed}"`,
        'Toggled on the chart for live side-by-side comparison.',
        'success',
      );
    },
    [state.whatIfItems, state.settings.weeklyVariableSpend, recordUndoPoint, addToast],
  );

  const applySavedPlan = useCallback(
    async (planId: string) => {
      const plan = (state.savedPlans ?? []).find((p) => p.id === planId);
      if (!plan) return;
      recordUndoPoint();
      const enabledSet = new Set(plan.enabledWhatIfIds);
      const nextWhatIfs = state.whatIfItems.map((item) => ({
        ...item,
        enabled: enabledSet.has(item.id),
        amount:
          plan.amountOverrides && item.id in plan.amountOverrides
            ? plan.amountOverrides[item.id]
            : item.amount,
      }));
      const nextSettings: AppSettings = {
        ...state.settings,
        weeklyVariableSpend:
          plan.weeklyVariableSpend !== undefined
            ? plan.weeklyVariableSpend
            : state.settings.weeklyVariableSpend,
      };
      const nextState: FullAppState = {
        ...state,
        settings: nextSettings,
        whatIfItems: nextWhatIfs,
      };
      setState(nextState);
      try {
        await storeRef.current?.replaceAllData(nextState);
      } catch (err) {
        console.error('Failed to apply saved plan:', err);
      }
      addToast(
        `Applied "${plan.name}"`,
        'Active What-If scenarios updated to match this plan.',
        'info',
      );
    },
    [state, recordUndoPoint, addToast],
  );

  const deleteSavedPlan = useCallback(
    (planId: string) => {
      recordUndoPoint();
      setState((prev) => ({
        ...prev,
        savedPlans: (prev.savedPlans ?? []).filter((p) => p.id !== planId),
      }));
      setComparedPlanIds((prev) => prev.filter((id) => id !== planId));
      void storeRef.current?.deleteSavedPlan(planId).catch((err) => {
        console.error('Failed to delete saved plan:', err);
      });
    },
    [recordUndoPoint],
  );

  const reconcileBalance = useCallback(
    (
      actualBalance: number,
      expectedBalance: number,
      options?: ReconcileOptions,
    ) => {
      recordUndoPoint();
      const roundedActual = Math.round(actualBalance * 100) / 100;
      const variance = Math.round((roundedActual - expectedBalance) * 100) / 100;
      const today = todayIso();
      const current = stateRef.current;

      const bump =
        options?.bumpWeeklySpend && options.bumpWeeklySpend > 0
          ? Math.round(options.bumpWeeklySpend)
          : 0;
      const nextWeeklySpend =
        Math.round(((current.settings.weeklyVariableSpend ?? 0) + bump) * 100) / 100;

      let nextTransactions = current.transactions;
      if (options?.logDifferenceAsSpend && variance < -0.01) {
        const diffAmt = Math.round(variance * 100) / 100;
        const salt = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const tx: Transaction = {
          id: `tx-checkin-${salt}`,
          date: today,
          amount: diffAmt,
          rawDescription: 'Balance Check-In Adjustment',
          merchant: 'Unlogged Everyday Spend',
          category: 'Other',
          accountId: 'checking-main',
          fingerprint: `checkin|${today}|${Math.round(diffAmt * 100)}|${salt}`,
          source: 'manual',
        };
        nextTransactions = [tx, ...current.transactions];
      }

      const nextSettings: AppSettings = {
        ...current.settings,
        startingBalance: roundedActual,
        balanceAsOfDate: today,
        lastReconciledAt: today,
        lastReconciledVariance: variance,
        weeklyVariableSpend: nextWeeklySpend,
        activePersona: null,
      };
      const nextState: FullAppState = {
        ...current,
        settings: nextSettings,
        transactions: nextTransactions,
        accounts: ensureSyncedAccounts(current.accounts, roundedActual),
      };
      setState(nextState);
      void storeRef.current?.replaceAllData(nextState).catch((err) => {
        console.error('Failed to persist balance check-in:', err);
      });

      const sign = variance >= 0 ? '+' : '-';
      const absStr = `$${Math.abs(variance).toLocaleString('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      })}`;
      const extraNote =
        bump > 0 ? ` · Weekly spend adjusted +$${bump}/wk.` : '';
      addToast(
        'Checking balance updated',
        Math.abs(variance) < 0.01
          ? 'Right on track with your plan!'
          : `${sign}${absStr} ${variance >= 0 ? 'ahead of' : 'behind'} plan${extraNote}`,
        variance >= 0 ? 'success' : 'warning',
      );
    },
    [recordUndoPoint, addToast],
  );

  const rerunDetection = useCallback(async () => {
    recordUndoPoint();
    const detected = detectRecurringAndHikes(
      state.transactions,
      state.settings.balanceAsOfDate,
    );
    const mergedRules =
      detected.rules.length > 0
        ? mergeDetectedRules(state.recurringRules, detected.rules)
        : state.recurringRules;
    const nextPriceHikes =
      detected.priceHikes.length > 0 || state.transactions.length > 0
        ? detected.priceHikes
        : state.priceHikes;

    const nextState: FullAppState = {
      ...state,
      recurringRules: mergedRules,
      priceHikes: nextPriceHikes,
    };
    setState(nextState);
    try {
      await storeRef.current?.replaceAllData(nextState);
    } catch (err) {
      console.error('Failed to persist detection results:', err);
    }
    addToast(
      'Recurring scan complete',
      `Detected ${detected.rules.length} recurring patterns and ${detected.priceHikes.length} price hike${detected.priceHikes.length === 1 ? '' : 's'}.`,
      'success',
    );
  }, [state, recordUndoPoint, addToast]);

  const importTransactions = useCallback(
    async (
      drafts: readonly ImportedTransactionDraft[],
      options: ImportOptions,
    ): Promise<AddTransactionsResult> => {
      recordUndoPoint();
      const store = storeRef.current;
      let result: AddTransactionsResult;
      if (store) {
        result = await store.addTransactions(drafts, 'checking-main');
      } else {
        const seen = new Set(state.transactions.map((t) => t.fingerprint));
        const inserted: Transaction[] = [];
        let skipped = 0;
        for (const d of drafts) {
          if (seen.has(d.fingerprint)) {
            skipped += 1;
            continue;
          }
          seen.add(d.fingerprint);
          inserted.push({
            ...d,
            id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            accountId: 'checking-main',
          });
        }
        result = {
          inserted: inserted.length,
          skippedDuplicates: skipped,
          transactions: inserted,
        };
      }

      const allTransactions = [...result.transactions, ...state.transactions].sort((a, b) =>
        b.date.localeCompare(a.date),
      );

      let nextRules = state.recurringRules;
      let nextPriceHikes = state.priceHikes;
      if (options.rerunDetection && allTransactions.length > 0) {
        const detected = detectRecurringAndHikes(
          allTransactions,
          state.settings.balanceAsOfDate,
        );
        if (detected.rules.length > 0) {
          nextRules = mergeDetectedRules(state.recurringRules, detected.rules);
        }
        if (detected.priceHikes.length > 0) {
          nextPriceHikes = detected.priceHikes;
        }
      }

      const nextStartingBalance =
        options.newStartingBalance !== undefined &&
        Number.isFinite(options.newStartingBalance)
          ? options.newStartingBalance
          : state.settings.startingBalance;

      const nextSettings: AppSettings = {
        ...state.settings,
        startingBalance: nextStartingBalance,
      };

      const nextState: FullAppState = {
        settings: nextSettings,
        transactions: allTransactions,
        recurringRules: nextRules,
        whatIfItems: state.whatIfItems,
        priceHikes: nextPriceHikes,
        savedPlans: state.savedPlans ?? [],
        accounts: ensureSyncedAccounts(state.accounts, nextStartingBalance),
      };

      setState(nextState);
      try {
        await store?.replaceAllData(nextState);
      } catch (err) {
        console.error('Failed to persist imported state:', err);
      }

      addToast(
        `Imported ${result.inserted} new transaction${result.inserted === 1 ? '' : 's'}`,
        result.skippedDuplicates > 0
          ? `${result.skippedDuplicates} overlapping duplicate${result.skippedDuplicates === 1 ? '' : 's'} skipped automatically.`
          : 'Saved locally in your browser SQLite database.',
        result.inserted > 0 ? 'success' : 'info',
      );

      return result;
    },
    [state, recordUndoPoint, addToast],
  );

  const exportBackup = useCallback(
    async (passphrase: string): Promise<BackupEnvelope> => {
      if (!storeRef.current) {
        throw new Error('Local store is not initialized yet.');
      }
      const envelope = await storeRef.current.exportEncryptedBackup(passphrase);
      addToast(
        'Encrypted backup downloaded',
        'Protected with PBKDF2-SHA256 + AES-256-GCM.',
        'success',
      );
      return envelope;
    },
    [addToast],
  );

  const restoreBackup = useCallback(
    async (envelope: BackupEnvelope | string, passphrase: string): Promise<FullAppState> => {
      if (!storeRef.current) {
        throw new Error('Local store is not initialized yet.');
      }
      const restored = await storeRef.current.importEncryptedBackup(envelope, passphrase);
      let hydrated: FullAppState = {
        ...restored,
        settings: {
          ...restored.settings,
          activePersona: null,
        },
        accounts: ensureSyncedAccounts(
          restored.accounts,
          restored.settings.startingBalance,
        ),
      };
      if (hydrated.priceHikes.length === 0 && hydrated.transactions.length > 0) {
        const detected = detectRecurringAndHikes(
          hydrated.transactions,
          hydrated.settings.balanceAsOfDate,
        );
        if (detected.priceHikes.length > 0) {
          hydrated = { ...hydrated, priceHikes: detected.priceHikes };
        }
      }
      setState(hydrated);
      setComparedPlanIds([]);
      setUndoStack([]);
      setRedoStack([]);
      addToast(
        'Backup restored successfully',
        `Loaded ${hydrated.transactions.length} transactions and ${hydrated.whatIfItems.length} What-If scenarios.`,
        'success',
      );
      return hydrated;
    },
    [addToast],
  );

  return {
    state,
    simulation,
    savedPlans,
    accounts,
    insights,
    comparedPlanIds,
    comparedPlans,
    variableSpendEstimate,
    isEmptyWorkspace,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    isReady,
    backend,
    initError,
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
  };
}
