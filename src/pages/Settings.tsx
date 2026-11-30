import React, { useMemo, useRef, useState } from 'react';
import { Database, Download, ShieldAlert, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Banner, type BannerMessage } from '@/components/ui/feedback';
import { Input, Label } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { METRIC_CONFIG_VERIFIED, METRIC_CONFIG_VERSION } from '@/engines/metric/biodiversityMetricEngine';
import { SPECIES_CONFIG_VERSION } from '@/engines/feasibility/habitatSuitabilityEngine';
import { UKHAB_CONFIG_VERSION } from '@/config/habitatLookup';
import { can, isEcologist } from '@/services/accessControl';
import { downloadText } from '@/services/exportService';
import type { BackupFile } from '@/storage';
import { readFileText } from '@/utils/geo';
import { formatDateTimeUK } from '@/utils/dateUtils';

const fmt = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`);

export const Settings: React.FC = () => {
  const { user } = useAuth();
  const { store, auditTrail, csvImports } = useSiteContext();
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [tick, setTick] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  // Recompute usage after any audited write (every write adds an audit entry) or a manual action.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const usage = useMemo(() => store.usage(), [store, auditTrail.length, csvImports.length, tick]);
  const pct = Math.min(100, Math.round(usage.ratio * 100));
  const barColour = pct >= 90 ? 'bg-red-600' : pct >= 70 ? 'bg-amber-500' : 'bg-[#245C42]';
  const canClear = can(user, 'data.clearAll') && store.provider === 'local';
  const canRestore = store.provider === 'local' || isEcologist(user);

  const downloadBackup = async () => {
    const backup = await store.exportBackup();
    downloadText(`natureloop-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup), 'application/json');
    setMessage({ kind: 'success', text: 'Backup downloaded. Keep it somewhere safe — it contains every site record.' });
  };

  const restore = async (file: File | undefined) => {
    if (!file) return;
    try {
      const backup = JSON.parse(await readFileText(file)) as BackupFile;
      if (!window.confirm('Restoring replaces ALL current NatureLoop data with the backup. Continue?')) return;
      await store.importBackup(backup);
      setTick((t) => t + 1);
      setMessage({ kind: 'success', text: `Backup from ${formatDateTimeUK(backup.exportedAt)} restored. You may need to sign in again.` });
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'This file could not be restored.' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const clearAll = async () => {
    if (confirmText !== 'DELETE') return;
    await store.clearAll();
    setConfirmText('');
    setTick((t) => t + 1);
    setMessage({ kind: 'success', text: 'All NatureLoop data was removed.' });
  };

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Database className="h-5 w-5 text-[#245C42]" /> Storage
          </CardTitle>
          <CardDescription>Space used by NatureLoop records. Download a backup regularly.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {usage.provider === 'local' ? (
          <div>
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="font-medium">Storage used</span>
              <span className="text-[#64748B]">
                {fmt(usage.usedBytes)} of about {fmt(usage.quotaBytes)} ({pct}%)
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E2E8E3]">
              <div className={`h-full ${barColour}`} style={{ width: `${pct}%` }} />
            </div>
            {pct >= 70 && (
              <p className={`mt-2 text-xs ${pct >= 90 ? 'text-red-700' : 'text-amber-800'}`}>
                {pct >= 90 ? 'Storage is almost full — download a backup and remove old data now.' : 'Storage is over 70% full. Consider downloading a backup.'}
              </p>
            )}
          </div>
          ) : (
            <p className="text-sm">
              Records are held in the NatureLoop cloud database. You can currently see <strong>{usage.documentCount}</strong> records.
            </p>
          )}
          <details className="text-xs">
            <summary className="cursor-pointer font-semibold text-[#173C2B]">Usage by collection</summary>
            <ul className="mt-2 grid gap-1 sm:grid-cols-3">
              {Object.entries(usage.byCollection)
                .sort((a, b) => b[1] - a[1])
                .map(([k, v]) => (
                  <li key={k} className="flex justify-between rounded bg-[#F7F9F6] px-2 py-1">
                    <span>{k}</span>
                    <span className="text-[#64748B]">{fmt(v)}</span>
                  </li>
                ))}
            </ul>
          </details>
          {store.notices().length > 0 && (
            <Banner message={{ kind: 'error', text: store.notices().join(' ') }} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Backup and restore</CardTitle>
          <CardDescription>
            A backup is one JSON file with every site, survey, report and audit entry (sign-in sessions are not included).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button onClick={() => void downloadBackup()}>
            <Download className="h-4 w-4" /> Download backup
          </Button>
          {canRestore && (
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-[#E2E8E3] bg-white px-4 text-sm font-medium hover:bg-[#F7F9F6]">
            <Upload className="h-4 w-4" /> Restore backup
            <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" onChange={(e) => void restore(e.target.files?.[0])} />
          </label>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Engine and reference data versions</CardTitle>
          <CardDescription>Every calculation stores the version it used, so results can be reproduced.</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          <ul className="space-y-1">
            <li>
              Biodiversity metric multipliers v{METRIC_CONFIG_VERSION}{' '}
              {METRIC_CONFIG_VERIFIED ? (
                <span className="text-emerald-700">(verified)</span>
              ) : (
                <span className="text-amber-800">(not yet verified against the official Defra tool)</span>
              )}
            </li>
            <li>UKHab habitat list v{UKHAB_CONFIG_VERSION}</li>
            <li>Species profiles v{SPECIES_CONFIG_VERSION}</li>
          </ul>
        </CardContent>
      </Card>

      {canClear && (
        <Card className="border-red-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-red-800">
              <ShieldAlert className="h-5 w-5" /> Clear all NatureLoop data
            </CardTitle>
            <CardDescription>
              Permanently removes every account, site and record. This cannot be undone — download a backup first.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button variant="outline" onClick={() => void downloadBackup()}>
              <Download className="h-4 w-4" /> Download backup first
            </Button>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="confirm-clear">Type DELETE to confirm</Label>
                <Input id="confirm-clear" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} className="w-48" />
              </div>
              <Button variant="destructive" disabled={confirmText !== 'DELETE'} onClick={() => void clearAll()}>
                <Trash2 className="h-4 w-4" /> Clear all data
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
