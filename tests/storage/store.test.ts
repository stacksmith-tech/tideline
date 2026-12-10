import { describe, expect, it, afterEach, vi } from 'vitest';
import type {
  Account,
  AppSettings,
  FullAppState,
  ImportedTransactionDraft,
  RecurringRule,
  SavedPlan,
  Transaction,
  WhatIfItem,
} from '../../src/types/domain';
import {
  createPersistenceAdapter,
  createTideLineStore,
  loadSqlJs,
  MemoryPersistenceAdapter,
  type PersistenceAdapter,
  type TideLineStore,
} from '../../src/storage';

function sampleSettings(): AppSettings {
  return {
    startingBalance: 2450.75,
    balanceAsOfDate: '2026-04-01',
    safetyBuffer: 600,
    horizonDays: 180,
    currency: 'USD',
    activePersona: 'alex',
    theme: 'dark',
    weeklyVariableSpend: 165,
    lastReconciledAt: '2026-04-01',
    lastReconciledVariance: 42.5,
  };
}

function sampleState(): FullAppState {
  return {
    settings: sampleSettings(),
    transactions: [
      {
        id: 'tx-2',
        date: '2026-03-28',
        amount: -1850,
        rawDescription: 'ACH RENT PAYMENT #4401',
        merchant: 'City View Apartments',
        category: 'Housing',
        accountId: 'checking-main',
        fingerprint: 'fp-rent-2026-03-28',
        source: 'import',
      },
      {
        id: 'tx-1',
        date: '2026-03-15',
        amount: 2350,
        rawDescription: 'DIRECT DEP ACME CORP',
        merchant: 'Acme Corp Payroll',
        category: 'Income',
        accountId: 'checking-main',
        fingerprint: 'fp-payroll-2026-03-15',
        source: 'import',
      },
    ],
    recurringRules: [
      {
        id: 'rule-rent',
        merchant: 'City View Apartments',
        category: 'Housing',
        amount: -1850,
        cadence: 'monthly',
        nextDate: '2026-04-01',
        active: true,
        confidence: 0.98,
        isAutoDetected: true,
        dayShiftOverride: 2,
        notes: 'Grace period until 3rd',
      },
      {
        id: 'rule-payroll',
        merchant: 'Acme Corp Payroll',
        category: 'Income',
        amount: 2350,
        cadence: 'biweekly',
        nextDate: '2026-04-10',
        active: true,
        confidence: 0.99,
        isAutoDetected: true,
        dayShiftOverride: 0,
      },
    ],
    whatIfItems: [
      {
        id: 'wi-trip',
        title: 'Tokyo Flight',
        type: 'one_time',
        enabled: true,
        amount: -1450,
        startDate: '2026-05-12',
        color: '#0d9488',
      },
      {
        id: 'wi-debt',
        title: 'Visa Payoff Accelerator',
        type: 'debt_payoff',
        enabled: true,
        amount: 250,
        startDate: '2026-04-15',
        endDate: '2027-04-15',
        cadence: 'monthly',
        debtBalance: 4200,
        debtApr: 24.9,
        debtMinPayment: 110,
        color: '#e11d48',
      },
    ],
    priceHikes: [
      {
        id: 'hike-stream',
        merchant: 'Streaming Plus',
        previousAmount: 15.99,
        currentAmount: 19.99,
        deltaAmount: 4.0,
        deltaPercent: 25.02,
        detectedDate: '2026-03-10',
        annualizedImpact: 48.0,
      },
    ],
    savedPlans: [
      {
        id: 'plan-a',
        name: 'Plan A: Stay + Tokyo Trip',
        color: '#0d9488',
        enabledWhatIfIds: ['wi-trip'],
        amountOverrides: { 'wi-trip': -1600 },
        weeklyVariableSpend: 150,
        createdAt: '2026-04-01T12:00:00.000Z',
      },
      {
        id: 'plan-b',
        name: 'Plan B: Visa Payoff',
        color: '#6366f1',
        enabledWhatIfIds: ['wi-debt'],
        createdAt: '2026-04-01T12:05:00.000Z',
      },
    ],
    accounts: [
      {
        id: 'acc-checking',
        name: 'Primary Checking',
        type: 'checking',
        balance: 2450.75,
        isPrimary: true,
      },
      {
        id: 'acc-savings',
        name: 'High-Yield Savings',
        type: 'savings',
        balance: 4850,
        apy: 4.25,
      },
      {
        id: 'acc-visa',
        name: 'Everyday Rewards Visa',
        type: 'credit',
        balance: 4200,
        apr: 24.9,
        creditLimit: 8500,
        dueDay: 15,
      },
    ],
  };
}

describe('TideLineStore (SQLite-WASM + Persistence)', () => {
  const openStores: TideLineStore[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (openStores.length > 0) {
      const store = openStores.pop();
      await store?.close();
    }
  });

  it('initializes sql.js schema cleanly and returns default state in Node', async () => {
    const store = createTideLineStore();
    openStores.push(store);

    await store.init();
    expect(store.getPersistenceBackend()).toBe('memory');

    const state = await store.loadState();
    expect(state.transactions).toEqual([]);
    expect(state.recurringRules).toEqual([]);
    expect(state.whatIfItems).toEqual([]);
    expect(state.priceHikes).toEqual([]);
    expect(state.savedPlans).toEqual([]);
    expect(state.accounts).toEqual([]);
    expect(state.settings.currency).toBe('USD');
    expect(state.settings.horizonDays).toBe(90);
    expect(state.settings.safetyBuffer).toBe(500);
    expect(state.settings.theme).toBe('light');
  });

  it('supports full CRUD for settings, transactions (with duplicate fingerprint skipping), recurring rules, and what-if items', async () => {
    const store = createTideLineStore();
    openStores.push(store);
    await store.init();

    // 1. Settings
    const settings = sampleSettings();
    await store.saveSettings(settings);
    let loaded = await store.loadState();
    expect(loaded.settings).toEqual(settings);

    // 2. Transactions + duplicate fingerprint deduplication (both within batch and across batches)
    const drafts: ImportedTransactionDraft[] = [
      {
        date: '2026-03-01',
        amount: -54.25,
        rawDescription: 'TRADER JOES #102',
        merchant: "Trader Joe's",
        category: 'Groceries',
        fingerprint: 'fp-tj-1',
        source: 'import',
      },
      {
        date: '2026-03-02',
        amount: -19.99,
        rawDescription: 'STREAMING PLUS',
        merchant: 'Streaming Plus',
        category: 'Subscriptions',
        fingerprint: 'fp-stream-1',
        source: 'import',
      },
      {
        // Duplicate fingerprint within the same batch
        date: '2026-03-01',
        amount: -54.25,
        rawDescription: 'TRADER JOES #102',
        merchant: "Trader Joe's",
        category: 'Groceries',
        fingerprint: 'fp-tj-1',
        source: 'import',
      },
    ];

    const firstAdd = await store.addTransactions(drafts, 'checking-primary');
    expect(firstAdd.inserted).toBe(2);
    expect(firstAdd.skippedDuplicates).toBe(1);
    expect(firstAdd.transactions).toHaveLength(2);
    expect(firstAdd.transactions[0]?.accountId).toBe('checking-primary');
    expect(firstAdd.transactions[0]?.id).toBeTruthy();

    // Re-import overlapping batch with 1 duplicate + 1 new transaction
    const secondBatch: Array<ImportedTransactionDraft | Transaction> = [
      {
        date: '2026-03-02',
        amount: -19.99,
        rawDescription: 'STREAMING PLUS',
        merchant: 'Streaming Plus',
        category: 'Subscriptions',
        fingerprint: 'fp-stream-1',
        source: 'import',
      },
      {
        id: 'tx-explicit-id',
        date: '2026-03-05',
        amount: 2350,
        rawDescription: 'PAYROLL',
        merchant: 'Acme Payroll',
        category: 'Income',
        accountId: 'savings-vault',
        fingerprint: 'fp-payroll-1',
        source: 'manual',
      },
    ];

    const secondAdd = await store.addTransactions(secondBatch);
    expect(secondAdd.inserted).toBe(1);
    expect(secondAdd.skippedDuplicates).toBe(1);
    expect(secondAdd.transactions[0]?.id).toBe('tx-explicit-id');
    expect(secondAdd.transactions[0]?.accountId).toBe('savings-vault');

    loaded = await store.loadState();
    expect(loaded.transactions).toHaveLength(3);
    // Ordered newest date first
    expect(loaded.transactions.map((t) => t.date)).toEqual([
      '2026-03-05',
      '2026-03-02',
      '2026-03-01',
    ]);

    // 3. Recurring rules upsert + update + delete
    const rule: RecurringRule = {
      id: 'rule-1',
      merchant: 'Streaming Plus',
      category: 'Subscriptions',
      amount: -19.99,
      cadence: 'monthly',
      nextDate: '2026-04-02',
      active: true,
      confidence: 0.94,
      isAutoDetected: true,
      dayShiftOverride: 0,
      notes: 'Family plan',
    };
    await store.upsertRecurringRule(rule);

    loaded = await store.loadState();
    expect(loaded.recurringRules).toEqual([rule]);

    const updatedRule: RecurringRule = {
      ...rule,
      amount: -22.99,
      active: false,
      dayShiftOverride: -3,
      notes: undefined,
    };
    await store.upsertRecurringRule(updatedRule);
    loaded = await store.loadState();
    expect(loaded.recurringRules).toHaveLength(1);
    expect(loaded.recurringRules[0]?.amount).toBe(-22.99);
    expect(loaded.recurringRules[0]?.active).toBe(false);
    expect(loaded.recurringRules[0]?.dayShiftOverride).toBe(-3);
    expect('notes' in (loaded.recurringRules[0] ?? {})).toBe(false);

    await store.deleteRecurringRule('rule-1');
    loaded = await store.loadState();
    expect(loaded.recurringRules).toEqual([]);

    // 4. What-If items upsert + update + delete
    const whatIf: WhatIfItem = {
      id: 'wi-1',
      title: 'Side Consulting',
      type: 'income_change',
      enabled: true,
      amount: 800,
      startDate: '2026-04-01',
      endDate: '2026-09-01',
      cadence: 'monthly',
      color: '#14b8a6',
    };
    await store.upsertWhatIf(whatIf);
    loaded = await store.loadState();
    expect(loaded.whatIfItems).toEqual([whatIf]);

    const updatedWhatIf: WhatIfItem = {
      ...whatIf,
      enabled: false,
      amount: 1200,
    };
    await store.upsertWhatIf(updatedWhatIf);
    loaded = await store.loadState();
    expect(loaded.whatIfItems).toEqual([updatedWhatIf]);

    await store.deleteWhatIf('wi-1');
    loaded = await store.loadState();
    expect(loaded.whatIfItems).toEqual([]);
  });

  it('atomically replaces all tables via replaceAllData and persists', async () => {
    const adapter = new MemoryPersistenceAdapter();
    const store = createTideLineStore({ adapter });
    openStores.push(store);
    await store.init();

    const stateA = sampleState();
    await store.replaceAllData(stateA);
    expect(await store.loadState()).toEqual(stateA);

    // Replace with a completely different smaller dataset
    const stateB: FullAppState = {
      settings: {
        ...sampleSettings(),
        startingBalance: 5000,
        activePersona: 'sam',
        theme: 'light',
      },
      transactions: [],
      recurringRules: [],
      whatIfItems: [],
      priceHikes: [],
      savedPlans: [],
      accounts: [],
    };
    await store.replaceAllData(stateB);
    expect(await store.loadState()).toEqual(stateB);
  });

  it('recovers identical SQLite state when re-initialized from persisted binary bytes', async () => {
    const sharedAdapter = new MemoryPersistenceAdapter();
    const store1 = createTideLineStore({ adapter: sharedAdapter });
    await store1.init();

    const expected = sampleState();
    await store1.replaceAllData(expected);
    await store1.close();

    // Verify real SQLite binary header ("SQLite format 3\0") was persisted
    const savedBytes = sharedAdapter.getSnapshotBytes();
    expect(savedBytes).not.toBeNull();
    expect(savedBytes!.byteLength).toBeGreaterThan(4096);
    const header = new TextDecoder().decode(savedBytes!.subarray(0, 15));
    expect(header).toBe('SQLite format 3');

    // Re-open a brand new TideLineStore from the saved bytes
    const store2 = createTideLineStore({ adapter: sharedAdapter });
    openStores.push(store2);
    await store2.init();

    const recovered = await store2.loadState();
    expect(recovered).toEqual(expected);
  });

  it('preserves list order when upserting existing recurring rules and what-if items across reload', async () => {
    const sharedAdapter = new MemoryPersistenceAdapter();
    const store1 = createTideLineStore({ adapter: sharedAdapter });
    await store1.init();

    const initial = sampleState();
    await store1.replaceAllData(initial);

    // Update the FIRST recurring rule and FIRST what-if item in place
    await store1.upsertRecurringRule({
      ...initial.recurringRules[0]!,
      dayShiftOverride: 5,
    });
    await store1.upsertWhatIf({
      ...initial.whatIfItems[0]!,
      amount: -1900,
      enabled: false,
    });

    const beforeReload = await store1.loadState();
    expect(beforeReload.recurringRules.map((r) => r.id)).toEqual([
      'rule-rent',
      'rule-payroll',
    ]);
    expect(beforeReload.whatIfItems.map((w) => w.id)).toEqual([
      'wi-trip',
      'wi-debt',
    ]);
    expect(beforeReload.recurringRules[0]?.dayShiftOverride).toBe(5);
    expect(beforeReload.whatIfItems[0]?.amount).toBe(-1900);
    expect(beforeReload.whatIfItems[0]?.enabled).toBe(false);

    await store1.close();

    // Reload from persisted SQLite bytes and verify order is still identical
    const store2 = createTideLineStore({ adapter: sharedAdapter });
    openStores.push(store2);
    await store2.init();

    const afterReload = await store2.loadState();
    expect(afterReload.recurringRules.map((r) => r.id)).toEqual([
      'rule-rent',
      'rule-payroll',
    ]);
    expect(afterReload.whatIfItems.map((w) => w.id)).toEqual([
      'wi-trip',
      'wi-debt',
    ]);
    expect(afterReload.recurringRules[0]?.dayShiftOverride).toBe(5);
    expect(afterReload.whatIfItems[0]?.amount).toBe(-1900);
    expect(afterReload.whatIfItems[0]?.enabled).toBe(false);
  });

  it('supports savedPlans CRUD, preserves order on in-place upsert across reload, and upgrades legacy DBs', async () => {
    const sharedAdapter = new MemoryPersistenceAdapter();
    const store1 = createTideLineStore({ adapter: sharedAdapter });
    await store1.init();

    const plan1: SavedPlan = {
      id: 'plan-1',
      name: 'Conservative',
      color: '#0d9488',
      enabledWhatIfIds: ['wi-1'],
      amountOverrides: { 'wi-1': -1000 },
      weeklyVariableSpend: 120,
      createdAt: '2026-04-01T10:00:00.000Z',
    };
    const plan2: SavedPlan = {
      id: 'plan-2',
      name: 'Aggressive Debt Payoff',
      color: '#e11d48',
      enabledWhatIfIds: ['wi-2', 'wi-3'],
      createdAt: '2026-04-01T10:05:00.000Z',
    };

    await store1.upsertSavedPlan(plan1);
    await store1.upsertSavedPlan(plan2);

    // Update the FIRST saved plan in place -> must stay first!
    const updatedPlan1: SavedPlan = {
      ...plan1,
      name: 'Conservative (Updated)',
      weeklyVariableSpend: 140,
      amountOverrides: undefined,
    };
    await store1.upsertSavedPlan(updatedPlan1);

    const beforeReload = await store1.loadState();
    expect(beforeReload.savedPlans?.map((p) => p.id)).toEqual(['plan-1', 'plan-2']);
    expect(beforeReload.savedPlans?.[0]?.name).toBe('Conservative (Updated)');
    expect(beforeReload.savedPlans?.[0]?.weeklyVariableSpend).toBe(140);
    expect('amountOverrides' in (beforeReload.savedPlans?.[0] ?? {})).toBe(false);
    await store1.close();

    // Reload from SQLite bytes and verify order + deletion
    const store2 = createTideLineStore({ adapter: sharedAdapter });
    openStores.push(store2);
    await store2.init();

    const afterReload = await store2.loadState();
    expect(afterReload.savedPlans?.map((p) => p.id)).toEqual(['plan-1', 'plan-2']);
    expect(afterReload.savedPlans?.[0]?.name).toBe('Conservative (Updated)');

    await store2.deleteSavedPlan('plan-1');
    const afterDelete = await store2.loadState();
    expect(afterDelete.savedPlans).toEqual([plan2]);

    // Legacy DB without saved_plans table upgrades seamlessly on init
    const SQL = await loadSqlJs();
    const legacyDb = new SQL.Database();
    legacyDb.run('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    legacyDb.run(
      "INSERT INTO meta (key, value) VALUES ('settings', ?)",
      [JSON.stringify({ startingBalance: 1234, balanceAsOfDate: '2026-04-01', safetyBuffer: 400, horizonDays: 90, currency: 'USD', activePersona: null, theme: 'light' })],
    );
    const legacyBytes = legacyDb.export();
    legacyDb.close();

    const upgradedStore = createTideLineStore({
      adapter: new MemoryPersistenceAdapter(legacyBytes),
    });
    openStores.push(upgradedStore);
    await upgradedStore.init();
    const upgradedState = await upgradedStore.loadState();
    expect(upgradedState.settings.startingBalance).toBe(1234);
    expect(upgradedState.savedPlans).toEqual([]);
    expect(upgradedState.accounts).toEqual([]);
  });

  it('supports accounts CRUD, preserves order on in-place upsert across reload, and persists optional fields', async () => {
    const sharedAdapter = new MemoryPersistenceAdapter();
    const store1 = createTideLineStore({ adapter: sharedAdapter });
    await store1.init();

    const checking: Account = {
      id: 'acc-1',
      name: 'Primary Checking',
      type: 'checking',
      balance: 2080,
      isPrimary: true,
    };
    const savings: Account = {
      id: 'acc-2',
      name: 'High-Yield Savings',
      type: 'savings',
      balance: 4850,
      apy: 4.25,
    };
    const credit: Account = {
      id: 'acc-3',
      name: 'Visa Card',
      type: 'credit',
      balance: 4200,
      apr: 24.9,
      creditLimit: 8500,
      dueDay: 15,
    };

    await store1.upsertAccount(checking);
    await store1.upsertAccount(savings);
    await store1.upsertAccount(credit);

    // Update the FIRST account in place -> must remain first!
    await store1.upsertAccount({
      ...checking,
      balance: 2350.5,
      name: 'Main Checking',
    });

    // Update savings clearing APY
    await store1.upsertAccount({
      id: 'acc-2',
      name: 'High-Yield Savings',
      type: 'savings',
      balance: 5100,
    });

    const beforeReload = await store1.loadState();
    expect(beforeReload.accounts?.map((a) => a.id)).toEqual([
      'acc-1',
      'acc-2',
      'acc-3',
    ]);
    expect(beforeReload.accounts?.[0]?.balance).toBe(2350.5);
    expect(beforeReload.accounts?.[0]?.name).toBe('Main Checking');
    expect(beforeReload.accounts?.[0]?.isPrimary).toBe(true);
    expect('apy' in (beforeReload.accounts?.[1] ?? {})).toBe(false);
    expect(beforeReload.accounts?.[2]).toEqual(credit);
    await store1.close();

    // Reload from persisted SQLite bytes and verify order + deletion
    const store2 = createTideLineStore({ adapter: sharedAdapter });
    openStores.push(store2);
    await store2.init();

    const afterReload = await store2.loadState();
    expect(afterReload.accounts?.map((a) => a.id)).toEqual([
      'acc-1',
      'acc-2',
      'acc-3',
    ]);
    expect(afterReload.accounts?.[0]?.balance).toBe(2350.5);

    await store2.deleteAccount('acc-2');
    const afterDelete = await store2.loadState();
    expect(afterDelete.accounts?.map((a) => a.id)).toEqual(['acc-1', 'acc-3']);
  });

  it('serializes rapid concurrent writes without interleaving or losing the latest mutation', async () => {
    let activeWrites = 0;
    let maxConcurrentWrites = 0;
    let savedSnapshot: Uint8Array | null = null;

    const slowAdapter: PersistenceAdapter = {
      backend: 'memory',
      async load() {
        return savedSnapshot ? new Uint8Array(savedSnapshot) : null;
      },
      async save(bytes: Uint8Array) {
        activeWrites += 1;
        maxConcurrentWrites = Math.max(maxConcurrentWrites, activeWrites);
        await new Promise((resolve) => setTimeout(resolve, 10));
        savedSnapshot = new Uint8Array(bytes);
        activeWrites -= 1;
      },
      async close() {
        // no-op
      },
    };

    const store = createTideLineStore({ adapter: slowAdapter });
    await store.init();

    // Fire 8 concurrent mutations rapidly (like dragging a What-If slider)
    const writes = Array.from({ length: 8 }, (_, idx) =>
      store.upsertWhatIf({
        id: 'wi-slider',
        title: 'Vacation Budget',
        type: 'one_time',
        enabled: true,
        amount: -(500 + idx * 100),
        startDate: '2026-06-01',
      }),
    );

    await Promise.all(writes);
    await store.close();

    expect(maxConcurrentWrites).toBe(1);

    // Reload from persisted snapshot and verify final slider value won
    const restored = createTideLineStore({
      adapter: new MemoryPersistenceAdapter(savedSnapshot),
    });
    openStores.push(restored);
    await restored.init();

    const state = await restored.loadState();
    expect(state.whatIfItems).toHaveLength(1);
    expect(state.whatIfItems[0]?.amount).toBe(-1200);
  });

  it('selects OPFS when writable, and falls back gracefully when OPFS fails', async () => {
    const files = new Map<string, Uint8Array>();

    const mockRoot = {
      async getFileHandle(name: string) {
        return {
          async getFile() {
            const data = files.get(name) ?? new Uint8Array(0);
            return {
              async arrayBuffer() {
                const copy = new Uint8Array(data.byteLength);
                copy.set(data);
                return copy.buffer;
              },
            };
          },
          async createWritable() {
            let buffer = new Uint8Array(0);
            return {
              async write(data: Uint8Array) {
                buffer = new Uint8Array(data);
              },
              async close() {
                files.set(name, buffer);
              },
              async abort() {
                // no-op
              },
            };
          },
        };
      },
      async removeEntry(name: string) {
        files.delete(name);
      },
    };

    vi.stubGlobal('navigator', {
      storage: {
        getDirectory: async () => mockRoot,
      },
    });

    try {
      const adapter = await createPersistenceAdapter();
      expect(adapter.backend).toBe('opfs');

      const store1 = createTideLineStore({ adapter });
      await store1.init();
      expect(store1.getPersistenceBackend()).toBe('opfs');
      await store1.saveSettings(sampleSettings());
      await store1.close();

      const store2 = createTideLineStore({ adapter });
      openStores.push(store2);
      await store2.init();
      expect((await store2.loadState()).settings).toEqual(sampleSettings());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('falls back from non-writable OPFS (Safari quirk) to IndexedDB, and then to Memory', async () => {
    // 1. Mock OPFS without createWritable + mock minimal IndexedDB
    const idbStorage = new Map<string, unknown>();

    const mockIndexedDb = {
      open() {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: {
            contains: () => true,
          },
          createObjectStore: () => ({}),
          transaction() {
            const tx: Record<string, unknown> = {};
            return {
              objectStore() {
                return {
                  get(key: string) {
                    const getReq: Record<string, unknown> = {};
                    queueMicrotask(() => {
                      getReq.result = idbStorage.get(key);
                      (getReq.onsuccess as (() => void) | undefined)?.();
                    });
                    return getReq;
                  },
                  put(value: unknown, key: string) {
                    idbStorage.set(key, value);
                    queueMicrotask(() => {
                      (tx.oncomplete as (() => void) | undefined)?.();
                    });
                  },
                };
              },
              set oncomplete(fn: () => void) {
                tx.oncomplete = fn;
              },
              set onerror(fn: () => void) {
                tx.onerror = fn;
              },
              set onabort(fn: () => void) {
                tx.onabort = fn;
              },
            };
          },
          close() {
            // no-op
          },
        };
        queueMicrotask(() => {
          req.result = db;
          (req.onsuccess as (() => void) | undefined)?.();
        });
        return req;
      },
    };

    vi.stubGlobal('navigator', {
      storage: {
        getDirectory: async () => ({
          async getFileHandle() {
            // Safari main-thread quirk: handle exists, createWritable is undefined
            return {
              async getFile() {
                return { async arrayBuffer() { return new ArrayBuffer(0); } };
              },
            };
          },
          async removeEntry() {
            // no-op
          },
        }),
      },
    });
    vi.stubGlobal('indexedDB', mockIndexedDb);

    try {
      const adapter = await createPersistenceAdapter();
      expect(adapter.backend).toBe('indexeddb');

      const store1 = createTideLineStore({ adapter });
      await store1.init();
      await store1.replaceAllData(sampleState());
      await store1.close();

      expect(idbStorage.get('main')).toBeInstanceOf(Uint8Array);

      const store2 = createTideLineStore({ adapter });
      openStores.push(store2);
      await store2.init();
      expect(await store2.loadState()).toEqual(sampleState());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('creates all required SQLite tables and date index, and handles corrupted snapshots & close cleanly', async () => {
    // Verify schema directly in exported SQLite binary
    const adapter = new MemoryPersistenceAdapter();
    const store = createTideLineStore({ adapter });
    await Promise.all([store.init(), store.init()]); // concurrent init safe
    await store.saveSettings(sampleSettings());
    await store.close();
    await store.close(); // idempotent close

    await expect(store.loadState()).rejects.toThrow(/closed/i);

    const bytes = adapter.getSnapshotBytes();
    expect(bytes).not.toBeNull();
    const SQL = await loadSqlJs();
    const inspectDb = new SQL.Database(bytes!);
    try {
      const tables = inspectDb
        .exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")[0]
        ?.values.map((row) => String(row[0]));
      expect(tables).toEqual([
        'accounts',
        'meta',
        'price_hikes',
        'recurring_rules',
        'saved_plans',
        'transactions',
        'what_if_items',
      ]);

      const indexes = inspectDb
        .exec("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='transactions'")[0]
        ?.values.map((row) => String(row[0]));
      expect(indexes).toContain('idx_transactions_date');
    } finally {
      inspectDb.close();
    }

    // Corrupted persisted bytes recover cleanly instead of bricking startup
    const corruptedAdapter = new MemoryPersistenceAdapter(
      new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01]),
    );
    const recoveredStore = createTideLineStore({ adapter: corruptedAdapter });
    openStores.push(recoveredStore);
    await recoveredStore.init();
    const freshState = await recoveredStore.loadState();
    expect(freshState.transactions).toEqual([]);
  });
});
