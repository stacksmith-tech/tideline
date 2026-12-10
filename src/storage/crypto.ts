/**
 * AES-256-GCM encrypted single-file backup engine using Web Crypto API
 * (`globalThis.crypto.subtle`), compatible with modern browsers and Node 22+.
 *
 * Key derivation: PBKDF2-SHA256 with 210,000 iterations and a random 16-byte salt.
 * Cipher: AES-256-GCM with a random 12-byte IV.
 */

import type {
  Account,
  AccountType,
  AppSettings,
  BackupEnvelope,
  Cadence,
  FullAppState,
  HorizonDays,
  PriceHikeAlert,
  RecurringRule,
  SavedPlan,
  ThemeMode,
  Transaction,
  TransactionSource,
  WhatIfItem,
  WhatIfType,
} from '../types/domain';

export const BACKUP_VERSION = 1 as const;
export const BACKUP_APP = 'tideline' as const;
export const BACKUP_KDF = 'PBKDF2-SHA256' as const;
export const PBKDF2_ITERATIONS = 210_000;
const SALT_BYTE_LENGTH = 16;
const IV_BYTE_LENGTH = 12;
const AES_GCM_TAG_BYTES = 16;
const MIN_ITERATIONS = 10_000;
const MAX_ITERATIONS = 10_000_000;

const VALID_HORIZONS = new Set<HorizonDays>([90, 180, 365]);
const VALID_THEMES = new Set<ThemeMode>(['light', 'dark']);
const VALID_TX_SOURCES = new Set<TransactionSource>(['import', 'manual', 'sample']);
const VALID_CADENCES = new Set<Cadence>([
  'weekly',
  'biweekly',
  'semimonthly',
  'monthly',
  'quarterly',
  'annual',
]);
const VALID_WHAT_IF_TYPES = new Set<WhatIfType>([
  'one_time',
  'recurring',
  'debt_payoff',
  'income_change',
]);
const VALID_ACCOUNT_TYPES = new Set<AccountType>([
  'checking',
  'savings',
  'credit',
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

function getWebCrypto(): Crypto {
  const webCrypto = globalThis.crypto;
  if (!webCrypto || !webCrypto.subtle || typeof webCrypto.getRandomValues !== 'function') {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this environment.');
  }
  return webCrypto;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let chunk = '';
    for (let j = 0; j < slice.length; j += 1) {
      chunk += String.fromCharCode(slice[j]!);
    }
    parts.push(chunk);
  }
  return btoa(parts.join(''));
}

export function base64ToBytes(b64: string, fieldName: string): Uint8Array<ArrayBuffer> {
  if (typeof b64 !== 'string' || b64.length === 0) {
    throw new Error(`Invalid backup file: missing ${fieldName}.`);
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) {
    throw new Error(`Invalid backup file: malformed base64 in ${fieldName}.`);
  }

  let binary: string;
  try {
    binary = atob(b64);
  } catch {
    throw new Error(`Invalid backup file: could not decode ${fieldName}.`);
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  const { subtle } = getWebCrypto();
  const keyMaterial = await subtle.importKey(
    'raw',
    toArrayBuffer(textEncoder.encode(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    [usage],
  );
}

/**
 * Encrypts a `FullAppState` snapshot into a `BackupEnvelope` using PBKDF2-SHA256 + AES-256-GCM.
 */
export async function encryptBackupState(
  state: FullAppState,
  passphrase: string,
): Promise<BackupEnvelope> {
  if (typeof passphrase !== 'string' || passphrase.trim().length === 0) {
    throw new Error('Passphrase is required to encrypt backup.');
  }

  const webCrypto = getWebCrypto();
  const salt = new Uint8Array(SALT_BYTE_LENGTH);
  const iv = new Uint8Array(IV_BYTE_LENGTH);
  webCrypto.getRandomValues(salt);
  webCrypto.getRandomValues(iv);

  const aesKey = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS, 'encrypt');
  const plaintext = textEncoder.encode(JSON.stringify(state));

  const ciphertextBuffer = await webCrypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(plaintext),
  );

  return {
    version: BACKUP_VERSION,
    app: BACKUP_APP,
    createdAt: new Date().toISOString(),
    kdf: BACKUP_KDF,
    iterations: PBKDF2_ITERATIONS,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(ciphertextBuffer)),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function validateBackupEnvelope(input: BackupEnvelope | string): {
  envelope: BackupEnvelope;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  ciphertext: Uint8Array<ArrayBuffer>;
} {
  let raw: unknown = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch {
      throw new Error('Invalid backup file: could not parse JSON.');
    }
  }

  if (!isPlainObject(raw)) {
    throw new Error('Invalid backup file: expected a JSON object envelope.');
  }

  if (raw.app !== BACKUP_APP) {
    throw new Error('Invalid backup file: unrecognized application identifier.');
  }

  if (raw.version !== BACKUP_VERSION) {
    throw new Error(`Invalid backup file: unsupported backup version (${String(raw.version)}).`);
  }

  if (raw.kdf !== BACKUP_KDF) {
    throw new Error(`Invalid backup file: unsupported KDF (${String(raw.kdf)}).`);
  }

  if (
    typeof raw.iterations !== 'number' ||
    !Number.isInteger(raw.iterations) ||
    raw.iterations < MIN_ITERATIONS ||
    raw.iterations > MAX_ITERATIONS
  ) {
    throw new Error('Invalid backup file: invalid KDF iteration count.');
  }

  if (typeof raw.createdAt !== 'string' || raw.createdAt.length === 0) {
    throw new Error('Invalid backup file: missing createdAt timestamp.');
  }

  const salt = base64ToBytes(raw.saltB64 as string, 'saltB64');
  const iv = base64ToBytes(raw.ivB64 as string, 'ivB64');
  const ciphertext = base64ToBytes(raw.ciphertextB64 as string, 'ciphertextB64');

  if (salt.byteLength < 8) {
    throw new Error('Invalid backup file: salt length is too short.');
  }
  if (iv.byteLength !== IV_BYTE_LENGTH) {
    throw new Error('Invalid backup file: invalid AES-GCM IV length.');
  }
  if (ciphertext.byteLength <= AES_GCM_TAG_BYTES) {
    throw new Error('Invalid backup file: ciphertext is empty or truncated.');
  }

  const envelope: BackupEnvelope = {
    version: BACKUP_VERSION,
    app: BACKUP_APP,
    createdAt: raw.createdAt,
    kdf: BACKUP_KDF,
    iterations: raw.iterations,
    saltB64: raw.saltB64 as string,
    ivB64: raw.ivB64 as string,
    ciphertextB64: raw.ciphertextB64 as string,
  };

  return { envelope, salt, iv, ciphertext };
}

function validateSettings(raw: unknown): AppSettings {
  if (!isPlainObject(raw)) {
    throw new Error('Invalid backup payload: missing settings.');
  }
  if (
    !isFiniteNumber(raw.startingBalance) ||
    !isNonEmptyString(raw.balanceAsOfDate) ||
    !isFiniteNumber(raw.safetyBuffer) ||
    !VALID_HORIZONS.has(raw.horizonDays as HorizonDays) ||
    !isNonEmptyString(raw.currency) ||
    (raw.activePersona !== null && typeof raw.activePersona !== 'string') ||
    !VALID_THEMES.has(raw.theme as ThemeMode) ||
    (raw.weeklyVariableSpend !== undefined && !isFiniteNumber(raw.weeklyVariableSpend)) ||
    (raw.lastReconciledAt !== undefined && !isNonEmptyString(raw.lastReconciledAt)) ||
    (raw.lastReconciledVariance !== undefined && !isFiniteNumber(raw.lastReconciledVariance))
  ) {
    throw new Error('Invalid backup payload: malformed settings.');
  }

  const settings: AppSettings = {
    startingBalance: raw.startingBalance,
    balanceAsOfDate: raw.balanceAsOfDate,
    safetyBuffer: raw.safetyBuffer,
    horizonDays: raw.horizonDays as HorizonDays,
    currency: raw.currency,
    activePersona: raw.activePersona,
    theme: raw.theme as ThemeMode,
  };
  if (raw.weeklyVariableSpend !== undefined) {
    settings.weeklyVariableSpend = raw.weeklyVariableSpend;
  }
  if (raw.lastReconciledAt !== undefined) {
    settings.lastReconciledAt = raw.lastReconciledAt;
  }
  if (raw.lastReconciledVariance !== undefined) {
    settings.lastReconciledVariance = raw.lastReconciledVariance;
  }
  return settings;
}

function validateTransactions(raw: unknown): Transaction[] {
  if (!Array.isArray(raw)) {
    throw new Error('Invalid backup payload: transactions must be an array.');
  }
  return raw.map((item, idx) => {
    if (
      !isPlainObject(item) ||
      !isNonEmptyString(item.id) ||
      !isNonEmptyString(item.date) ||
      !isFiniteNumber(item.amount) ||
      typeof item.rawDescription !== 'string' ||
      typeof item.merchant !== 'string' ||
      typeof item.category !== 'string' ||
      typeof item.accountId !== 'string' ||
      !isNonEmptyString(item.fingerprint) ||
      !VALID_TX_SOURCES.has(item.source as TransactionSource)
    ) {
      throw new Error(`Invalid backup payload: malformed transaction at index ${idx}.`);
    }
    return {
      id: item.id,
      date: item.date,
      amount: item.amount,
      rawDescription: item.rawDescription,
      merchant: item.merchant,
      category: item.category,
      accountId: item.accountId,
      fingerprint: item.fingerprint,
      source: item.source as TransactionSource,
    };
  });
}

function validateRecurringRules(raw: unknown): RecurringRule[] {
  if (!Array.isArray(raw)) {
    throw new Error('Invalid backup payload: recurringRules must be an array.');
  }
  return raw.map((item, idx) => {
    if (
      !isPlainObject(item) ||
      !isNonEmptyString(item.id) ||
      typeof item.merchant !== 'string' ||
      typeof item.category !== 'string' ||
      !isFiniteNumber(item.amount) ||
      !VALID_CADENCES.has(item.cadence as Cadence) ||
      !isNonEmptyString(item.nextDate) ||
      typeof item.active !== 'boolean' ||
      !isFiniteNumber(item.confidence) ||
      typeof item.isAutoDetected !== 'boolean' ||
      (item.dayShiftOverride !== undefined && !isFiniteNumber(item.dayShiftOverride)) ||
      (item.notes !== undefined && typeof item.notes !== 'string')
    ) {
      throw new Error(`Invalid backup payload: malformed recurring rule at index ${idx}.`);
    }

    const rule: RecurringRule = {
      id: item.id,
      merchant: item.merchant,
      category: item.category,
      amount: item.amount,
      cadence: item.cadence as Cadence,
      nextDate: item.nextDate,
      active: item.active,
      confidence: item.confidence,
      isAutoDetected: item.isAutoDetected,
      dayShiftOverride: item.dayShiftOverride ?? 0,
    };
    if (item.notes !== undefined) {
      rule.notes = item.notes;
    }
    return rule;
  });
}

function validateWhatIfItems(raw: unknown): WhatIfItem[] {
  if (!Array.isArray(raw)) {
    throw new Error('Invalid backup payload: whatIfItems must be an array.');
  }
  return raw.map((item, idx) => {
    if (
      !isPlainObject(item) ||
      !isNonEmptyString(item.id) ||
      typeof item.title !== 'string' ||
      !VALID_WHAT_IF_TYPES.has(item.type as WhatIfType) ||
      typeof item.enabled !== 'boolean' ||
      !isFiniteNumber(item.amount) ||
      !isNonEmptyString(item.startDate) ||
      (item.endDate !== undefined && typeof item.endDate !== 'string') ||
      (item.cadence !== undefined && !VALID_CADENCES.has(item.cadence as Cadence)) ||
      (item.debtBalance !== undefined && !isFiniteNumber(item.debtBalance)) ||
      (item.debtApr !== undefined && !isFiniteNumber(item.debtApr)) ||
      (item.debtMinPayment !== undefined && !isFiniteNumber(item.debtMinPayment)) ||
      (item.color !== undefined && typeof item.color !== 'string')
    ) {
      throw new Error(`Invalid backup payload: malformed what-if item at index ${idx}.`);
    }

    const whatIf: WhatIfItem = {
      id: item.id,
      title: item.title,
      type: item.type as WhatIfType,
      enabled: item.enabled,
      amount: item.amount,
      startDate: item.startDate,
    };
    if (item.endDate !== undefined) whatIf.endDate = item.endDate;
    if (item.cadence !== undefined) whatIf.cadence = item.cadence as Cadence;
    if (item.debtBalance !== undefined) whatIf.debtBalance = item.debtBalance;
    if (item.debtApr !== undefined) whatIf.debtApr = item.debtApr;
    if (item.debtMinPayment !== undefined) whatIf.debtMinPayment = item.debtMinPayment;
    if (item.color !== undefined) whatIf.color = item.color;
    return whatIf;
  });
}

function validatePriceHikes(raw: unknown): PriceHikeAlert[] {
  if (!Array.isArray(raw)) {
    throw new Error('Invalid backup payload: priceHikes must be an array.');
  }
  return raw.map((item, idx) => {
    if (
      !isPlainObject(item) ||
      !isNonEmptyString(item.id) ||
      typeof item.merchant !== 'string' ||
      !isFiniteNumber(item.previousAmount) ||
      !isFiniteNumber(item.currentAmount) ||
      !isFiniteNumber(item.deltaAmount) ||
      !isFiniteNumber(item.deltaPercent) ||
      !isNonEmptyString(item.detectedDate) ||
      !isFiniteNumber(item.annualizedImpact)
    ) {
      throw new Error(`Invalid backup payload: malformed price hike at index ${idx}.`);
    }

    return {
      id: item.id,
      merchant: item.merchant,
      previousAmount: item.previousAmount,
      currentAmount: item.currentAmount,
      deltaAmount: item.deltaAmount,
      deltaPercent: item.deltaPercent,
      detectedDate: item.detectedDate,
      annualizedImpact: item.annualizedImpact,
    };
  });
}

function validateSavedPlans(raw: unknown): SavedPlan[] {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new Error('Invalid backup payload: savedPlans must be an array.');
  }
  return raw.map((item, idx) => {
    if (
      !isPlainObject(item) ||
      !isNonEmptyString(item.id) ||
      typeof item.name !== 'string' ||
      !isNonEmptyString(item.color) ||
      !Array.isArray(item.enabledWhatIfIds) ||
      !item.enabledWhatIfIds.every((id) => typeof id === 'string') ||
      !isNonEmptyString(item.createdAt) ||
      (item.weeklyVariableSpend !== undefined && !isFiniteNumber(item.weeklyVariableSpend)) ||
      (item.amountOverrides !== undefined && !isPlainObject(item.amountOverrides))
    ) {
      throw new Error(`Invalid backup payload: malformed saved plan at index ${idx}.`);
    }

    const plan: SavedPlan = {
      id: item.id,
      name: item.name,
      color: item.color,
      enabledWhatIfIds: [...item.enabledWhatIfIds],
      createdAt: item.createdAt,
    };

    if (item.amountOverrides !== undefined) {
      const overrides: Record<string, number> = {};
      for (const [key, value] of Object.entries(item.amountOverrides)) {
        if (!isFiniteNumber(value)) {
          throw new Error(
            `Invalid backup payload: malformed amountOverrides value for saved plan at index ${idx}.`,
          );
        }
        overrides[key] = value;
      }
      plan.amountOverrides = overrides;
    }

    if (item.weeklyVariableSpend !== undefined) {
      plan.weeklyVariableSpend = item.weeklyVariableSpend;
    }

    return plan;
  });
}

function validateAccounts(raw: unknown): Account[] {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new Error('Invalid backup payload: accounts must be an array.');
  }
  return raw.map((item, idx) => {
    if (
      !isPlainObject(item) ||
      !isNonEmptyString(item.id) ||
      typeof item.name !== 'string' ||
      !VALID_ACCOUNT_TYPES.has(item.type as AccountType) ||
      !isFiniteNumber(item.balance) ||
      (item.apy !== undefined && !isFiniteNumber(item.apy)) ||
      (item.apr !== undefined && !isFiniteNumber(item.apr)) ||
      (item.creditLimit !== undefined && !isFiniteNumber(item.creditLimit)) ||
      (item.dueDay !== undefined &&
        (!isFiniteNumber(item.dueDay) || !Number.isInteger(item.dueDay))) ||
      (item.isPrimary !== undefined && typeof item.isPrimary !== 'boolean')
    ) {
      throw new Error(`Invalid backup payload: malformed account at index ${idx}.`);
    }

    const account: Account = {
      id: item.id,
      name: item.name,
      type: item.type as AccountType,
      balance: item.balance,
    };
    if (item.apy !== undefined) account.apy = item.apy;
    if (item.apr !== undefined) account.apr = item.apr;
    if (item.creditLimit !== undefined) account.creditLimit = item.creditLimit;
    if (item.dueDay !== undefined) account.dueDay = item.dueDay;
    if (item.isPrimary) account.isPrimary = true;
    return account;
  });
}

export function validateFullAppState(raw: unknown): FullAppState {
  if (!isPlainObject(raw)) {
    throw new Error('Invalid backup payload: expected a FullAppState object.');
  }
  return {
    settings: validateSettings(raw.settings),
    transactions: validateTransactions(raw.transactions),
    recurringRules: validateRecurringRules(raw.recurringRules),
    whatIfItems: validateWhatIfItems(raw.whatIfItems),
    priceHikes: validatePriceHikes(raw.priceHikes),
    savedPlans: validateSavedPlans(raw.savedPlans),
    accounts: validateAccounts(raw.accounts),
  };
}

/**
 * Validates and decrypts a `BackupEnvelope` (or raw JSON string) into a verified `FullAppState`.
 */
export async function decryptBackupState(
  envelopeOrJson: BackupEnvelope | string,
  passphrase: string,
): Promise<FullAppState> {
  if (typeof passphrase !== 'string' || passphrase.trim().length === 0) {
    throw new Error('Passphrase is required to decrypt backup.');
  }

  const { envelope, salt, iv, ciphertext } = validateBackupEnvelope(envelopeOrJson);
  const { subtle } = getWebCrypto();
  const aesKey = await deriveAesKey(passphrase, salt, envelope.iterations, 'decrypt');

  let plainBuffer: ArrayBuffer;
  try {
    plainBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      aesKey,
      toArrayBuffer(ciphertext),
    );
  } catch {
    throw new Error('Invalid passphrase or corrupted backup file.');
  }

  let parsed: unknown;
  try {
    const json = textDecoder.decode(new Uint8Array(plainBuffer));
    parsed = JSON.parse(json);
  } catch {
    throw new Error('Invalid passphrase or corrupted backup file.');
  }

  return validateFullAppState(parsed);
}
