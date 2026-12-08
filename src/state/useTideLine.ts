import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDaysIso,
  getSamplePersona,
  todayIso,
  type SamplePersonaId,
} from '../data/samples';
import {
  detectRecurringAndHikes,
  estimateWeeklyVariableSpend,
  runPlanProjection,
  runProjection,
  shiftRuleDate,
} from '../engine';
import { createTideLineStore } from '../storage';
import type {
  AddTransactionsResult,
  PersistenceBackend,
  TideLineStoreApi,
} from '../types/contracts';
import type {
  AppSettings,
  BackupEnvelope,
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
}

const DEFAULT_SETTINGS: AppSettings = {
  startingBalance: 0,
  balanceAsOfDate: todayIso(),
  safetyBuffer: 500,
  horizonDays: 90,
  currency: 'USD',
  activePersona: null,
  theme: 'light',
  weeklyVariableSpend: 0,
};

const EMPTY_STATE: FullAppState = {
  settings: DEFAULT_SETTINGS,
  transactions: [],
  recurringRules: [],
  whatIfItems: [],
  priceHikes: [],
  savedPlans: [],
};

function mergeDetectedRules(
  existingRules: readonly RecurringRule[],
  detectedRules: readonly RecurringRule[],
): RecurringRule[] {
  // Keep user-created manual rules, and preserve active/dayShiftOverride on matched auto-detected merchants.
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
  const [state, setState] = useState<FullAppState>(EMPTY_STATE);
  const [isReady, setIsReady] = useState(false);
  const [backend, setBackend] = useState<PersistenceBackend>('memory');
  const [comparedPlanIds, setComparedPlanIds] = useState<string[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [initError, setInitError] = useState<string | null>(null);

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

  // Initialize local SQLite store and load persisted state (or auto-seed Alex persona on first open)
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

        const isEmptyFirstRun =
          loaded.transactions.length === 0 &&
          loaded.recurringRules.length === 0 &&
          loaded.whatIfItems.length === 0 &&
          loaded.settings.activePersona === null &&
          loaded.settings.startingBalance === 0;

        if (isEmptyFirstRun) {
          const prefersDark =
            typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-color-scheme: dark)').matches;
          const alex = getSamplePersona('alex', todayIso());
          const seeded: FullAppState = {
            ...alex,
            settings: {
              ...alex.settings,
              theme: prefersDark ? 'dark' : 'light',
            },
          };
          // If the detection engine produces price hikes or rules, keep Alex's deterministic set
          // which already matches the engine contracts cleanly.
          await store.replaceAllData(seeded);
          if (!cancelled) {
            setState(seeded);
            setIsReady(true);
          }
        } else {
          // Ensure priceHikes are populated if transactions exist and priceHikes wasn't stored
          let hydrated = loaded;
          if (loaded.priceHikes.length === 0 && loaded.transactions.length > 0) {
            const detected = detectRecurringAndHikes(
              loaded.transactions,
              loaded.settings.balanceAsOfDate,
            );
            if (detected.priceHikes.length > 0) {
              hydrated = {
                ...loaded,
                priceHikes: detected.priceHikes,
              };
            }
          }
          setState(hydrated);
          setIsReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('TideLine store bootstrap failed:', err);
          setInitError(
            err instanceof Error ? err.message : 'Failed to initialize local database.',
          );
          // Still show sample persona in memory so the UI stays usable
          const fallback = getSamplePersona('alex', todayIso());
          setState(fallback);
          setIsReady(true);
        }
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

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

  const existingFingerprints = useMemo(
    () => new Set(state.transactions.map((t) => t.fingerprint)),
    [state.transactions],
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => {
      const nextSettings: AppSettings = { ...prev.settings, ...patch };
      void storeRef.current?.saveSettings(nextSettings).catch((err) => {
        console.error('Failed to persist settings:', err);
      });
      return { ...prev, settings: nextSettings };
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setState((prev) => {
      const nextTheme: ThemeMode = prev.settings.theme === 'dark' ? 'light' : 'dark';
      const nextSettings: AppSettings = { ...prev.settings, theme: nextTheme };
      void storeRef.current?.saveSettings(nextSettings).catch(() => {});
      return { ...prev, settings: nextSettings };
    });
  }, []);

  const loadPersona = useCallback(
    async (personaId: SamplePersonaId) => {
      const fresh = getSamplePersona(personaId, todayIso());
      const nextState: FullAppState = {
        ...fresh,
        settings: {
          ...fresh.settings,
          theme: state.settings.theme,
          horizonDays: state.settings.horizonDays,
        },
      };
      setState(nextState);
      setComparedPlanIds([]);
      try {
        await storeRef.current?.replaceAllData(nextState);
      } catch (err) {
        console.error('Failed to persist persona:', err);
      }
      addToast(
        personaId === 'alex' ? 'Loaded Alex — City Renter' : 'Loaded Sam — Freelancer Buffer',
        '5 months of local transactions, recurring bills, and What-If scenarios ready.',
        'success',
      );
    },
    [state.settings.theme, state.settings.horizonDays, addToast],
  );

  const startBlank = useCallback(async () => {
    const blankState: FullAppState = {
      settings: {
        startingBalance: 2500,
        balanceAsOfDate: todayIso(),
        safetyBuffer: 500,
        horizonDays: state.settings.horizonDays,
        currency: state.settings.currency,
        activePersona: null,
        theme: state.settings.theme,
        weeklyVariableSpend: 0,
      },
      transactions: [],
      recurringRules: [],
      whatIfItems: [],
      priceHikes: [],
      savedPlans: [],
    };
    setState(blankState);
    setComparedPlanIds([]);
    try {
      await storeRef.current?.replaceAllData(blankState);
    } catch (err) {
      console.error('Failed to reset local DB:', err);
    }
    addToast(
      'Started a clean workspace',
      'Import a bank CSV/OFX statement or add recurring bills to simulate.',
      'info',
    );
  }, [state.settings.horizonDays, state.settings.currency, state.settings.theme, addToast]);

  const applyQuickSetup = useCallback(
    async (payload: QuickSetupPayload) => {
      const nextState: FullAppState = {
        settings: {
          startingBalance: Math.round(payload.startingBalance * 100) / 100,
          balanceAsOfDate: todayIso(),
          safetyBuffer: Math.max(0, Math.round(payload.safetyBuffer * 100) / 100),
          horizonDays: state.settings.horizonDays,
          currency: state.settings.currency,
          activePersona: null,
          theme: state.settings.theme,
          weeklyVariableSpend: Math.max(
            0,
            Math.round((payload.weeklyVariableSpend ?? 0) * 100) / 100,
          ),
        },
        transactions: [],
        recurringRules: payload.recurringRules,
        whatIfItems: [],
        priceHikes: [],
        savedPlans: [],
      };
      setState(nextState);
      setComparedPlanIds([]);
      try {
        await storeRef.current?.replaceAllData(nextState);
      } catch (err) {
        console.error('Failed to persist quick setup:', err);
      }
      const incomeCount = payload.recurringRules.filter((r) => r.amount > 0).length;
      const billCount = payload.recurringRules.filter((r) => r.amount < 0).length;
      addToast(
        'Your personal forecast is live!',
        `Configured ${incomeCount} income stream${incomeCount === 1 ? '' : 's'} and ${billCount} recurring bill${billCount === 1 ? '' : 's'} in local SQLite.`,
        'success',
      );
    },
    [state.settings.horizonDays, state.settings.currency, state.settings.theme, addToast],
  );

  const upsertRule = useCallback((rule: RecurringRule) => {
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
  }, []);

  const deleteRule = useCallback((id: string) => {
    setState((prev) => {
      void storeRef.current?.deleteRecurringRule(id).catch((err) => {
        console.error('Failed to delete recurring rule:', err);
      });
      return {
        ...prev,
        recurringRules: prev.recurringRules.filter((r) => r.id !== id),
      };
    });
  }, []);

  const shiftRule = useCallback((ruleId: string, deltaDays: number) => {
    if (deltaDays === 0) return;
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
  }, []);

  const resetRuleShift = useCallback((ruleId: string) => {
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
  }, []);

  const upsertWhatIfItem = useCallback((item: WhatIfItem) => {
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
  }, []);

  const toggleWhatIf = useCallback((id: string) => {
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
  }, []);

  const deleteWhatIfItem = useCallback((id: string) => {
    setState((prev) => {
      void storeRef.current?.deleteWhatIf(id).catch(() => {});
      return {
        ...prev,
        whatIfItems: prev.whatIfItems.filter((w) => w.id !== id),
      };
    });
  }, []);

  const shiftWhatIfDate = useCallback((id: string, deltaDays: number) => {
    if (deltaDays === 0) return;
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
  }, []);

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
    [state.whatIfItems, state.settings.weeklyVariableSpend, addToast],
  );

  const applySavedPlan = useCallback(
    async (planId: string) => {
      const plan = (state.savedPlans ?? []).find((p) => p.id === planId);
      if (!plan) return;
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
    [state, addToast],
  );

  const deleteSavedPlan = useCallback((planId: string) => {
    setState((prev) => ({
      ...prev,
      savedPlans: (prev.savedPlans ?? []).filter((p) => p.id !== planId),
    }));
    setComparedPlanIds((prev) => prev.filter((id) => id !== planId));
    void storeRef.current?.deleteSavedPlan(planId).catch((err) => {
      console.error('Failed to delete saved plan:', err);
    });
  }, []);

  const reconcileBalance = useCallback(
    (actualBalance: number, expectedBalance: number) => {
      const roundedActual = Math.round(actualBalance * 100) / 100;
      const variance = Math.round((roundedActual - expectedBalance) * 100) / 100;
      const today = todayIso();
      updateSettings({
        startingBalance: roundedActual,
        balanceAsOfDate: today,
        lastReconciledAt: today,
        lastReconciledVariance: variance,
      });
      const sign = variance >= 0 ? '+' : '-';
      const absStr = `$${Math.abs(variance).toLocaleString('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      })}`;
      addToast(
        'Checking balance synced for today',
        Math.abs(variance) < 0.01
          ? 'Spot on — matches your TideLine forecast exactly.'
          : `${sign}${absStr} ${variance >= 0 ? 'ahead of' : 'behind'} forecast.`,
        variance >= 0 ? 'success' : 'warning',
      );
    },
    [updateSettings, addToast],
  );

  const rerunDetection = useCallback(async () => {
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
  }, [state, addToast]);

  const importTransactions = useCallback(
    async (
      drafts: readonly ImportedTransactionDraft[],
      options: ImportOptions,
    ): Promise<AddTransactionsResult> => {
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

      const nextSettings: AppSettings = {
        ...state.settings,
        startingBalance:
          options.newStartingBalance !== undefined &&
          Number.isFinite(options.newStartingBalance)
            ? options.newStartingBalance
            : state.settings.startingBalance,
      };

      const nextState: FullAppState = {
        settings: nextSettings,
        transactions: allTransactions,
        recurringRules: nextRules,
        whatIfItems: state.whatIfItems,
        priceHikes: nextPriceHikes,
        savedPlans: state.savedPlans ?? [],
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
    [state, addToast],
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
      let hydrated = restored;
      if (restored.priceHikes.length === 0 && restored.transactions.length > 0) {
        const detected = detectRecurringAndHikes(
          restored.transactions,
          restored.settings.balanceAsOfDate,
        );
        if (detected.priceHikes.length > 0) {
          hydrated = { ...restored, priceHikes: detected.priceHikes };
        }
      }
      setState(hydrated);
      setComparedPlanIds([]);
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
    comparedPlanIds,
    comparedPlans,
    variableSpendEstimate,
    isReady,
    backend,
    initError,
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
  };
}
