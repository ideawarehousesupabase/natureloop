import { stableStringify } from '@/engines/engineTypes';
import type { Transaction } from '@/storage/DataStore';
import type { SessionUser } from '@/types/auth';
import type { AuditTrailEntry } from '@/types/ecological';

/**
 * Append-only, hash-chained audit trail (Element F).
 * Each entry stores the previous entry's hash and its own SHA-256 hash over its contents,
 * so any later edit or deletion breaks the chain and is detected by `verifyAuditChain`.
 */

export const GENESIS_HASH = '0'.repeat(64);

type AuditStored = AuditTrailEntry & { id: string };

export const AUDIT_HEAD_ID = 'auditHead';
export interface AuditHead {
  id: typeof AUDIT_HEAD_ID;
  sequence: number;
  hash: string;
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hashPayload(entry: Omit<AuditTrailEntry, 'hash'>): string {
  return stableStringify(entry);
}

export async function computeEntryHash(entry: Omit<AuditTrailEntry, 'hash'>): Promise<string> {
  return sha256Hex(entry.prevHash + hashPayload(entry));
}

export interface AuditInput {
  siteId: string;
  siteName: string;
  versionNumber: string;
  activityDescription: string;
  details: string;
  snapshotSummary?: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
}

/** Appends an audit entry inside an open transaction. */
export async function appendAudit(tx: Transaction, actor: SessionUser, input: AuditInput): Promise<AuditTrailEntry> {
  // The head record tracks the latest entry, so users who can only see some sites still extend the one chain.
  const head = tx.get<AuditHead>('appMeta', AUDIT_HEAD_ID);
  let last: { sequence: number; hash: string } | undefined = head ?? undefined;
  if (!last) {
    const existing = tx.list<AuditStored>('auditLog');
    last = existing.reduce<AuditStored | undefined>((a, b) => (!a || b.sequence > a.sequence ? b : a), undefined);
  }
  const sequence = (last?.sequence ?? 0) + 1;
  const base: Omit<AuditTrailEntry, 'hash'> = {
    eventId: `AUD-${String(sequence).padStart(5, '0')}`,
    sequence,
    siteId: input.siteId,
    siteName: input.siteName,
    versionNumber: input.versionNumber,
    activityDescription: input.activityDescription,
    performedBy: actor.fullName,
    performedByUid: actor.id,
    userRole: actor.role,
    timestamp: new Date().toISOString(),
    details: input.details,
    snapshotSummary: input.snapshotSummary,
    reason: input.reason,
    before: input.before,
    after: input.after,
    prevHash: last?.hash ?? GENESIS_HASH,
  };
  const entry: AuditTrailEntry = { ...base, hash: await computeEntryHash(base) };
  tx.set<AuditStored>('auditLog', { ...entry, id: entry.eventId });
  tx.set<AuditHead>('appMeta', { id: AUDIT_HEAD_ID, sequence, hash: entry.hash });
  return entry;
}

export interface ChainVerification {
  valid: boolean;
  checked: number;
  brokenAt?: { eventId: string; sequence: number; problem: string };
}

/** Recomputes every hash in sequence order and reports the first break. */
export async function verifyAuditChain(entries: AuditTrailEntry[]): Promise<ChainVerification> {
  const sorted = [...entries].sort((a, b) => a.sequence - b.sequence);
  let prev = GENESIS_HASH;
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i];
    if (e.sequence !== i + 1) {
      return { valid: false, checked: i, brokenAt: { eventId: e.eventId, sequence: e.sequence, problem: `Entry ${i + 1} is missing (sequence jumps to ${e.sequence}).` } };
    }
    if (e.prevHash !== prev) {
      return { valid: false, checked: i, brokenAt: { eventId: e.eventId, sequence: e.sequence, problem: 'Link to the previous entry does not match.' } };
    }
    const copy = { ...e } as Partial<AuditTrailEntry> & { id?: string };
    delete copy.hash;
    delete copy.id;
    const expected = await computeEntryHash(copy as Omit<AuditTrailEntry, 'hash'>);
    if (expected !== e.hash) {
      return { valid: false, checked: i, brokenAt: { eventId: e.eventId, sequence: e.sequence, problem: 'Entry contents were changed after it was recorded.' } };
    }
    prev = e.hash;
  }
  return { valid: true, checked: sorted.length };
}
