/**
 * Public entry point for TideLine's local-first persistence & encrypted backup module.
 */

export {
  createDefaultSettings,
  createTideLineStore,
  TideLineStore,
  type TideLineStoreOptions,
} from './store';

export {
  createPersistenceAdapter,
  MemoryPersistenceAdapter,
  type PersistenceAdapter,
} from './persistence';

export {
  BACKUP_APP,
  BACKUP_KDF,
  BACKUP_VERSION,
  decryptBackupState,
  encryptBackupState,
  PBKDF2_ITERATIONS,
  validateBackupEnvelope,
  validateFullAppState,
} from './crypto';

export { ensureSchema, loadSqlJs, SCHEMA_VERSION } from './sqlite';
