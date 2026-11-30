import React, { useMemo, useState } from 'react';
import { GitCompare, History, ShieldCheck, ShieldX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Banner, EmptyState, type BannerMessage } from '@/components/ui/feedback';
import { Input, Label, Select } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { isEcologist } from '@/services/accessControl';
import { verifyAuditChain } from '@/services/auditService';
import type { AuditTrailEntry, SiteVersionSnapshot } from '@/types/ecological';
import { formatDateTimeUK } from '@/utils/dateUtils';

const show = (v: unknown) => (v === undefined || v === null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

const Diff: React.FC<{ before: unknown; after: unknown }> = ({ before, after }) => {
  const isObj = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
  if (isObj(before) || isObj(after)) {
    const b = isObj(before) ? before : {};
    const a = isObj(after) ? after : {};
    const keys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)]));
    return (
      <table className="mt-1 w-full text-[11px]">
        <thead><tr className="text-left text-[#64748B]"><th className="pr-2">Field</th><th className="pr-2">Before</th><th>After</th></tr></thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k}>
              <td className="pr-2 font-medium">{k}</td>
              <td className="pr-2 text-red-800 line-through decoration-red-300">{show(b[k])}</td>
              <td className="text-emerald-800">{show(a[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return (
    <div className="mt-1 text-[11px]">
      <span className="text-red-800">{show(before)}</span> → <span className="text-emerald-800">{show(after)}</span>
    </div>
  );
};

const VERSION_FIELDS: (keyof SiteVersionSnapshot)[] = ['phase', 'areaHectares', 'regulatoryInstrument', 'habitatSummary', 'changeSummary', 'reason', 'recordedBy', 'recordedAt'];

export const AuditTrail: React.FC = () => {
  const { user } = useAuth();
  const { store, auditTrail, sites, selectedSite } = useSiteContext();
  const [siteFilter, setSiteFilter] = useState('ALL');
  const [userFilter, setUserFilter] = useState('ALL');
  const [text, setText] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [verA, setVerA] = useState('');
  const [verB, setVerB] = useState('');

  const people = useMemo(() => Array.from(new Set(auditTrail.map((a) => a.performedBy))).sort(), [auditTrail]);
  const filtered = auditTrail.filter((a) => {
    if (siteFilter !== 'ALL' && a.siteId !== siteFilter) return false;
    if (userFilter !== 'ALL' && a.performedBy !== userFilter) return false;
    const day = a.timestamp.slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    const q = text.trim().toLowerCase();
    return !q || `${a.activityDescription} ${a.details} ${a.reason ?? ''}`.toLowerCase().includes(q);
  });

  const verify = async () => {
    // The chain covers every stored entry, so verify the full log rather than only the entries you can see.
    const all = await store.list<AuditTrailEntry & { id: string }>('auditLog');
    const result = await verifyAuditChain(all);
    setMessage(
      result.valid
        ? { kind: 'success', text: `Audit chain intact: all ${result.checked} entries verified (SHA-256 hash chain).` }
        : { kind: 'error', text: `Audit chain BROKEN at ${result.brokenAt?.eventId} (#${result.brokenAt?.sequence}): ${result.brokenAt?.problem} ${result.checked} earlier entries are intact.` }
    );
  };

  const versions = selectedSite?.versions ?? [];
  const a = versions.find((v) => v.versionNumber === verA);
  const b = versions.find((v) => v.versionNumber === verB);

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Core Innovation F – Versioned, Audit-Trailed Record</CardTitle>
            <CardDescription>
              Every change is appended — never edited or deleted — and each entry is hash-linked to the one before it, so tampering is
              detectable.
            </CardDescription>
          </div>
          {isEcologist(user) && (
            <Button onClick={() => void verify()}>
              <ShieldCheck className="h-4 w-4" /> Verify audit chain
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select aria-label="Site" value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)}>
              <option value="ALL">All sites</option>
              {sites.map((s) => <option key={s.siteId} value={s.siteId}>{s.siteId} – {s.siteName}</option>)}
              <option value="PORTFOLIO">Portfolio (data loop)</option>
            </Select>
            <Select aria-label="User" value={userFilter} onChange={(e) => setUserFilter(e.target.value)}>
              <option value="ALL">All users</option>
              {people.map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
            <Input aria-label="Search" placeholder="Search activity…" value={text} onChange={(e) => setText(e.target.value)} />
            <Input aria-label="From date" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Input aria-label="To date" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={History} title="No audit entries" description="Entries appear as soon as anything is created or changed." />
          ) : (
            <ol className="space-y-2">
              {filtered.map((e) => (
                <li key={e.eventId} className="rounded-md border border-[#E2E8E3] p-3">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold text-[#173C2B]">{e.activityDescription}</span>
                        <span className="rounded bg-[#E8F3E9] px-1.5 text-[11px] text-[#173C2B]">{e.siteId}</span>
                        <span className="text-[11px] text-[#64748B]">{e.versionNumber}</span>
                      </div>
                      <p className="text-xs">{e.details}</p>
                      {e.reason && <p className="text-xs text-[#64748B]">Reason: {e.reason}</p>}
                    </div>
                    <div className="shrink-0 text-right text-[11px] text-[#64748B]">
                      {formatDateTimeUK(e.timestamp)}
                      <div>{e.performedBy} · {e.userRole}</div>
                      <div title={e.hash} className="font-mono">#{e.sequence} {e.hash.slice(0, 10)}…</div>
                    </div>
                  </div>
                  {(e.before !== undefined || e.after !== undefined) && (
                    <details className="mt-1 text-xs">
                      <summary className="cursor-pointer text-[#245C42]">Show changes</summary>
                      <Diff before={e.before} after={e.after} />
                    </details>
                  )}
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      {selectedSite && versions.length > 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><GitCompare className="h-5 w-5 text-[#245C42]" /> Compare site record versions — {selectedSite.siteId}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid max-w-lg grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ver-a">From</Label>
                <Select id="ver-a" value={verA} onChange={(e) => setVerA(e.target.value)}>
                  <option value="">Choose…</option>
                  {versions.map((v) => <option key={v.versionNumber} value={v.versionNumber}>{v.versionNumber}</option>)}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ver-b">To</Label>
                <Select id="ver-b" value={verB} onChange={(e) => setVerB(e.target.value)}>
                  <option value="">Choose…</option>
                  {versions.map((v) => <option key={v.versionNumber} value={v.versionNumber}>{v.versionNumber}</option>)}
                </Select>
              </div>
            </div>
            {a && b ? (
              <table className="w-full text-xs">
                <thead><tr className="text-left text-[#64748B]"><th className="py-1 pr-2">Field</th><th className="pr-2">{a.versionNumber}</th><th>{b.versionNumber}</th></tr></thead>
                <tbody>
                  {VERSION_FIELDS.map((f) => {
                    const changed = show(a[f]) !== show(b[f]);
                    return (
                      <tr key={f} className={changed ? 'bg-amber-50' : ''}>
                        <td className="py-1 pr-2 font-medium">{f}</td>
                        <td className="pr-2">{f === 'recordedAt' ? formatDateTimeUK(a[f] as string) : show(a[f])}</td>
                        <td>{f === 'recordedAt' ? formatDateTimeUK(b[f] as string) : show(b[f])}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="text-xs text-[#64748B]">Pick two versions to compare them side by side.</p>
            )}
          </CardContent>
        </Card>
      )}

      {message?.kind === 'error' && (
        <div className="flex items-center gap-2 text-xs text-red-800"><ShieldX className="h-4 w-4" /> Restore from a backup taken before the break if this was not expected.</div>
      )}
    </div>
  );
};
