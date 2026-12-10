import { afterEach, describe, expect, it } from 'vitest';
import type { BackupEnvelope, FullAppState } from '../../src/types/domain';
import {
  BACKUP_APP,
  BACKUP_KDF,
  BACKUP_VERSION,
  createTideLineStore,
  decryptBackupState,
  encryptBackupState,
  MemoryPersistenceAdapter,
  PBKDF2_ITERATIONS,
  type TideLineStore,
} from '../../src/storage';

function buildRichState(): FullAppState {
  return {
    settings: {
      startingBalance: 3120.5,
      balanceAsOfDate: '2026-04-01',
      safetyBuffer: 750,
      horizonDays: 365,
      currency: 'USD',
      activePersona: 'alex',
      theme: 'dark',
      weeklyVariableSpend: 165,
      lastReconciledAt: '2026-04-01',
      lastReconciledVariance: -25.5,
    },
    transactions: [
      {
        id: 'tx-b',
        date: '2026-03-29',
        amount: -19.99,
        rawDescription: 'STREAMING PLUS *MARCH',
        merchant: 'Streaming Plus',
        category: 'Subscriptions',
        accountId: 'checking-main',
        fingerprint: 'fp-stream-mar',
        source: 'import',
      },
      {
        id: 'tx-a',
        date: '2026-03-01',
        amount: -1850,
        rawDescription: 'RENT ACH MARCH',
        merchant: 'City View Apartments',
        category: 'Housing',
        accountId: 'checking-main',
        fingerprint: 'fp-rent-mar',
        source: 'sample',
      },
    ],
    recurringRules: [
      {
        id: 'r-rent',
        merchant: 'City View Apartments',
        category: 'Housing',
        amount: -1850,
        cadence: 'monthly',
        nextDate: '2026-04-01',
        active: true,
        confidence: 0.99,
        isAutoDetected: true,
        dayShiftOverride: 1,
        notes: 'Shifted +1d for demo',
      },
    ],
    whatIfItems: [
      {
        id: 'wi-1',
        title: 'Emergency Vet Bill',
        type: 'one_time',
        enabled: true,
        amount: -650,
        startDate: '2026-04-20',
      },
      {
        id: 'wi-2',
        title: 'Card Payoff',
        type: 'debt_payoff',
        enabled: true,
        amount: 300,
        startDate: '2026-04-15',
        debtBalance: 3500,
        debtApr: 22.9,
        debtMinPayment: 95,
        color: '#f59e0b',
      },
    ],
    priceHikes: [
      {
        id: 'ph-1',
        merchant: 'Streaming Plus',
        previousAmount: 15.99,
        currentAmount: 19.99,
        deltaAmount: 4.0,
        deltaPercent: 25.02,
        detectedDate: '2026-03-29',
        annualizedImpact: 48.0,
      },
    ],
    savedPlans: [
      {
        id: 'sp-1',
        name: 'Plan A: Stay + Trip',
        color: '#0d9488',
        enabledWhatIfIds: ['wi-1'],
        amountOverrides: { 'wi-1': -700 },
        weeklyVariableSpend: 150,
        createdAt: '2026-04-01T12:00:00.000Z',
      },
      {
        id: 'sp-2',
        name: 'Plan B: Debt Focus',
        color: '#e11d48',
        enabledWhatIfIds: ['wi-2'],
        createdAt: '2026-04-01T12:10:00.000Z',
      },
    ],
    accounts: [
      {
        id: 'acc-chk',
        name: 'Primary Checking',
        type: 'checking',
        balance: 3120.5,
        isPrimary: true,
      },
      {
        id: 'acc-sav',
        name: 'Emergency Reserve',
        type: 'savings',
        balance: 6500,
        apy: 4.5,
      },
      {
        id: 'acc-cc',
        name: 'Rewards Visa',
        type: 'credit',
        balance: 3500,
        apr: 22.9,
        creditLimit: 9000,
        dueDay: 18,
      },
    ],
  };
}

describe('Encrypted Backup Engine (PBKDF2-SHA256 + AES-256-GCM)', () => {
  const openStores: TideLineStore[] = [];

  afterEach(async () => {
    while (openStores.length > 0) {
      await openStores.pop()?.close();
    }
  });

  it('exports, JSON-serializes, and imports full state into a fresh SQLite store + persists it', async () => {
    const sourceStore = createTideLineStore();
    openStores.push(sourceStore);
    await sourceStore.init();

    const originalState = buildRichState();
    await sourceStore.replaceAllData(originalState);

    const passphrase = 'correct-horse-battery-staple-2026!';
    const envelope = await sourceStore.exportEncryptedBackup(passphrase);

    expect(envelope.version).toBe(BACKUP_VERSION);
    expect(envelope.app).toBe(BACKUP_APP);
    expect(envelope.kdf).toBe(BACKUP_KDF);
    expect(envelope.iterations).toBe(PBKDF2_ITERATIONS);
    expect(new Date(envelope.createdAt).toString()).not.toBe('Invalid Date');
    expect(envelope.saltB64.length).toBeGreaterThan(10);
    expect(envelope.ivB64.length).toBeGreaterThan(10);
    expect(envelope.ciphertextB64.length).toBeGreaterThan(50);

    // Ensure plaintext secrets are not leaked inside the encrypted envelope
    const serialized = JSON.stringify(envelope);
    expect(serialized).not.toContain('City View Apartments');
    expect(serialized).not.toContain('Streaming Plus');

    // Import into a brand new store backed by a shared persistence adapter
    const targetAdapter = new MemoryPersistenceAdapter();
    const targetStore = createTideLineStore({ adapter: targetAdapter });
    await targetStore.init();

    const restored = await targetStore.importEncryptedBackup(serialized, passphrase);
    expect(restored).toEqual(originalState);
    expect(await targetStore.loadState()).toEqual(originalState);
    await targetStore.close();

    // Confirm restored state was persisted to SQLite bytes
    const reloadedStore = createTideLineStore({ adapter: targetAdapter });
    openStores.push(reloadedStore);
    await reloadedStore.init();
    expect(await reloadedStore.loadState()).toEqual(originalState);
  });

  it('produces unique salt/iv/ciphertext across repeated exports of identical state', async () => {
    const state = buildRichState();
    const env1 = await encryptBackupState(state, 'shared-passphrase');
    const env2 = await encryptBackupState(state, 'shared-passphrase');

    expect(env1.saltB64).not.toBe(env2.saltB64);
    expect(env1.ivB64).not.toBe(env2.ivB64);
    expect(env1.ciphertextB64).not.toBe(env2.ciphertextB64);
  });

  it('rejects empty or whitespace-only passphrase on export and import', async () => {
    const store = createTideLineStore();
    openStores.push(store);
    await store.init();

    await expect(store.exportEncryptedBackup('')).rejects.toThrow(/passphrase/i);
    await expect(store.exportEncryptedBackup('   ')).rejects.toThrow(/passphrase/i);

    const envelope = await store.exportEncryptedBackup('valid-pass');
    await expect(store.importEncryptedBackup(envelope, '')).rejects.toThrow(/passphrase/i);
    await expect(store.importEncryptedBackup(envelope, '   ')).rejects.toThrow(/passphrase/i);
  });

  it('throws clean authentication error on wrong passphrase without mutating store', async () => {
    const store = createTideLineStore();
    openStores.push(store);
    await store.init();

    const initialState = buildRichState();
    await store.replaceAllData(initialState);
    const envelope = await store.exportEncryptedBackup('right-passphrase');

    // Mutate store to confirm failed import does NOT overwrite existing data
    await store.saveSettings({
      ...initialState.settings,
      startingBalance: 9999,
    });

    await expect(
      store.importEncryptedBackup(envelope, 'wrong-passphrase'),
    ).rejects.toThrow('Invalid passphrase or corrupted backup file.');

    expect((await store.loadState()).settings.startingBalance).toBe(9999);
  });

  it('throws clean authentication error when ciphertext or IV is tampered with', async () => {
    const state = buildRichState();
    const envelope = await encryptBackupState(state, 'my-secret-pass');

    // Flip a character inside ciphertextB64
    const chars = envelope.ciphertextB64.split('');
    const mid = Math.floor(chars.length / 2);
    chars[mid] = chars[mid] === 'A' ? 'B' : 'A';
    const tamperedCipher: BackupEnvelope = {
      ...envelope,
      ciphertextB64: chars.join(''),
    };

    await expect(
      decryptBackupState(tamperedCipher, 'my-secret-pass'),
    ).rejects.toThrow('Invalid passphrase or corrupted backup file.');

    // Tamper IV
    const ivChars = envelope.ivB64.split('');
    ivChars[0] = ivChars[0] === 'A' ? 'B' : 'A';
    const tamperedIv: BackupEnvelope = {
      ...envelope,
      ivB64: ivChars.join(''),
    };

    await expect(
      decryptBackupState(tamperedIv, 'my-secret-pass'),
    ).rejects.toThrow('Invalid passphrase or corrupted backup file.');
  });

  it('rejects malformed JSON and invalid envelope schemas cleanly', async () => {
    await expect(
      decryptBackupState('not valid json{{{', 'pass'),
    ).rejects.toThrow(/invalid backup file/i);

    const valid = await encryptBackupState(buildRichState(), 'pass');

    await expect(
      decryptBackupState({ ...valid, app: 'other-app' } as unknown as BackupEnvelope, 'pass'),
    ).rejects.toThrow(/invalid backup file/i);

    await expect(
      decryptBackupState({ ...valid, version: 2 } as unknown as BackupEnvelope, 'pass'),
    ).rejects.toThrow(/invalid backup file/i);

    await expect(
      decryptBackupState({ ...valid, kdf: 'SHA-1' } as unknown as BackupEnvelope, 'pass'),
    ).rejects.toThrow(/invalid backup file/i);

    await expect(
      decryptBackupState({ ...valid, ciphertextB64: '!!!not-base64!!!' }, 'pass'),
    ).rejects.toThrow(/invalid backup file/i);

    await expect(
      decryptBackupState({ ...valid, ivB64: 'AAAA' }, 'pass'),
    ).rejects.toThrow(/invalid backup file/i);
  });

  it('round-trips Unicode content and large payloads (>100KB) without truncation or stack overflow', async () => {
    const base = buildRichState();
    const manyTransactions = Array.from({ length: 650 }, (_, idx) => {
      const day = String((idx % 28) + 1).padStart(2, '0');
      const month = String((idx % 12) + 1).padStart(2, '0');
      return {
        id: `tx-bulk-${idx}`,
        date: `2025-${month}-${day}`,
        amount: -(12.5 + (idx % 50)),
        rawDescription: `POS PURCHASE #${idx} CAFÉ MONTMARTRE 東京旅行 ✈️ €45`,
        merchant: `Café Montmartre ${idx}`,
        category: 'Dining',
        accountId: 'checking-main',
        fingerprint: `fp-bulk-${idx}`,
        source: 'import' as const,
      };
    });

    const largeState: FullAppState = {
      ...base,
      transactions: manyTransactions,
    };

    expect(JSON.stringify(largeState).length).toBeGreaterThan(100_000);

    const envelope = await encryptBackupState(largeState, 'unicode-🔑-passphrase');
    const decrypted = await decryptBackupState(JSON.stringify(envelope), 'unicode-🔑-passphrase');

    expect(decrypted.transactions).toHaveLength(650);
    expect(decrypted.transactions[0]?.merchant).toBe('Café Montmartre 0');
    expect(decrypted.transactions[0]?.rawDescription).toContain('東京旅行 ✈️ €45');
  });

  it('imports legacy v1 encrypted backups that omit savedPlans and optional settings fields', async () => {
    const rich = buildRichState();
    const legacyState: FullAppState = {
      settings: {
        startingBalance: 1800,
        balanceAsOfDate: '2026-03-01',
        safetyBuffer: 500,
        horizonDays: 90,
        currency: 'USD',
        activePersona: null,
        theme: 'light',
      },
      transactions: rich.transactions,
      recurringRules: rich.recurringRules,
      whatIfItems: rich.whatIfItems,
      priceHikes: rich.priceHikes,
    };

    const envelope = await encryptBackupState(legacyState, 'legacy-passphrase');
    const store = createTideLineStore();
    openStores.push(store);
    await store.init();

    const restored = await store.importEncryptedBackup(JSON.stringify(envelope), 'legacy-passphrase');
    expect(restored.settings).toEqual(legacyState.settings);
    expect(restored.transactions).toEqual(legacyState.transactions);
    expect(restored.savedPlans).toEqual([]);
    expect(restored.accounts).toEqual([]);
  });
});
