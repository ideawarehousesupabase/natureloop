import {
  COLLECTIONS,
  DocumentNotFoundError,
  StorageQuotaError,
  type BackupFile,
  type CollectionName,
  type DataStore,
  type StorageUsage,
  type StoredDoc,
  type Transaction,
  type Unsubscribe,
} from './DataStore';
import { CURRENT_SCHEMA_VERSION, runMigrations } from './migrations';

export const KEY_PREFIX = 'natureloop:v1:';
export const SCHEMA_KEY = 'natureloop:schemaVersion';
export const QUARANTINE_KEY = 'natureloop:v1:_quarantine';
/** Most browsers allow roughly 5 MB (UTF-16 characters ≈ 2 bytes each) per origin. */
export const DEFAULT_QUOTA_BYTES = 5 * 1024 * 1024;

type DocMap = Record<string, StoredDoc>;

export function collectionKey(collection: CollectionName): string {
  return `${KEY_PREFIX}${collection}`;
}

function isQuotaError(err: unknown): boolean {
  if (!(err instanceof DOMException)) return false;
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014
  );
}

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

export interface LocalStorageStoreOptions {
  storage?: Storage;
  quotaBytes?: number;
  /** Listen to the browser `storage` event for cross-tab sync (disable in tests). */
  crossTab?: boolean;
}

/**
 * localStorage-backed DataStore. One key per collection holding `{ [id]: doc }`.
 * The only module (with the local auth provider) allowed to touch localStorage.
 */
export class LocalStorageStore implements DataStore {
  readonly provider = 'local' as const;
  private readonly storage: Storage;
  private readonly quotaBytes: number;
  private readonly cache = new Map<CollectionName, DocMap>();
  private readonly listeners = new Map<CollectionName, Set<(docs: StoredDoc[]) => void>>();
  private quarantineNotices: string[] = [];

  constructor(options: LocalStorageStoreOptions = {}) {
    this.storage = options.storage ?? window.localStorage;
    this.quotaBytes = options.quotaBytes ?? DEFAULT_QUOTA_BYTES;
    runMigrations(this.storage);
    if (options.crossTab !== false && typeof window !== 'undefined') {
      window.addEventListener('storage', this.handleStorageEvent);
    }
  }

  /** Notices about records that could not be read and were moved to quarantine. */
  getQuarantineNotices(): string[] {
    return Array.from(new Set(this.quarantineNotices));
  }

  setSessionUser(): void {
    // Local storage keeps every record in this browser; nothing to scope.
  }

  whenReady(): Promise<void> {
    return Promise.resolve();
  }

  notices(): string[] {
    return this.getQuarantineNotices();
  }

  private handleStorageEvent = (event: StorageEvent) => {
    if (!event.key) {
      // localStorage.clear() in another tab
      this.cache.clear();
      COLLECTIONS.forEach((c) => this.emit(c));
      return;
    }
    if (!event.key.startsWith(KEY_PREFIX)) return;
    const collection = event.key.slice(KEY_PREFIX.length) as CollectionName;
    if (!COLLECTIONS.includes(collection)) return;
    this.cache.delete(collection);
    this.emit(collection);
  };

  private quarantine(collection: CollectionName, raw: string, reason: string) {
    try {
      const existing = JSON.parse(this.storage.getItem(QUARANTINE_KEY) ?? '[]') as unknown[];
      existing.push({ collection, reason, raw, quarantinedAt: new Date().toISOString() });
      this.storage.setItem(QUARANTINE_KEY, JSON.stringify(existing));
    } catch {
      // If quarantine itself fails, keep the notice so the user still sees it.
    }
    this.quarantineNotices.push(
      `Some saved "${collection}" data could not be read (${reason}) and was moved to quarantine.`
    );
  }

  private readMap(collection: CollectionName): DocMap {
    const cached = this.cache.get(collection);
    if (cached) return cached;
    const raw = this.storage.getItem(collectionKey(collection));
    let map: DocMap = {};
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [id, doc] of Object.entries(parsed as Record<string, unknown>)) {
            if (doc && typeof doc === 'object' && (doc as StoredDoc).id === id) {
              map[id] = doc as StoredDoc;
            } else {
              this.quarantine(collection, JSON.stringify(doc), `record ${id} is malformed`);
            }
          }
        } else {
          this.quarantine(collection, raw, 'collection is not an object');
          map = {};
        }
      } catch {
        this.quarantine(collection, raw, 'invalid JSON');
        map = {};
      }
    }
    this.cache.set(collection, map);
    return map;
  }

  private writeMaps(changes: Map<CollectionName, DocMap>) {
    const previous = new Map<CollectionName, string | null>();
    try {
      for (const [collection, map] of changes) {
        const key = collectionKey(collection);
        previous.set(collection, this.storage.getItem(key));
        this.storage.setItem(key, JSON.stringify(map));
      }
    } catch (err) {
      // Roll back every key touched so far.
      for (const [collection, prev] of previous) {
        const key = collectionKey(collection);
        if (prev === null) this.storage.removeItem(key);
        else this.storage.setItem(key, prev);
      }
      this.cache.clear();
      if (isQuotaError(err)) throw new StorageQuotaError();
      throw err;
    }
    for (const [collection, map] of changes) {
      this.cache.set(collection, map);
    }
    for (const collection of changes.keys()) this.emit(collection);
  }

  private emit(collection: CollectionName) {
    const subs = this.listeners.get(collection);
    if (!subs || subs.size === 0) return;
    const docs = this.peek(collection);
    subs.forEach((cb) => cb(docs));
  }

  async get<T extends StoredDoc>(collection: CollectionName, id: string): Promise<T | null> {
    const doc = this.readMap(collection)[id];
    return doc ? (clone(doc) as T) : null;
  }

  /** Always re-reads storage (bypassing the cache), so checks like the audit chain see edits made outside the app. */
  async list<T extends StoredDoc>(collection: CollectionName): Promise<T[]> {
    this.cache.delete(collection);
    return this.peek<T>(collection);
  }

  peek<T extends StoredDoc>(collection: CollectionName): T[] {
    return Object.values(this.readMap(collection)).map((d) => clone(d) as T);
  }

  async set<T extends StoredDoc>(collection: CollectionName, doc: T): Promise<void> {
    await this.runTransaction((tx) => tx.set(collection, doc));
  }

  async update<T extends StoredDoc>(
    collection: CollectionName,
    id: string,
    patch: Partial<T>
  ): Promise<void> {
    await this.runTransaction((tx) => tx.update(collection, id, patch));
  }

  async remove(collection: CollectionName, id: string): Promise<void> {
    await this.runTransaction((tx) => tx.remove(collection, id));
  }

  /** Transactions run one at a time so concurrent writes in this tab can't overwrite each other. */
  private queue: Promise<unknown> = Promise.resolve();

  runTransaction<R>(fn: (tx: Transaction) => R | Promise<R>): Promise<R> {
    const run = this.queue.then(() => this.execute(fn));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async execute<R>(fn: (tx: Transaction) => R | Promise<R>): Promise<R> {
    // Re-read from storage so changes made by other tabs are not overwritten.
    this.cache.clear();
    const staged = new Map<CollectionName, DocMap>();
    const stage = (collection: CollectionName): DocMap => {
      let map = staged.get(collection);
      if (!map) {
        map = clone(this.readMap(collection));
        staged.set(collection, map);
      }
      return map;
    };
    const view = (collection: CollectionName): DocMap =>
      staged.get(collection) ?? this.readMap(collection);

    const tx: Transaction = {
      get: <T extends StoredDoc>(collection: CollectionName, id: string) => {
        const doc = view(collection)[id];
        return doc ? (clone(doc) as T) : null;
      },
      list: <T extends StoredDoc>(collection: CollectionName) =>
        Object.values(view(collection)).map((d) => clone(d) as T),
      set: (collection, doc) => {
        if (!doc.id) throw new Error(`Cannot save a ${collection} record without an id.`);
        stage(collection)[doc.id] = clone(doc);
      },
      update: (collection, id, patch) => {
        const map = stage(collection);
        if (!map[id]) throw new DocumentNotFoundError(collection, id);
        map[id] = { ...map[id], ...clone(patch), id };
      },
      remove: (collection, id) => {
        delete stage(collection)[id];
      },
    };

    const result = await fn(tx);
    if (staged.size > 0) this.writeMaps(staged);
    return result;
  }

  subscribe<T extends StoredDoc>(collection: CollectionName, cb: (docs: T[]) => void): Unsubscribe {
    let subs = this.listeners.get(collection);
    if (!subs) {
      subs = new Set();
      this.listeners.set(collection, subs);
    }
    const wrapped = cb as (docs: StoredDoc[]) => void;
    subs.add(wrapped);
    wrapped(this.peek(collection));
    return () => {
      subs?.delete(wrapped);
    };
  }

  async exportBackup(): Promise<BackupFile> {
    const collections: BackupFile['collections'] = {};
    for (const c of COLLECTIONS) {
      if (c === 'sessions' || c === 'authAttempts') continue;
      collections[c] = clone(this.readMap(c));
    }
    return {
      app: 'natureloop',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      collections,
    };
  }

  async importBackup(backup: BackupFile): Promise<void> {
    if (!backup || backup.app !== 'natureloop' || typeof backup.collections !== 'object') {
      throw new Error('This file is not a NatureLoop backup.');
    }
    if (backup.schemaVersion > CURRENT_SCHEMA_VERSION) {
      throw new Error('This backup was made by a newer version of NatureLoop and cannot be restored here.');
    }
    const changes = new Map<CollectionName, DocMap>();
    for (const c of COLLECTIONS) {
      if (c === 'sessions' || c === 'authAttempts') continue;
      const incoming = backup.collections[c];
      const map: DocMap = {};
      if (incoming && typeof incoming === 'object') {
        for (const [id, doc] of Object.entries(incoming)) {
          if (doc && typeof doc === 'object' && (doc as StoredDoc).id === id) {
            map[id] = doc as StoredDoc;
          } else {
            throw new Error(`Backup record ${c}/${id} is malformed; nothing was restored.`);
          }
        }
      }
      changes.set(c, map);
    }
    this.writeMaps(changes);
  }

  async clearAll(): Promise<void> {
    const changes = new Map<CollectionName, DocMap>();
    COLLECTIONS.forEach((c) => changes.set(c, {}));
    this.writeMaps(changes);
  }

  usage(): StorageUsage {
    const byCollection: Record<string, number> = {};
    let used = 0;
    let documentCount = 0;
    for (const c of COLLECTIONS) documentCount += Object.keys(this.readMap(c)).length;
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (!key) continue;
      const value = this.storage.getItem(key) ?? '';
      const bytes = (key.length + value.length) * 2;
      used += bytes;
      if (key.startsWith(KEY_PREFIX)) byCollection[key.slice(KEY_PREFIX.length)] = bytes;
    }
    return { provider: 'local', documentCount, usedBytes: used, quotaBytes: this.quotaBytes, ratio: used / this.quotaBytes, byCollection };
  }
}
