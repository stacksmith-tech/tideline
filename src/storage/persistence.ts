/**
 * Local binary persistence layer for SQLite-WASM snapshots (`Uint8Array`).
 *
 * Automatic backend selection priority:
 * 1. OPFS (`opfs`) — Origin Private File System via `navigator.storage.getDirectory()`.
 * 2. IndexedDB (`indexeddb`) — `tideline-db` / `snapshots` object store / key `main`.
 * 3. In-Memory (`memory`) — Fallback for Node/Vitest or restricted private modes.
 */

import type { PersistenceBackend } from '../types/contracts';

const OPFS_FILE_NAME = 'tideline.sqlite';
const OPFS_PROBE_FILE_NAME = '.tideline-write-probe';

const IDB_DB_NAME = 'tideline-db';
const IDB_STORE_NAME = 'snapshots';
const IDB_KEY = 'main';
const IDB_VERSION = 1;

export interface PersistenceAdapter {
  readonly backend: PersistenceBackend;
  load(): Promise<Uint8Array | null>;
  save(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

function cloneToExactUint8Array(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

/* -------------------------------------------------------------------------- */
/*  OPFS Adapter                                                              */
/* -------------------------------------------------------------------------- */

interface WritableFileStreamLike {
  write(data: BufferSource): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}

interface FileHandleLike {
  getFile(): Promise<File>;
  createWritable?: () => Promise<WritableFileStreamLike>;
}

interface DirectoryHandleLike {
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileHandleLike>;
  removeEntry?(name: string): Promise<void>;
}

class OpfsPersistenceAdapter implements PersistenceAdapter {
  readonly backend: PersistenceBackend = 'opfs';
  private readonly root: DirectoryHandleLike;

  constructor(root: DirectoryHandleLike) {
    this.root = root;
  }

  async load(): Promise<Uint8Array | null> {
    try {
      const handle = await this.root.getFileHandle(OPFS_FILE_NAME, {
        create: false,
      });
      const file = await handle.getFile();
      const buffer = await file.arrayBuffer();
      if (buffer.byteLength === 0) {
        return null;
      }
      return new Uint8Array(buffer);
    } catch (error) {
      if (isNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  }

  async save(bytes: Uint8Array): Promise<void> {
    const handle = await this.root.getFileHandle(OPFS_FILE_NAME, {
      create: true,
    });
    if (typeof handle.createWritable !== 'function') {
      throw new Error('OPFS FileSystemFileHandle.createWritable is unavailable.');
    }
    const writable = await handle.createWritable();
    try {
      await writable.write(cloneToExactUint8Array(bytes));
      await writable.close();
    } catch (error) {
      try {
        await writable.abort?.();
      } catch {
        // Ignore abort cleanup error.
      }
      throw error;
    }
  }

  async close(): Promise<void> {
    // Nothing to release for OPFS directory handle.
  }
}

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: string }).name === 'NotFoundError'
  );
}

async function tryCreateOpfsAdapter(): Promise<OpfsPersistenceAdapter | null> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.storage?.getDirectory !== 'function'
  ) {
    return null;
  }

  try {
    const root = (await navigator.storage.getDirectory()) as unknown as DirectoryHandleLike;
    // Probe writability on a temporary file so we never touch existing user data
    // and properly detect Safari / private-mode browsers lacking `createWritable()`.
    const probeHandle = await root.getFileHandle(OPFS_PROBE_FILE_NAME, {
      create: true,
    });
    if (typeof probeHandle.createWritable !== 'function') {
      try {
        await root.removeEntry?.(OPFS_PROBE_FILE_NAME);
      } catch {
        // Ignore cleanup failure.
      }
      return null;
    }

    const writable = await probeHandle.createWritable();
    await writable.write(new Uint8Array([1]));
    await writable.close();

    try {
      await root.removeEntry?.(OPFS_PROBE_FILE_NAME);
    } catch {
      // Probe removal is best-effort.
    }

    return new OpfsPersistenceAdapter(root);
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*  IndexedDB Adapter                                                         */
/* -------------------------------------------------------------------------- */

function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_DB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.createObjectStore(IDB_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open IndexedDB database.'));
    request.onblocked = () =>
      reject(new Error('IndexedDB database upgrade was blocked.'));
  });
}

class IndexedDbPersistenceAdapter implements PersistenceAdapter {
  readonly backend: PersistenceBackend = 'indexeddb';
  private db: IDBDatabase | null;

  constructor(db: IDBDatabase) {
    this.db = db;
  }

  private async getDb(): Promise<IDBDatabase> {
    if (!this.db) {
      this.db = await openIndexedDb();
    }
    return this.db;
  }

  async load(): Promise<Uint8Array | null> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const store = tx.objectStore(IDB_STORE_NAME);
      const req = store.get(IDB_KEY);

      req.onsuccess = () => {
        const value: unknown = req.result;
        if (value == null) {
          resolve(null);
        } else if (value instanceof Uint8Array) {
          resolve(value.byteLength > 0 ? new Uint8Array(value) : null);
        } else if (value instanceof ArrayBuffer) {
          resolve(value.byteLength > 0 ? new Uint8Array(value) : null);
        } else {
          resolve(null);
        }
      };
      req.onerror = () =>
        reject(req.error ?? new Error('Failed to read snapshot from IndexedDB.'));
    });
  }

  async save(bytes: Uint8Array): Promise<void> {
    const db = await this.getDb();
    const copy = cloneToExactUint8Array(bytes);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      store.put(copy, IDB_KEY);

      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed to save snapshot to IndexedDB.'));
      tx.onabort = () =>
        reject(tx.error ?? new Error('IndexedDB save transaction aborted.'));
    });
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

async function tryCreateIndexedDbAdapter(): Promise<IndexedDbPersistenceAdapter | null> {
  if (typeof indexedDB === 'undefined' || indexedDB === null) {
    return null;
  }

  try {
    const db = await openIndexedDb();
    return new IndexedDbPersistenceAdapter(db);
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*  In-Memory Adapter                                                         */
/* -------------------------------------------------------------------------- */

export class MemoryPersistenceAdapter implements PersistenceAdapter {
  readonly backend: PersistenceBackend = 'memory';
  private snapshot: Uint8Array | null;

  constructor(initialBytes?: Uint8Array | null) {
    this.snapshot = initialBytes ? cloneToExactUint8Array(initialBytes) : null;
  }

  async load(): Promise<Uint8Array | null> {
    return this.snapshot ? cloneToExactUint8Array(this.snapshot) : null;
  }

  async save(bytes: Uint8Array): Promise<void> {
    this.snapshot = cloneToExactUint8Array(bytes);
  }

  async close(): Promise<void> {
    // Keep snapshot in memory so tests or re-opened stores using the same adapter can reload it.
  }

  getSnapshotBytes(): Uint8Array | null {
    return this.snapshot ? cloneToExactUint8Array(this.snapshot) : null;
  }
}

/**
 * Selects the strongest available local persistence backend (`opfs` -> `indexeddb` -> `memory`).
 */
export async function createPersistenceAdapter(): Promise<PersistenceAdapter> {
  const opfs = await tryCreateOpfsAdapter();
  if (opfs) {
    return opfs;
  }

  const idb = await tryCreateIndexedDbAdapter();
  if (idb) {
    return idb;
  }

  return new MemoryPersistenceAdapter();
}
