import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction as fsRunTransaction,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
  type Query,
} from 'firebase/firestore';
import { AUDIT_HEAD_ID, type AuditHead } from '@/services/auditService';
import {
  COLLECTIONS,
  DocumentNotFoundError,
  type BackupFile,
  type CollectionName,
  type DataStore,
  type StorageUsage,
  type StoredDoc,
  type Transaction,
  type Unsubscribe,
} from './DataStore';
import { CURRENT_SCHEMA_VERSION } from './migrations';

/**
 * Cloud Firestore implementation of DataStore.
 *
 * - Keeps a live in-memory mirror of every document the signed-in user may read (via onSnapshot),
 *   so pages, hooks and the synchronous rule-based engines work exactly as with local storage.
 * - Site-scoped documents carry a `memberUids` copy of their site's members; Firestore security
 *   queries use it to load only the user's sites. The adapter adds it on every write and strips
 *   it when exposing documents, so the rest of the app never sees it.
 * - Exact coordinates of sensitive species are kept in `sensitiveLocations`, which only staff load.
 * - Each app transaction is committed in one Firestore transaction. The audit head record is
 *   checked inside it; if another user extended the audit chain meanwhile, the operation re-runs.
 */

type DocMap = Map<string, StoredDoc>;
type Role = string;

const SITE_SCOPED: CollectionName[] = [
  'parcels', 'speciesRecords', 'baselineSurveys', 'year0Baselines', 'feasibility', 'regulatory', 'monitoringSurveys',
  'metricRuns', 'instruments', 'schedules', 'dataLoop', 'reports', 'auditLog', 'csvImports',
];
/** Collections that exist only in local storage (Firebase Auth replaces them). */
const LOCAL_ONLY: CollectionName[] = ['users', 'sessions', 'authAttempts'];
const SENSITIVE = 'sensitiveLocations';
const SENSITIVE_FIELDS = ['latitude', 'longitude', 'gridReference'] as const;
const MAX_WRITES = 450;
const STAFF: Role[] = ['NatureLoop Ecologist', 'Field Surveyor'];

class ConflictError extends Error {}

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

/** Removes undefined values (Firestore rejects them) by round-tripping through JSON. */
function clean<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

interface SensitiveDoc extends StoredDoc {
  siteId: string;
  memberUids: string[];
  latitude?: number;
  longitude?: number;
  gridReference?: string;
}

export class FirestoreStore implements DataStore {
  readonly provider = 'firebase' as const;
  private readonly mirror = new Map<CollectionName, DocMap>();
  private readonly sensitive: DocMap = new Map();
  private readonly listeners = new Map<CollectionName, Set<(docs: StoredDoc[]) => void>>();
  private unsubs: Unsubscribe[] = [];
  private problems: string[] = [];
  private uid: string | null = null;
  /** undefined = profile not read yet; null = no active profile. */
  private role: Role | null | undefined = undefined;
  private readyFor: string | null | undefined = undefined;
  private readyWaiters: Array<{ uid: string | null | undefined; resolve: () => void }> = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly db: Firestore) {
    COLLECTIONS.forEach((c) => this.mirror.set(c, new Map()));
    this.markReady(null);
  }

  /** Called by the app when someone signs in or out. */
  setSessionUser(uid: string | null): void {
    if (uid === this.uid && this.readyFor !== undefined) return;
    void this.onUser(uid);
  }

  // ---------------------------------------------------------------------------
  // Subscriptions
  // ---------------------------------------------------------------------------

  private async onUser(uid: string | null, reattach = 0) {
    this.teardown();
    this.uid = uid;
    this.role = undefined;
    if (!uid) {
      this.markReady(null);
      return;
    }
    const session = ++this.session;
    const apply = (data: DocumentData | undefined) => {
      const role = (data?.role as Role | undefined) ?? null;
      const effective = data?.status === 'active' ? role : null;
      if (effective !== this.role) {
        this.role = effective;
        void this.subscribeData(uid, effective);
      }
    };
    // Follow the user's profile so a role change re-scopes what is loaded.
    const profileUnsub = onSnapshot(
      doc(this.db, 'users', uid),
      { includeMetadataChanges: true },
      (snap) => {
        // Only act on the server-confirmed profile: queries sent before the profile is saved are refused.
        if (snap.metadata.hasPendingWrites) return;
        apply(snap.data());
        // A listener opened before the profile existed can stay stuck on "missing"; re-open it a few times.
        if (!snap.exists() && reattach < 3) {
          setTimeout(() => {
            if (session === this.session && this.role === null) void this.onUser(uid, reattach + 1);
          }, 1500 * (reattach + 1));
        }
      },
      (err) => this.problem(`Your profile could not be loaded (${err.code}).`)
    );
    this.unsubs.push(profileUnsub);
  }

  private teardown() {
    this.generation++;
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    this.dataUnsubs.forEach((u) => u());
    this.dataUnsubs = [];
    this.problems = [];
    COLLECTIONS.forEach((c) => this.mirror.set(c, new Map()));
    this.sensitive.clear();
    this.readyFor = undefined;
    COLLECTIONS.forEach((c) => this.emit(c));
  }

  private dataUnsubs: Unsubscribe[] = [];

  private async subscribeData(uid: string, role: Role | null) {
    this.dataUnsubs.forEach((u) => u());
    this.dataUnsubs = [];
    COLLECTIONS.forEach((c) => {
      if (c !== 'users') this.mirror.set(c, new Map());
    });
    this.sensitive.clear();
    if (!role) {
      // No active profile (e.g. just registered, or disabled): nothing to load.
      COLLECTIONS.forEach((c) => this.emit(c));
      this.markReady(uid);
      return;
    }
    const ecologist = role === 'NatureLoop Ecologist';
    const staff = STAFF.includes(role);
    const plan: Array<{ name: CollectionName | typeof SENSITIVE; q: Query<DocumentData> }> = [];
    const scoped = (name: string) =>
      ecologist ? collection(this.db, name) : query(collection(this.db, name), where('memberUids', 'array-contains', uid));

    plan.push({ name: 'sites', q: scoped('sites') });
    SITE_SCOPED.forEach((c) => plan.push({ name: c, q: scoped(c) }));
    plan.push({ name: 'appMeta', q: collection(this.db, 'appMeta') });
    plan.push({ name: 'engineConfig', q: collection(this.db, 'engineConfig') });
    if (ecologist) plan.push({ name: 'loopAdjustments', q: collection(this.db, 'loopAdjustments') });
    if (staff) plan.push({ name: SENSITIVE, q: scoped(SENSITIVE) });

    let pending = plan.length;
    const firstLoad = new Set<string>();
    const generation = ++this.generation;
    const listen = (name: CollectionName | typeof SENSITIVE, q: Query<DocumentData>, attempt: number) => {
      const unsub = onSnapshot(
        q,
        (snap) => {
          const target = name === SENSITIVE ? this.sensitive : (this.mirror.get(name as CollectionName) as DocMap);
          for (const change of snap.docChanges()) {
            if (change.type === 'removed') target.delete(change.doc.id);
            else target.set(change.doc.id, { ...(change.doc.data() as StoredDoc), id: change.doc.id });
          }
          this.emit(name === SENSITIVE ? 'speciesRecords' : (name as CollectionName));
          if (!firstLoad.has(name)) {
            firstLoad.add(name);
            if (--pending === 0) this.markReady(uid);
          }
        },
        (err) => {
          // A just-created profile can take a moment to reach the rules; retry briefly before giving up.
          if (err.code === 'permission-denied' && attempt < 3) {
            setTimeout(() => {
              if (generation === this.generation) listen(name, q, attempt + 1);
            }, 750 * attempt);
            return;
          }
          this.problem(`Could not load ${name} (${err.code}).`);
          if (!firstLoad.has(name)) {
            firstLoad.add(name);
            if (--pending === 0) this.markReady(uid);
          }
        }
      );
      this.dataUnsubs.push(unsub);
    };
    for (const { name, q } of plan) listen(name, q, 1);
  }

  /** Increments on every re-subscription so stale retries are dropped. */
  private generation = 0;
  /** Increments on every sign-in change so stale profile checks are dropped. */
  private session = 0;

  private problem(text: string) {
    if (!this.problems.includes(text)) this.problems.push(text);
  }

  private markReady(uid: string | null) {
    this.readyFor = uid;
    const still: typeof this.readyWaiters = [];
    for (const w of this.readyWaiters) {
      if (w.uid === undefined || w.uid === uid) w.resolve();
      else still.push(w);
    }
    this.readyWaiters = still;
  }

  whenReady(uid?: string | null): Promise<void> {
    if (this.readyFor !== undefined && (uid === undefined || uid === this.readyFor)) return Promise.resolve();
    return new Promise((resolve) => this.readyWaiters.push({ uid, resolve }));
  }

  private emit(name: CollectionName) {
    const subs = this.listeners.get(name);
    if (!subs?.size) return;
    const docs = this.peek(name);
    subs.forEach((cb) => cb(docs));
  }

  // ---------------------------------------------------------------------------
  // Reads (from the mirror)
  // ---------------------------------------------------------------------------

  private expose(name: CollectionName, d: StoredDoc): StoredDoc {
    const out = clone(d) as StoredDoc & Record<string, unknown>;
    if (name !== 'sites') delete out.memberUids;
    if (name === 'speciesRecords') {
      const loc = this.sensitive.get(d.id) as SensitiveDoc | undefined;
      if (loc) for (const f of SENSITIVE_FIELDS) if (loc[f] !== undefined) out[f] = loc[f];
    }
    return out;
  }

  peek<T extends StoredDoc>(name: CollectionName): T[] {
    const map = this.mirror.get(name) ?? new Map();
    return Array.from(map.values()).map((d) => this.expose(name, d) as T);
  }

  async get<T extends StoredDoc>(name: CollectionName, id: string): Promise<T | null> {
    const d = this.mirror.get(name)?.get(id);
    return d ? (this.expose(name, d) as T) : null;
  }

  async list<T extends StoredDoc>(name: CollectionName): Promise<T[]> {
    return this.peek<T>(name);
  }

  subscribe<T extends StoredDoc>(name: CollectionName, cb: (docs: T[]) => void): Unsubscribe {
    let subs = this.listeners.get(name);
    if (!subs) {
      subs = new Set();
      this.listeners.set(name, subs);
    }
    const wrapped = cb as (docs: StoredDoc[]) => void;
    subs.add(wrapped);
    wrapped(this.peek(name));
    return () => subs?.delete(wrapped);
  }

  // ---------------------------------------------------------------------------
  // Writes
  // ---------------------------------------------------------------------------

  async set<T extends StoredDoc>(name: CollectionName, d: T): Promise<void> {
    await this.runTransaction((tx) => tx.set(name, d));
  }

  async update<T extends StoredDoc>(name: CollectionName, id: string, patch: Partial<T>): Promise<void> {
    await this.runTransaction((tx) => tx.update(name, id, patch));
  }

  async remove(name: CollectionName, id: string): Promise<void> {
    await this.runTransaction((tx) => tx.remove(name, id));
  }

  runTransaction<R>(fn: (tx: Transaction) => R | Promise<R>): Promise<R> {
    const run = this.queue.then(() => this.execute(fn));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async execute<R>(fn: (tx: Transaction) => R | Promise<R>, attempt = 1): Promise<R> {
    if (!this.uid) throw new Error('Please sign in to continue.');
    const staged = new Map<CollectionName, Map<string, StoredDoc | null>>();
    const view = (name: CollectionName, id: string): StoredDoc | undefined => {
      const s = staged.get(name);
      if (s?.has(id)) return s.get(id) ?? undefined;
      const d = this.mirror.get(name)?.get(id);
      return d ? this.expose(name, d) : undefined;
    };
    const stage = (name: CollectionName, id: string, value: StoredDoc | null) => {
      if (!staged.has(name)) staged.set(name, new Map());
      staged.get(name)!.set(id, value);
    };
    const tx: Transaction = {
      get: <T extends StoredDoc>(name: CollectionName, id: string) => (clone(view(name, id)) as T | undefined) ?? null,
      list: <T extends StoredDoc>(name: CollectionName) => {
        const ids = new Set([...(this.mirror.get(name)?.keys() ?? []), ...(staged.get(name)?.keys() ?? [])]);
        const out: T[] = [];
        ids.forEach((id) => {
          const d = view(name, id);
          if (d) out.push(clone(d) as T);
        });
        return out;
      },
      set: (name, d) => {
        if (!d.id) throw new Error(`Cannot save a ${name} record without an id.`);
        stage(name, d.id, clone(d));
      },
      update: (name, id, patch) => {
        const current = view(name, id);
        if (!current) throw new DocumentNotFoundError(name, id);
        stage(name, id, { ...current, ...clone(patch), id });
      },
      remove: (name, id) => stage(name, id, null),
    };

    const baseHead = (this.mirror.get('appMeta')?.get(AUDIT_HEAD_ID) as AuditHead | undefined)?.sequence ?? 0;
    const result = await fn(tx);
    if (staged.size === 0) return result;

    const { writes, fanout } = this.planWrites(staged);
    if (writes.length > MAX_WRITES) {
      throw new Error(`This change touches ${writes.length} records; the cloud database accepts ${MAX_WRITES} per save. Import fewer rows at a time.`);
    }
    const touchesHead = staged.get('appMeta')?.has(AUDIT_HEAD_ID) ?? false;
    const headRef = doc(this.db, 'appMeta', AUDIT_HEAD_ID);
    try {
      await fsRunTransaction(this.db, async (t) => {
        if (touchesHead) {
          const snap = await t.get(headRef);
          const serverSeq = (snap.data()?.sequence as number | undefined) ?? 0;
          if (serverSeq !== baseHead) {
            this.mirror.get('appMeta')!.set(AUDIT_HEAD_ID, { ...(snap.data() as StoredDoc), id: AUDIT_HEAD_ID });
            throw new ConflictError();
          }
        }
        for (const w of writes) {
          const ref = doc(this.db, w.collection, w.id);
          if (w.data === null) t.delete(ref);
          else t.set(ref, w.data);
        }
      });
    } catch (err) {
      if (err instanceof ConflictError && attempt < 4) return this.execute(fn, attempt + 1);
      if (err instanceof ConflictError) throw new Error('Someone else saved at the same moment. Please try again.');
      const code = (err as { code?: string }).code;
      if (code === 'permission-denied') throw new Error('The database refused this change for your role. Nothing was saved.');
      if (code === 'unavailable') throw new Error('You appear to be offline. Nothing was saved — please try again.');
      throw err;
    }
    // Large membership changes are copied onto the site's records in follow-up batches.
    for (let i = 0; i < fanout.length; i += MAX_WRITES) {
      const batch = writeBatch(this.db);
      for (const w of fanout.slice(i, i + MAX_WRITES)) batch.set(doc(this.db, w.collection, w.id), w.data);
      await batch.commit();
    }
    // Apply locally straight away; the live listeners will confirm.
    for (const w of [...writes, ...fanout]) {
      const target = w.collection === SENSITIVE ? this.sensitive : this.mirror.get(w.collection as CollectionName);
      if (!target) continue;
      if (w.data === null) target.delete(w.id);
      else target.set(w.id, { ...(w.data as StoredDoc), id: w.id });
    }
    new Set([...writes, ...fanout].map((w) => (w.collection === SENSITIVE ? 'speciesRecords' : w.collection))).forEach((c) =>
      this.emit(c as CollectionName)
    );
    return result;
  }

  /** Turns staged app changes into Firestore writes (adding memberUids, splitting sensitive fields, fanning out member changes). */
  private planWrites(staged: Map<CollectionName, Map<string, StoredDoc | null>>) {
    const writes: Array<{ collection: string; id: string; data: DocumentData | null }> = [];
    const fanout: Array<{ collection: string; id: string; data: DocumentData }> = [];
    const siteMembers = (siteId: string): string[] => {
      const s = (staged.get('sites')?.get(siteId) ?? this.mirror.get('sites')?.get(siteId)) as { memberUids?: string[] } | undefined | null;
      return s?.memberUids ?? [];
    };

    for (const [name, docs] of staged) {
      if (LOCAL_ONLY.includes(name)) continue;
      for (const [id, value] of docs) {
        if (value === null) {
          writes.push({ collection: name, id, data: null });
          if (name === 'speciesRecords') writes.push({ collection: SENSITIVE, id, data: null });
          continue;
        }
        const data = clean(value) as unknown as Record<string, unknown>;
        delete data.id;
        if (SITE_SCOPED.includes(name)) {
          const siteId = String(data.siteId ?? '');
          data.memberUids = siteId && siteId !== 'PORTFOLIO' ? siteMembers(siteId) : [];
        }
        if (name === 'speciesRecords' && data.isSensitive) {
          const loc: Record<string, unknown> = { siteId: data.siteId, memberUids: data.memberUids };
          for (const f of SENSITIVE_FIELDS) {
            if (data[f] !== undefined) loc[f] = data[f];
            delete data[f];
          }
          if (typeof loc.gridReference === 'string') data.gridReference = (loc.gridReference as string).replace(/\s+/g, '').slice(0, 6);
          writes.push({ collection: SENSITIVE, id, data: loc });
        }
        writes.push({ collection: name, id, data });

        // Membership changed: copy the new member list onto every record of the site.
        if (name === 'sites') {
          const before = (this.mirror.get('sites')?.get(id) as { memberUids?: string[] } | undefined)?.memberUids ?? [];
          const after = (data.memberUids as string[] | undefined) ?? [];
          if (before.join('|') !== after.join('|')) {
            for (const c of SITE_SCOPED) {
              for (const [docId, d] of this.mirror.get(c) ?? []) {
                if ((d as { siteId?: string }).siteId !== id || staged.get(c)?.has(docId)) continue;
                fanout.push({ collection: c, id: docId, data: { ...clean(d), memberUids: after } });
              }
            }
            for (const [docId, d] of this.sensitive) {
              if ((d as SensitiveDoc).siteId === id) fanout.push({ collection: SENSITIVE, id: docId, data: { ...clean(d), memberUids: after } });
            }
          }
        }
      }
    }
    for (const w of [...writes, ...fanout]) if (w.data && 'id' in w.data) delete w.data.id;
    return { writes, fanout };
  }

  // ---------------------------------------------------------------------------
  // Backup / admin
  // ---------------------------------------------------------------------------

  async exportBackup(): Promise<BackupFile> {
    const collections: BackupFile['collections'] = {};
    for (const c of COLLECTIONS) {
      if (LOCAL_ONLY.includes(c)) continue;
      const out: Record<string, unknown> = {};
      for (const d of this.peek(c)) out[d.id] = d;
      collections[c] = out;
    }
    return { app: 'natureloop', schemaVersion: CURRENT_SCHEMA_VERSION, exportedAt: new Date().toISOString(), collections };
  }

  /**
   * Imports a backup (e.g. one downloaded from the local-storage version) into an EMPTY cloud project.
   * Accounts are not imported (they live in Firebase Auth); every imported site is given to the importer.
   */
  async importBackup(backup: BackupFile): Promise<void> {
    if (!backup || backup.app !== 'natureloop' || typeof backup.collections !== 'object') {
      throw new Error('This file is not a NatureLoop backup.');
    }
    if (this.role !== 'NatureLoop Ecologist' || !this.uid) throw new Error('Only a NatureLoop Ecologist can import a backup.');
    const existing = await getDocs(query(collection(this.db, 'sites')));
    if (!existing.empty) throw new Error('The cloud database already has sites. Backups can only be imported into an empty project.');

    const uid = this.uid;
    const writes: Array<{ collection: string; id: string; data: DocumentData }> = [];
    const siteIds = new Set(Object.keys(backup.collections.sites ?? {}));
    let maxSeq = 0;
    let lastHash = '';
    for (const c of COLLECTIONS) {
      if (LOCAL_ONLY.includes(c)) continue;
      for (const [id, raw] of Object.entries(backup.collections[c] ?? {})) {
        if (c === 'appMeta' && (id === AUDIT_HEAD_ID || id === 'bootstrap' || id.startsWith('localNotice-'))) continue;
        const data = clean(raw) as Record<string, unknown>;
        delete data.id;
        if (c === 'sites') data.memberUids = [uid];
        if (SITE_SCOPED.includes(c)) {
          data.memberUids = siteIds.has(String(data.siteId)) ? [uid] : [];
        }
        if (c === 'auditLog' && typeof data.sequence === 'number' && data.sequence > maxSeq) {
          maxSeq = data.sequence;
          lastHash = String(data.hash);
        }
        writes.push({ collection: c, id, data });
      }
    }
    if (maxSeq) writes.push({ collection: 'appMeta', id: AUDIT_HEAD_ID, data: { sequence: maxSeq, hash: lastHash } });
    for (let i = 0; i < writes.length; i += MAX_WRITES) {
      const batch = writeBatch(this.db);
      for (const w of writes.slice(i, i + MAX_WRITES)) batch.set(doc(this.db, w.collection, w.id), w.data);
      await batch.commit();
    }
  }

  async clearAll(): Promise<void> {
    throw new Error('Clearing all data is not available for the cloud database. Records are kept for the 30-year obligation.');
  }

  usage(): StorageUsage {
    const byCollection: Record<string, number> = {};
    let used = 0;
    let count = 0;
    for (const c of COLLECTIONS) {
      const map = this.mirror.get(c);
      if (!map?.size) continue;
      const bytes = JSON.stringify(Array.from(map.values())).length;
      byCollection[c] = bytes;
      used += bytes;
      count += map.size;
    }
    return { provider: 'firebase', documentCount: count, usedBytes: used, quotaBytes: Number.POSITIVE_INFINITY, ratio: 0, byCollection };
  }

  notices(): string[] {
    return [...this.problems];
  }
}
