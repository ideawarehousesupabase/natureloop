import { describe, expect, it } from 'vitest';
import { LocalStorageStore, collectionKey } from '@/storage/localStorageStore';
import { MemoryStorage } from '@/storage/testUtils';
import type { SessionUser } from '@/types/auth';
import type { AuditTrailEntry } from '@/types/ecological';
import { appendAudit, verifyAuditChain } from './auditService';

const actor: SessionUser = {
  id: 'u1', fullName: 'Eco', email: 'e@x.com', organisation: 'NL', role: 'NatureLoop Ecologist', loggedInAt: 'now',
};

async function setup(n: number) {
  const storage = new MemoryStorage();
  const store = new LocalStorageStore({ storage, crossTab: false });
  for (let i = 0; i < n; i++) {
    await store.runTransaction((tx) =>
      appendAudit(tx, actor, { siteId: 's', siteName: 'Site', versionNumber: `v1.${i}`, activityDescription: 'Edit', details: `change ${i}` })
    );
  }
  return { storage, store };
}

describe('auditService hash chain', () => {
  it('links entries and verifies an untouched chain', async () => {
    const { store } = await setup(4);
    const entries = await store.list<AuditTrailEntry & { id: string }>('auditLog');
    expect(entries.map((e) => e.sequence).sort()).toEqual([1, 2, 3, 4]);
    expect((await verifyAuditChain(entries)).valid).toBe(true);
  });

  it('detects an entry edited by hand in storage', async () => {
    const { storage } = await setup(3);
    const raw = JSON.parse(storage.getItem(collectionKey('auditLog'))!);
    raw['AUD-00002'].details = 'tampered';
    storage.setItem(collectionKey('auditLog'), JSON.stringify(raw));
    const reopened = new LocalStorageStore({ storage, crossTab: false });
    const result = await verifyAuditChain(await reopened.list<AuditTrailEntry & { id: string }>('auditLog'));
    expect(result.valid).toBe(false);
    expect(result.brokenAt?.eventId).toBe('AUD-00002');
  });

  it('detects a deleted entry', async () => {
    const { store } = await setup(3);
    await store.remove('auditLog', 'AUD-00002');
    const result = await verifyAuditChain(await store.list<AuditTrailEntry & { id: string }>('auditLog'));
    expect(result.valid).toBe(false);
    expect(result.brokenAt?.problem).toMatch(/missing/);
  });
});
