/**
 * Placeholder stub for `src/storage/index.ts`.
 * Will be replaced by the `storage` worker with the full sql.js SQLite store,
 * OPFS / IndexedDB persistence, and PBKDF2 + AES-GCM encrypted backup engine.
 */

import type {
  AppSettings,
  BackupEnvelope,
  FullAppState,
  ImportedTransactionDraft,
  RecurringRule,
  Transaction,
  WhatIfItem,
} from '../types/domain';
import type {
  AddTransactionsResult,
  PersistenceBackend,
  TideLineStoreApi,
} from '../types/contracts';

const DEFAULT_SETTINGS: AppSettings = {
  startingBalance: 0,
  balanceAsOfDate: new Date().toISOString().slice(0, 10),
  safetyBuffer: 500,
  horizonDays: 90,
  currency: 'USD',
  activePersona: null,
  theme: 'light',
};

export class TideLineStore implements TideLineStoreApi {
  private state: FullAppState = {
    settings: { ...DEFAULT_SETTINGS },
    transactions: [],
    recurringRules: [],
    whatIfItems: [],
    priceHikes: [],
  };

  async init(): Promise<void> {
    // Stub no-op
  }

  async loadState(): Promise<FullAppState> {
    return structuredClone(this.state);
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    this.state.settings = { ...settings };
  }

  async addTransactions(
    transactions: ReadonlyArray<ImportedTransactionDraft | Transaction>,
    accountId = 'checking-main',
  ): Promise<AddTransactionsResult> {
    const existing = new Set(this.state.transactions.map((t) => t.fingerprint));
    const inserted: Transaction[] = [];
    let skippedDuplicates = 0;

    for (const item of transactions) {
      if (existing.has(item.fingerprint)) {
        skippedDuplicates += 1;
        continue;
      }
      existing.add(item.fingerprint);
      const tx: Transaction = {
        ...item,
        id: 'id' in item && item.id ? item.id : crypto.randomUUID(),
        accountId: 'accountId' in item && item.accountId ? item.accountId : accountId,
      };
      this.state.transactions.push(tx);
      inserted.push(tx);
    }

    return {
      inserted: inserted.length,
      skippedDuplicates,
      transactions: inserted,
    };
  }

  async replaceAllData(state: FullAppState): Promise<void> {
    this.state = structuredClone(state);
  }

  async upsertRecurringRule(rule: RecurringRule): Promise<void> {
    const idx = this.state.recurringRules.findIndex((r) => r.id === rule.id);
    if (idx >= 0) {
      this.state.recurringRules[idx] = { ...rule };
    } else {
      this.state.recurringRules.push({ ...rule });
    }
  }

  async deleteRecurringRule(id: string): Promise<void> {
    this.state.recurringRules = this.state.recurringRules.filter((r) => r.id !== id);
  }

  async upsertWhatIf(item: WhatIfItem): Promise<void> {
    const idx = this.state.whatIfItems.findIndex((w) => w.id === item.id);
    if (idx >= 0) {
      this.state.whatIfItems[idx] = { ...item };
    } else {
      this.state.whatIfItems.push({ ...item });
    }
  }

  async deleteWhatIf(id: string): Promise<void> {
    this.state.whatIfItems = this.state.whatIfItems.filter((w) => w.id !== id);
  }

  async exportEncryptedBackup(_passphrase: string): Promise<BackupEnvelope> {
    throw new Error('Encrypted backup is not implemented in storage stub.');
  }

  async importEncryptedBackup(
    _envelope: BackupEnvelope | string,
    _passphrase: string,
  ): Promise<FullAppState> {
    throw new Error('Encrypted backup import is not implemented in storage stub.');
  }

  getPersistenceBackend(): PersistenceBackend {
    return 'memory';
  }

  async close(): Promise<void> {
    // Stub no-op
  }
}

export function createTideLineStore(): TideLineStore {
  return new TideLineStore();
}
