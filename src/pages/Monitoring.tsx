import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, FileUp, Plus } from 'lucide-react';
import { BiodiversityMetricChart } from '@/components/charts/BiodiversityMetricChart';
import { CsvImportDialog } from '@/components/csv/CsvImportDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Banner, EmptyState, EngineResultPanel, NoSiteSelected, type BannerMessage } from '@/components/ui/feedback';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { MODULE_LABELS, MODULES, NET_GAIN_TARGET, observedParcelUnits } from '@/engines/metric/biodiversityMetricEngine';
import { runTrajectory, TRAJECTORY_ENGINE_VERSION } from '@/engines/trajectory/habitatTrajectoryEngine';
import { can } from '@/services/accessControl';
import { parseMonitoringCsv } from '@/services/csvImportService';
import { HABITAT_CONDITIONS, type HabitatCondition, type MetricModule, type UnitTotals } from '@/types/ecological';
import { formatDateUK, getTodayISO } from '@/utils/dateUtils';

const unitKey = (m: MetricModule): keyof UnitTotals => (m === 'area' ? 'areaUnits' : m === 'hedgerow' ? 'hedgerowUnits' : 'watercourseUnits');

export const Monitoring: React.FC = () => {
  const { user } = useAuth();
  const {
    selectedSite, habitats, monitoringSurveys, metricHistory, metricRuns, year0Baselines, surveySchedules, loopConfig,
    addMonitoringSurvey, logFormImport,
  } = useSiteContext();
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [open, setOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ surveyDate: getTodayISO(), surveyor: user?.fullName ?? '', monitoringYear: 1, linkedScheduleId: '', methodology: 'Defra condition assessment sheets', weatherConditions: '', speciesObservations: '', ecologicalFindings: '', followUpObservations: '' });
  const [conditions, setConditions] = useState<Record<string, HabitatCondition>>({});

  const siteId = selectedSite?.siteId ?? '';
  const parcels = useMemo(() => habitats.filter((h) => h.siteId === siteId), [habitats, siteId]);
  const surveys = monitoringSurveys.filter((m) => m.siteId === siteId);
  const latest = surveys[surveys.length - 1];
  const points = metricHistory.filter((p) => p.siteId === siteId);
  const baselineRun = metricRuns.find((m) => m.siteId === siteId && m.kind === 'baseline');
  const year0 = year0Baselines[siteId];
  const openSurveyObligations = surveySchedules.filter((s) => s.siteId === siteId && s.obligationType === 'survey' && s.status !== 'Completed');

  const trajectory = useMemo(() => {
    if (!latest) return null;
    return runTrajectory(
      parcels
        .filter((p) => p.intervention !== 'lose')
        .map((p) => ({
          parcelId: p.id, label: p.parcelCode, ukHabCode: p.ukHabCode, baselineCondition: p.baselineCondition, intervention: p.intervention,
          targetUkHabCode: p.targetUkHabCode, targetCondition: p.targetCondition, observedCondition: p.currentCondition, monitoringYear: latest.monitoringYear,
        })),
      loopConfig.yearsToTargetMultipliers
    );
  }, [latest, parcels, loopConfig]);

  const previewTotals = useMemo(() => {
    const t: UnitTotals = { areaUnits: 0, hedgerowUnits: 0, watercourseUnits: 0 };
    for (const p of parcels) {
      const c = conditions[p.id] ?? p.currentCondition;
      const u = observedParcelUnits({ module: p.module, ukHabCode: p.ukHabCode, targetUkHabCode: p.targetUkHabCode, intervention: p.intervention, measurement: p.measurementValue, strategicSignificance: p.strategicSignificance, distinctiveness: p.distinctiveness }, c);
      t[unitKey(p.module)] = Math.round((t[unitKey(p.module)] + u) * 100) / 100;
    }
    return t;
  }, [parcels, conditions]);

  if (!selectedSite) return <NoSiteSelected canCreate={can(user, 'site.create')} />;
  const canRecord = can(user, 'monitoring.record', selectedSite);
  const inPhaseB = selectedSite.currentPhase === 'Phase B – Monitoring and Compliance';

  const openForm = () => {
    const nextYear = Math.min(selectedSite.monitoringTermYears, (latest?.monitoringYear ?? 0) + 1);
    const obligation = openSurveyObligations.find((o) => o.monitoringYear >= nextYear) ?? openSurveyObligations[0];
    setForm((f) => ({ ...f, monitoringYear: obligation?.monitoringYear ?? nextYear, linkedScheduleId: obligation?.scheduleId ?? '', surveyDate: getTodayISO() }));
    setConditions(Object.fromEntries(parcels.map((p) => [p.id, p.currentCondition])));
    setOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await addMonitoringSurvey({
      siteId: selectedSite.siteId,
      surveyDate: form.surveyDate,
      surveyor: form.surveyor,
      monitoringYear: Number(form.monitoringYear),
      parcelConditions: parcels.filter((p) => p.intervention !== 'lose').map((p) => ({ parcelId: p.id, condition: conditions[p.id] ?? p.currentCondition })),
      methodology: form.methodology,
      weatherConditions: form.weatherConditions,
      speciesObservations: form.speciesObservations.split(/\n|;/).map((s) => s.trim()).filter(Boolean),
      ecologicalFindings: form.ecologicalFindings,
      followUpObservations: form.followUpObservations,
      linkedScheduleId: form.linkedScheduleId || undefined,
    });
    setBusy(false);
    setMessage({ kind: res.success ? 'success' : 'error', text: res.message });
    if (res.success) setOpen(false);
  };

  if (!inPhaseB) {
    return (
      <EmptyState
        icon={Activity}
        title={`${selectedSite.siteName} is still in Phase A`}
        description="Monitoring starts once the site moves to Phase B and its baseline is locked as Year 0."
        action={<Link to="/feasibility"><Button>Go to Feasibility &amp; carry-forward</Button></Link>}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {MODULES.filter((m) => (baselineRun?.result.output.totals[m].meetsTarget ?? null) !== null).map((m) => {
          const base = year0 ? year0[unitKey(m)] : 0;
          const observed = latest ? latest[unitKey(m)] : base;
          const target = baselineRun?.result.output.totals[m].post ?? 0;
          const pct = base > 0 ? Math.round(((observed - base) / base) * 1000) / 10 : null;
          const meets = pct !== null && pct >= NET_GAIN_TARGET;
          return (
            <Card key={m}>
              <CardContent className="space-y-1 p-5">
                <div className="text-xs font-semibold uppercase text-[#64748B]">{MODULE_LABELS[m]}</div>
                <div className="text-3xl font-bold text-[#173C2B]">{observed}</div>
                <div className="text-xs text-[#64748B]">Year 0: {base} · Planned target: {target}</div>
                <div className={`text-sm font-semibold ${meets ? 'text-emerald-700' : 'text-amber-800'}`}>
                  {pct === null ? 'n/a' : `${pct >= 0 ? '+' : ''}${pct}% vs Year 0`} {latest ? `(Year ${latest.monitoringYear})` : '(no survey yet)'}
                </div>
                <div className="text-[11px] text-[#64748B]">{meets ? `Meets the ${NET_GAIN_TARGET}% net gain` : `Below ${NET_GAIN_TARGET}% net gain so far`}</div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Biodiversity unit trajectory</CardTitle>
            <CardDescription>Observed units at each survey against the planned post-intervention target.</CardDescription>
          </div>
          {canRecord && (
            <Button onClick={openForm}>
              <Plus className="h-4 w-4" /> Record monitoring survey
            </Button>
          )}
        </CardHeader>
        <CardContent>
          <BiodiversityMetricChart points={points} />
        </CardContent>
      </Card>

      {trajectory && latest && (
        <Card>
          <CardHeader>
            <CardTitle>Habitat condition trajectory — Year {latest.monitoringYear}</CardTitle>
            <CardDescription>Each parcel&apos;s observed condition against the expected curve to its target condition.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Parcel</TableHead>
                  <TableHead>Year 0</TableHead>
                  <TableHead>Observed</TableHead>
                  <TableHead className="text-right">Expected score</TableHead>
                  <TableHead className="text-right">Observed score</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Target reached</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {trajectory.output.parcels.map((r) => {
                  const p = parcels.find((x) => x.id === r.parcelId)!;
                  return (
                    <TableRow key={r.parcelId}>
                      <TableCell className="text-xs font-medium">{r.label}</TableCell>
                      <TableCell><StatusBadge status={p.baselineCondition} /></TableCell>
                      <TableCell><StatusBadge status={p.currentCondition} /></TableCell>
                      <TableCell className="text-right text-xs">{r.expectedScore}</TableCell>
                      <TableCell className="text-right text-xs">{r.observedScore}</TableCell>
                      <TableCell><StatusBadge status={r.status} /></TableCell>
                      <TableCell className="text-xs">{r.projectedTargetYear === null ? 'Not improving' : r.projectedTargetYear <= latest.monitoringYear ? 'Reached' : `≈ Year ${r.projectedTargetYear}`}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <EngineResultPanel result={{ engineName: 'Habitat Trajectory', engineVersion: TRAJECTORY_ENGINE_VERSION, score: trajectory.score, band: trajectory.band, confidence: trajectory.confidence, reasons: trajectory.reasons.length ? trajectory.reasons : ['All parcels are at or ahead of the expected condition.'], warnings: trajectory.warnings }} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Monitoring surveys</CardTitle>
        </CardHeader>
        <CardContent>
          {surveys.length === 0 ? (
            <EmptyState icon={Activity} title="No monitoring surveys yet" description="Record the Year 1 condition survey when it is carried out." action={canRecord ? <Button onClick={openForm}>Record monitoring survey</Button> : undefined} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Year</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Surveyor</TableHead>
                  <TableHead className="text-right">Area</TableHead>
                  <TableHead className="text-right">Hedgerow</TableHead>
                  <TableHead className="text-right">Watercourse</TableHead>
                  <TableHead>Findings</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...surveys].reverse().map((s) => (
                  <TableRow key={s.surveyId}>
                    <TableCell className="font-semibold">Year {s.monitoringYear}</TableCell>
                    <TableCell className="text-xs">{formatDateUK(s.surveyDate)}</TableCell>
                    <TableCell className="text-xs">{s.surveyor}</TableCell>
                    <TableCell className="text-right text-xs">{s.areaUnits}</TableCell>
                    <TableCell className="text-right text-xs">{s.hedgerowUnits}</TableCell>
                    <TableCell className="text-right text-xs">{s.watercourseUnits}</TableCell>
                    <TableCell className="max-w-xs text-xs">{s.keyObservations || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={open} onClose={() => setOpen(false)} title="Record monitoring survey" description="The Year 0 baseline is never changed; units are recalculated from the observed conditions." maxWidthClass="max-w-3xl">
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="ms-date">Survey date *</Label>
              <Input id="ms-date" type="date" max={getTodayISO()} value={form.surveyDate} onChange={(e) => setForm((f) => ({ ...f, surveyDate: e.target.value }))} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-year">Monitoring year *</Label>
              <Input id="ms-year" type="number" min="1" max={selectedSite.monitoringTermYears} value={form.monitoringYear} onChange={(e) => setForm((f) => ({ ...f, monitoringYear: Number(e.target.value) }))} required />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ms-link">Completes obligation</Label>
              <Select id="ms-link" value={form.linkedScheduleId} onChange={(e) => setForm((f) => ({ ...f, linkedScheduleId: e.target.value }))}>
                <option value="">Match by monitoring year</option>
                {openSurveyObligations.map((o) => <option key={o.scheduleId} value={o.scheduleId}>{o.surveyName} — due {formatDateUK(o.dueDate)}</option>)}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ms-surveyor">Surveyor *</Label>
              <Input id="ms-surveyor" value={form.surveyor} onChange={(e) => setForm((f) => ({ ...f, surveyor: e.target.value }))} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-method">Methodology</Label>
              <Input id="ms-method" value={form.methodology} onChange={(e) => setForm((f) => ({ ...f, methodology: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-weather">Weather</Label>
              <Input id="ms-weather" value={form.weatherConditions} onChange={(e) => setForm((f) => ({ ...f, weatherConditions: e.target.value }))} />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-[#173C2B]">Observed condition per parcel</h4>
              <Button type="button" size="sm" variant="outline" onClick={() => setCsvOpen(true)}>
                <FileUp className="h-3.5 w-3.5" /> Load from CSV
              </Button>
            </div>
            <div className="max-h-72 space-y-1.5 overflow-auto rounded-md border border-[#E2E8E3] p-2">
              {parcels.filter((p) => p.intervention !== 'lose').map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 text-xs">
                  <span className="flex-1">
                    <span className="font-medium">{p.parcelCode}</span> · {p.measurementValue} {p.unit} · Year 0 {p.baselineCondition}
                    {p.targetCondition && <> · target {p.targetCondition}</>}
                  </span>
                  <Select aria-label={`Condition of ${p.parcelCode}`} className="h-8 w-36 text-xs" value={conditions[p.id] ?? p.currentCondition} onChange={(e) => setConditions((c) => ({ ...c, [p.id]: e.target.value as HabitatCondition }))}>
                    {HABITAT_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </Select>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {MODULES.map((m) => (
                <div key={m} className="rounded bg-[#F7F9F6] px-2 py-1.5">
                  {MODULE_LABELS[m]}: <strong>{previewTotals[unitKey(m)]}</strong>
                  {year0 && <span className="text-[#64748B]"> (Year 0 {year0[unitKey(m)]})</span>}
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ms-species">Species observations</Label>
              <Textarea id="ms-species" value={form.speciesObservations} onChange={(e) => setForm((f) => ({ ...f, speciesObservations: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-findings">Findings</Label>
              <Textarea id="ms-findings" value={form.ecologicalFindings} onChange={(e) => setForm((f) => ({ ...f, ecologicalFindings: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-follow">Follow-up actions</Label>
              <Textarea id="ms-follow" value={form.followUpObservations} onChange={(e) => setForm((f) => ({ ...f, followUpObservations: e.target.value }))} />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-[#E2E8E3] pt-4">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save monitoring survey'}</Button>
          </div>
        </form>
      </Dialog>

      <CsvImportDialog
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        template="monitoring_survey"
        parse={parseMonitoringCsv}
        description="Rows are matched to parcels by their code (e.g. P01). Unmatched codes are reported."
        commitLabel="Load conditions into the form"
        onCommit={async (rows, meta) => {
          const byCode = new Map(parcels.map((p) => [p.parcelCode.split(/\s+/)[0].toUpperCase(), p.id]));
          const unmatched = rows.filter((r) => !byCode.has(r.parcelCode)).map((r) => r.parcelCode);
          if (unmatched.length === rows.length) return { success: false, message: `No rows matched a parcel code (${unmatched.join(', ')}).` };
          setConditions((c) => {
            const next = { ...c };
            for (const r of rows) {
              const id = byCode.get(r.parcelCode);
              if (id) next[id] = r.condition;
            }
            return next;
          });
          await logFormImport(selectedSite.siteId, 'monitoring_survey', { ...meta, rejected: [...meta.rejected, ...unmatched.map((u) => `Unknown parcel code ${u}`)] }, rows.length - unmatched.length);
          setMessage({ kind: 'info', text: `${rows.length - unmatched.length} condition(s) loaded${unmatched.length ? `; unknown parcel codes: ${unmatched.join(', ')}` : ''}.` });
          return { success: true, message: 'Loaded.' };
        }}
      />
    </div>
  );
};
