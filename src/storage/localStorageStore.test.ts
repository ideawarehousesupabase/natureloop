import { describe, expect, it, vi } from 'vitest';
import { StorageQuotaError } from './DataStore';
import { LocalStorageStore, QUARANTINE_KEY, collectionKey } from './localStorageStore';
import { MemoryStorage } from './testUtils';

interface Doc {
  id: string;
  name: string;
  n?: number;
}

const make = (storage = new MemoryStorage()) =>
  new LocalStorageStore({ storage, crossTab: false });

describe('LocalStorageStore', () => {
  it('persists documents across store instances', async () => {
    const storage = new MemoryStorage();
    await make(storage).set<Doc>('sites', { id: 'a', name: 'Test Farm' });
    const reopened = make(storage);
    expect(await reopened.get<Doc>('sites', 'a')).toEqual({ id: 'a', name: 'Test Farm' });
  });

  it('returns copies so callers cannot mutate stored data', async () => {
    const store = make();
    await store.set<Doc>('sites', { id: 'a', name: 'x' });
    const doc = (await store.get<Doc>('sites', 'a'))!;
    doc.name = 'changed';
    expect((await store.get<Doc>('sites', 'a'))!.name).toBe('x');
  });

  it('commits multi-collection transactions atomically', async () => {
    const store = make();
    await store.runTransaction((tx) => {
      tx.set<Doc>('sites', { id: 's1', name: 'Site' });
      tx.set<Doc>('auditLog', { id: 'e1', name: 'created' });
    });
    expect(await store.list('sites')).toHaveLength(1);
    expect(await store.list('auditLog')).toHaveLength(1);
  });

  it('writes nothing when a transaction throws', async () => {
    const store = make();
    await expect(
      store.runTransaction((tx) => {
        tx.set<Doc>('sites', { id: 's1', name: 'Site' });
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(await store.list('sites')).toHaveLength(0);
  });

  it('rolls back earlier keys and raises StorageQuotaError when storage is full', async () => {
    const storage = new MemoryStorage(600);
    const store = make(storage);
    await store.set<Doc>('sites', { id: 's1', name: 'small' });
    const before = storage.getItem(collectionKey('sites'));
    await expect(
      store.runTransaction((tx) => {
        tx.set<Doc>('sites', { id: 's2', name: 'ok' });
        tx.set<Doc>('parcels', { id: 'p1', name: 'x'.repeat(2000) });
      })
    ).rejects.toBeInstanceOf(StorageQuotaError);
    expect(storage.getItem(collectionKey('sites'))).toBe(before);
    expect(await store.list('sites')).toHaveLength(1);
  });

  it('notifies subscribers immediately and after each write', async () => {
    const store = make();
    const cb = vi.fn();
    const unsub = store.subscribe<Doc>('sites', cb);
    expect(cb).toHaveBeenLastCalledWith([]);
    await store.set<Doc>('sites', { id: 'a', name: 'A' });
    expect(cb).toHaveBeenLastCalledWith([{ id: 'a', name: 'A' }]);
    unsub();
    await store.set<Doc>('sites', { id: 'b', name: 'B' });
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it('update merges a patch and fails for missing docs', async () => {
    const store = make();
    await store.set<Doc>('sites', { id: 'a', name: 'A', n: 1 });
    await store.update<Doc>('sites', 'a', { n: 2 });
    expect(await store.get<Doc>('sites', 'a')).toEqual({ id: 'a', name: 'A', n: 2 });
    await expect(store.update<Doc>('sites', 'zzz', { n: 1 })).rejects.toThrow('not found');
  });

  it('quarantines corrupt collections instead of crashing', () => {
    const storage = new MemoryStorage();
    storage.setItem(collectionKey('sites'), '{not json');
    const store = make(storage);
    expect(store.peek('sites')).toEqual([]);
    expect(store.getQuarantineNotices()[0]).toMatch(/could not be read/);
    expect(JSON.parse(storage.getItem(QUARANTINE_KEY)!)).toHaveLength(1);
  });

  it('round-trips a backup, excluding sessions', async () => {
    const store = make();
    await store.set<Doc>('sites', { id: 'a', name: 'A' });
    await store.set<Doc>('sessions', { id: 'tok', name: 'secret' });
    const backup = await store.exportBackup();
    expect(backup.collections.sessions).toBeUndefined();
    await store.clearAll();
    expect(await store.list('sites')).toHaveLength(0);
    await store.importBackup(backup);
    expect(await store.get<Doc>('sites', 'a')).toEqual({ id: 'a', name: 'A' });
  });

  it('rejects files that are not NatureLoop backups', async () => {
    await expect(make().importBackup({} as never)).rejects.toThrow('not a NatureLoop backup');
  });

  it('migrates prototype accounts into the users collection', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      'natureloop_users',
      JSON.stringify([{ id: 'u1', email: 'a@b.com', role: 'NatureLoop Ecologist' }])
    );
    storage.setItem('natureloop_session', '{}');
    const store = make(storage);
    const users = store.peek<{ id: string; roleReviewRequired?: boolean }>('users');
    expect(users).toHaveLength(1);
    expect(users[0].roleReviewRequired).toBe(true);
    expect(storage.getItem('natureloop_users')).toBeNull();
    expect(storage.getItem('natureloop_session')).toBeNull();
  });
});
