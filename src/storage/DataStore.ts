/**
 * DataStore — the only persistence interface the app uses.
 *
 * Shaped like Firestore on purpose: collections of documents keyed by id,
 * all-or-nothing transactions, and live subscriptions. The MVP implementation
 * is `localStorageStore`; a `firestoreStore` will implement the same contract later.
 */

export type Unsubscribe = () => void;

export interface StoredDoc {
  id: string;
}

export interface Transaction {
  get<T extends StoredDoc>(collection: CollectionName, id: string): T | null;
  list<T extends StoredDoc>(collection: CollectionName): T[];
  set<T extends StoredDoc>(collection: CollectionName, doc: T): void;
  update<T extends StoredDoc>(collection: CollectionName, id: string, patch: Partial<T>): void;
  remove(collection: CollectionName, id: string): void;
}

export interface StorageUsage {
  provider: 'local' | 'firebase';
  documentCount: number;
  usedBytes: number;
  quotaBytes: number;
  ratio: number;
  byCollection: Record<string, number>;
}

export interface BackupFile {
  app: 'natureloop';
  schemaVersion: number;
  exportedAt: string;
  collections: Partial<Record<CollectionName, Record<string, unknown>>>;
}

export interface DataStore {
  get<T extends StoredDoc>(collection: CollectionName, id: string): Promise<T | null>;
  list<T extends StoredDoc>(collection: CollectionName): Promise<T[]>;
  /** Synchronous snapshot used by subscriptions and React hooks for the first render. */
  peek<T extends StoredDoc>(collection: CollectionName): T[];
  set<T extends StoredDoc>(collection: CollectionName, doc: T): Promise<void>;
  update<T extends StoredDoc>(collection: CollectionName, id: string, patch: Partial<T>): Promise<void>;
  remove(collection: CollectionName, id: string): Promise<void>;
  runTransaction<R>(fn: (tx: Transaction) => R | Promise<R>): Promise<R>;
  subscribe<T extends StoredDoc>(collection: CollectionName, cb: (docs: T[]) => void): Unsubscribe;
  exportBackup(): Promise<BackupFile>;
  importBackup(backup: BackupFile): Promise<void>;
  clearAll(): Promise<void>;
  usage(): StorageUsage;
  /** Which backend this is; some features (clear all, storage quota) only apply to local storage. */
  readonly provider: 'local' | 'firebase';
  /** Tells the store who is signed in (it loads only the data that user may see). */
  setSessionUser(uid: string | null): void;
  /** Resolves once data for the given signed-in user (or the current state) has loaded. */
  whenReady(uid?: string | null): Promise<void>;
  /** Problems found while reading stored data (e.g. quarantined records). */
  notices(): string[];
}

export const COLLECTIONS = [
  'users',
  'sessions',
  'authAttempts',
  'sites',
  'parcels',
  'speciesRecords',
  'baselineSurveys',
  'year0Baselines',
  'feasibility',
  'regulatory',
  'monitoringSurveys',
  'metricRuns',
  'instruments',
  'schedules',
  'dataLoop',
  'reports',
  'auditLog',
  'engineConfig',
  'loopAdjustments',
  'csvImports',
  'appMeta',
] as const;

export type CollectionName = (typeof COLLECTIONS)[number];

export class StorageQuotaError extends Error {
  constructor() {
    super(
      'Storage full — this browser has no room left for NatureLoop data. Download a backup in Settings and remove old data.'
    );
    this.name = 'StorageQuotaError';
  }
}

export class DocumentNotFoundError extends Error {
  constructor(collection: string, id: string) {
    super(`Record ${collection}/${id} was not found.`);
    this.name = 'DocumentNotFoundError';
  }
}
