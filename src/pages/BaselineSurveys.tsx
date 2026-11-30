import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardList, FileUp, Lock, Plus, Trash2, Upload } from 'lucide-react';
import { CsvImportDialog } from '@/components/csv/CsvImportDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Banner, EmptyState, EngineResultPanel, NoSiteSelected, type BannerMessage } from '@/components/ui/feedback';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { findHabitat, habitatLabel, habitatsForCategory, moduleForCategory, UKHAB_HABITATS } from '@/config/habitatLookup';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { METRIC_ENGINE_VERSION, MODULE_LABELS, MODULES, NET_GAIN_TARGET, runBiodiversityMetric } from '@/engines/metric/biodiversityMetricEngine';
import { can } from '@/services/accessControl';
import { parseParcelsCsv, type ParcelRow } from '@/services/csvImportService';
import { validateBaseline, type BaselineSurveyInput } from '@/services/siteRepository';
import {
  HABITAT_CATEGORIES,
  HABITAT_CONDITIONS,
  INTERVENTION_LABELS,
  type BaselineSurveyStatus,
  type HabitatCategory,
  type HabitatCondition,
  type InterventionType,
  type StrategicSignificance,
} from '@/types/ecological';
import { formatDateTimeUK, formatDateUK, getTodayISO } from '@/utils/dateUtils';
import { parseGeometryText, readFileText } from '@/utils/geo';

type Row = ParcelRow & { geometryMeasurement?: number };

let rowSeq = 0;
const newRow = (category: HabitatCategory = 'Grassland'): Row => {
  const first = habitatsForCategory(category)[0];
  rowSeq += 1;
  return {
    id: `row-${Date.now()}-${rowSeq}`,
    habitatType: category,
    ukHabClassification: first ? habitatLabel(first) : '',
    measurementValue: 0,
    unit: moduleForCategory(category) === 'area' ? 'hectares' : 'km',
    condition: first && !first.conditionAssessed ? 'N/A' : 'Moderate',
    distinctiveness: first?.distinctiveness ?? 'Low',
    strategicSignificance: 'Low',
    intervention: 'retain',
    observations: '',
  };
};

export const BaselineSurveys: React.FC = () => {
  const { user } = useAuth();
  const { selectedSite, baselineSurveys, metricRuns, saveBaselineSurvey, logFormImport, loopConfig } = useSiteContext();
  const canRecord = can(user, 'baseline.record', selectedSite);
  const baseline = baselineSurveys.find((b) => b.siteId === selectedSite?.siteId);
  const baselineRun = metricRuns.find((m) => m.siteId === selectedSite?.siteId && m.kind === 'baseline');
  const locked = selectedSite?.currentPhase === 'Phase B – Monitoring and Compliance';

  const [editing, setEditing] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    surveyDate: getTodayISO(),
    surveyor: user?.fullName ?? '',
    methodology: 'UKHab Classification with Defra statutory metric condition assessment sheets',
    weatherConditions: '',
    status: 'Completed' as BaselineSurveyStatus,
    speciesObservations: '',
    findings: '',
  });
  const [rows, setRows] = useState<Row[]>([newRow()]);

  // Reset the form whenever the selected site changes.
  useEffect(() => {
    setEditing(false);
    setMessage(null);
  }, [selectedSite?.siteId]);

  const startEditing = () => {
    if (baseline) {
      setForm({
        surveyDate: baseline.surveyDate,
        surveyor: baseline.surveyor,
        methodology: baseline.methodology,
        weatherConditions: baseline.weatherConditions,
        status: baseline.status,
        speciesObservations: baseline.speciesObservations.join('\n'),
        findings: baseline.findings,
      });
      setRows(baseline.habitats.map((h) => ({ ...h })));
    } else {
      setRows([newRow()]);
    }
    setEditing(true);
  };

  const input: BaselineSurveyInput | null = selectedSite
    ? {
        siteId: selectedSite.siteId,
        ...form,
        speciesObservations: form.speciesObservations.split(/\n|;/).map((s) => s.trim()).filter(Boolean),
        habitats: rows.map((r) => ({ ...r, measurementValue: Number(r.measurementValue) })),
      }
    : null;

  // Live engine preview while the user edits.
  const validation = useMemo(() => (input ? validateBaseline(input, selectedSite?.areaHectares) : null), [input, selectedSite?.areaHectares]);
  const preview = useMemo(() => {
    if (!input) return null;
    return runBiodiversityMetric({
      parcels: input.habitats.map((h, i) => {
        const habitat = findHabitat(h.ukHabClassification);
        const target = findHabitat(h.targetUkHabClassification);
        return {
          parcelId: h.id,
          label: `P${String(i + 1).padStart(2, '0')} ${habitat?.name ?? h.ukHabClassification}`,
          module: moduleForCategory(h.habitatType),
          ukHabCode: habitat?.code ?? h.ukHabClassification,
          measurement: Number(h.measurementValue) || 0,
          condition: h.condition,
          strategicSignificance: h.strategicSignificance,
          distinctiveness: h.distinctiveness,
          intervention: h.intervention ?? 'retain',
          targetUkHabCode: target?.code,
          targetCondition: h.targetCondition,
        };
      }),
      spatialRisk: selectedSite?.deliversOffSiteUnits ? selectedSite.offSiteSpatialRisk : undefined,
      yearsToTargetMultipliers: loopConfig.yearsToTargetMultipliers,
    });
  }, [input, selectedSite?.deliversOffSiteUnits, selectedSite?.offSiteSpatialRisk, loopConfig]);

  if (!selectedSite) return <NoSiteSelected canCreate={can(user, 'site.create')} />;

  const updateRow = (id: string, patch: Partial<Row>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const changeCategory = (row: Row, category: HabitatCategory) => {
    const first = habitatsForCategory(category)[0];
    updateRow(row.id, {
      habitatType: category,
      unit: moduleForCategory(category) === 'area' ? 'hectares' : 'km',
      ukHabClassification: first ? habitatLabel(first) : '',
      distinctiveness: first?.distinctiveness ?? 'Low',
      condition: first && !first.conditionAssessed ? 'N/A' : row.condition === 'N/A' ? 'Moderate' : row.condition,
      targetUkHabClassification: undefined,
    });
  };

  const onGeometry = async (row: Row, file: File | undefined) => {
    if (!file) return;
    try {
      const g = parseGeometryText(await readFileText(file), file.name);
      const measure = row.unit === 'hectares' ? g.areaHectares : g.lengthKm;
      updateRow(row.id, {
        geometryGeoJSON: g.text,
        geometryMeasurement: measure,
        measurementValue: Number(row.measurementValue) > 0 ? row.measurementValue : measure,
      });
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Geometry could not be read.' });
    }
  };

  const submit = async () => {
    if (!input) return;
    setBusy(true);
    const res = await saveBaselineSurvey(input);
    setBusy(false);
    setMessage({ kind: res.success ? 'success' : 'error', text: res.message });
    if (res.success) setEditing(false);
  };

  const errorsFor = (rowId: string) => validation?.errors.filter((e) => e.rowId === rowId) ?? [];
  const warningsFor = (rowId: string) => validation?.warnings.filter((e) => e.rowId === rowId) ?? [];

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Phase A – Baseline Ecological Survey</CardTitle>
            <CardDescription>
              Recorded directly into the persistent site record for {selectedSite.siteName} ({selectedSite.siteId}). Units are
              calculated by the biodiversity metric engine — never typed in.
            </CardDescription>
          </div>
          {canRecord && !locked && !editing && (
            <Button onClick={startEditing}>
              <Plus className="h-4 w-4" /> {baseline ? 'Update baseline survey' : 'Record baseline survey'}
            </Button>
          )}
          {locked && (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#E8F3E9] px-3 py-1.5 text-xs font-medium text-[#173C2B]">
              <Lock className="h-3.5 w-3.5" /> Locked as the Year 0 baseline (Phase B)
            </span>
          )}
        </CardHeader>
        <CardContent>
          {!baseline && !editing && (
            <EmptyState
              icon={ClipboardList}
              title="No baseline survey yet"
              description={canRecord ? 'Record the habitat parcels found on site, or import them from a CSV.' : 'The baseline survey has not been recorded yet.'}
              action={canRecord ? <Button onClick={startEditing}>Record baseline survey</Button> : undefined}
            />
          )}

          {baseline && !editing && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                <div><div className="text-xs text-[#64748B]">Survey date</div>{formatDateUK(baseline.surveyDate)}</div>
                <div><div className="text-xs text-[#64748B]">Surveyor</div>{baseline.surveyor}</div>
                <div><div className="text-xs text-[#64748B]">Status</div><StatusBadge status={baseline.status} /></div>
                <div><div className="text-xs text-[#64748B]">Version</div>{baseline.versionNumber}</div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {MODULES.map((m) => (
                  <div key={m} className="rounded-md border border-[#E2E8E3] bg-[#F7F9F6] p-3">
                    <div className="text-xs text-[#64748B]">{MODULE_LABELS[m]} (baseline)</div>
                    <div className="text-2xl font-bold text-[#173C2B]">
                      {m === 'area' ? baseline.areaUnits : m === 'hedgerow' ? baseline.hedgerowUnits : baseline.watercourseUnits}
                    </div>
                    {baselineRun && baselineRun.result.output.totals[m].meetsTarget !== null && (
                      <div className="text-xs text-[#64748B]">
                        Planned: {baselineRun.result.output.totals[m].post} ({baselineRun.result.output.totals[m].percent ?? 'n/a'}%)
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Parcel</TableHead>
                    <TableHead>Habitat</TableHead>
                    <TableHead>Measure</TableHead>
                    <TableHead>Condition</TableHead>
                    <TableHead>Distinctiveness</TableHead>
                    <TableHead>Plan</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {baseline.habitats.map((h, i) => (
                    <TableRow key={h.id}>
                      <TableCell className="text-xs font-medium">P{String(i + 1).padStart(2, '0')}</TableCell>
                      <TableCell className="text-xs">{h.ukHabClassification}</TableCell>
                      <TableCell className="text-xs">{h.measurementValue} {h.unit}</TableCell>
                      <TableCell><StatusBadge status={h.condition} /></TableCell>
                      <TableCell className="text-xs">{h.distinctiveness}</TableCell>
                      <TableCell className="text-xs">
                        {INTERVENTION_LABELS[h.intervention ?? 'retain']}
                        {h.targetUkHabClassification && <div className="text-[#64748B]">→ {h.targetUkHabClassification} ({h.targetCondition ?? 'Moderate'})</div>}
                      </TableCell>
                      <TableCell className="text-right text-xs font-semibold">{h.units}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {baselineRun && (
                <EngineResultPanel
                  result={{
                    engineName: 'Biodiversity Metric',
                    engineVersion: baselineRun.result.engineVersion,
                    band: baselineRun.result.band,
                    confidence: baselineRun.result.confidence,
                    reasons: [
                      ...baselineRun.result.reasons,
                      ...baselineRun.result.output.tradingRules.map((t) => `Trading rule (${t.label}): ${t.satisfied ? 'satisfied' : 'NOT satisfied'} — ${t.explanation}`),
                    ],
                    warnings: baselineRun.result.warnings,
                  }}
                />
              )}
              {(baseline.speciesObservations.length > 0 || baseline.findings) && (
                <div className="grid gap-3 text-sm md:grid-cols-2">
                  <div className="rounded-md border border-[#E2E8E3] p-3">
                    <div className="text-xs font-semibold uppercase text-[#64748B]">Species observations</div>
                    <ul className="mt-1 list-disc pl-5 text-xs">{baseline.speciesObservations.map((s) => <li key={s}>{s}</li>)}</ul>
                  </div>
                  <div className="rounded-md border border-[#E2E8E3] p-3">
                    <div className="text-xs font-semibold uppercase text-[#64748B]">Findings</div>
                    <p className="mt-1 text-xs">{baseline.findings || '—'}</p>
                  </div>
                </div>
              )}
              {baseline.previousVersions.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer font-semibold text-[#173C2B]">Earlier versions ({baseline.previousVersions.length})</summary>
                  <ul className="mt-2 space-y-1">
                    {[...baseline.previousVersions].reverse().map((v) => (
                      <li key={v.versionNumber} className="rounded bg-[#F7F9F6] px-2 py-1">
                        <strong>{v.versionNumber}</strong> — surveyed {formatDateUK(v.surveyDate)} by {v.surveyor}; superseded {formatDateTimeUK(v.savedAt)} by {v.savedBy}; {v.habitats.length} parcel(s)
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          {editing && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="bs-date">Survey date *</Label>
                  <Input id="bs-date" type="date" max={getTodayISO()} value={form.surveyDate} onChange={(e) => setForm((f) => ({ ...f, surveyDate: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bs-surveyor">Surveyor *</Label>
                  <Input id="bs-surveyor" value={form.surveyor} onChange={(e) => setForm((f) => ({ ...f, surveyor: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bs-weather">Weather</Label>
                  <Input id="bs-weather" value={form.weatherConditions} onChange={(e) => setForm((f) => ({ ...f, weatherConditions: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bs-status">Status</Label>
                  <Select id="bs-status" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as BaselineSurveyStatus }))}>
                    <option value="Completed">Completed</option>
                    <option value="In Progress">In Progress</option>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bs-method">Methodology</Label>
                <Input id="bs-method" value={form.methodology} onChange={(e) => setForm((f) => ({ ...f, methodology: e.target.value }))} />
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-[#173C2B]">Habitat parcels</h4>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => setCsvOpen(true)}>
                      <FileUp className="h-3.5 w-3.5" /> Import parcels CSV
                    </Button>
                    <Button type="button" size="sm" variant="secondary" onClick={() => setRows((r) => [...r, newRow()])}>
                      <Plus className="h-3.5 w-3.5" /> Add parcel
                    </Button>
                  </div>
                </div>

                {rows.map((row, i) => {
                  const habitatOptions = habitatsForCategory(row.habitatType);
                  const current = findHabitat(row.ukHabClassification);
                  const planned = row.intervention === 'enhance' || row.intervention === 'create';
                  const targetOptions = UKHAB_HABITATS.filter((h) => h.module === moduleForCategory(row.habitatType));
                  const previewRow = preview?.output.parcels.find((p) => p.parcelId === row.id);
                  const errs = errorsFor(row.id);
                  const warns = warningsFor(row.id);
                  return (
                    <div key={row.id} className={`rounded-md border p-3 ${errs.length ? 'border-red-300 bg-red-50/40' : 'border-[#E2E8E3]'}`}>
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#173C2B]">
                          Parcel P{String(i + 1).padStart(2, '0')}
                          {previewRow && (
                            <span className="ml-2 rounded bg-[#245C42] px-1.5 py-0.5 text-[10px] text-white">
                              {previewRow.baselineUnits} units{planned ? ` → ${previewRow.postUnits}` : ''}
                            </span>
                          )}
                        </span>
                        <button type="button" className="text-red-700 hover:text-red-900 cursor-pointer disabled:opacity-40" disabled={rows.length === 1} onClick={() => setRows((r) => r.filter((x) => x.id !== row.id))} aria-label={`Remove parcel ${i + 1}`}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                        <div className="space-y-1">
                          <Label className="text-xs">Type</Label>
                          <Select aria-label={`Parcel ${i + 1} type`} value={row.habitatType} onChange={(e) => changeCategory(row, e.target.value as HabitatCategory)}>
                            {HABITAT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                          </Select>
                        </div>
                        <div className="space-y-1 lg:col-span-2">
                          <Label className="text-xs">UKHab habitat</Label>
                          <Select
                            aria-label={`Parcel ${i + 1} UKHab habitat`}
                            value={current ? habitatLabel(current) : row.ukHabClassification}
                            onChange={(e) => {
                              const h = findHabitat(e.target.value);
                              updateRow(row.id, {
                                ukHabClassification: e.target.value,
                                distinctiveness: h?.distinctiveness ?? row.distinctiveness,
                                condition: h && !h.conditionAssessed ? 'N/A' : row.condition === 'N/A' ? 'Moderate' : row.condition,
                              });
                            }}
                          >
                            {habitatOptions.map((h) => <option key={h.code} value={habitatLabel(h)}>{habitatLabel(h)} ({h.distinctiveness})</option>)}
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">{row.unit === 'hectares' ? 'Area (ha)' : 'Length (km)'}</Label>
                          <Input aria-label={`Parcel ${i + 1} ${row.unit === 'hectares' ? 'area in hectares' : 'length in km'}`} type="number" min="0" step="0.001" value={row.measurementValue || ''} onChange={(e) => updateRow(row.id, { measurementValue: Number(e.target.value) })} />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Condition</Label>
                          <Select aria-label={`Parcel ${i + 1} condition`} value={row.condition} onChange={(e) => updateRow(row.id, { condition: e.target.value as HabitatCondition })}>
                            {HABITAT_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Strategic significance</Label>
                          <Select aria-label={`Parcel ${i + 1} strategic significance`} value={row.strategicSignificance} onChange={(e) => updateRow(row.id, { strategicSignificance: e.target.value as StrategicSignificance })}>
                            <option value="Low">Low (×1.0)</option>
                            <option value="Medium">Medium (×1.1)</option>
                            <option value="High">High (×1.15)</option>
                          </Select>
                        </div>
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                        <div className="space-y-1">
                          <Label className="text-xs">Plan</Label>
                          <Select aria-label={`Parcel ${i + 1} plan`} value={row.intervention ?? 'retain'} onChange={(e) => {
                            const intervention = e.target.value as InterventionType;
                            const plannedNow = intervention === 'enhance' || intervention === 'create';
                            updateRow(row.id, { intervention, targetCondition: plannedNow ? row.targetCondition ?? 'Moderate' : undefined });
                          }}>
                            {(Object.keys(INTERVENTION_LABELS) as InterventionType[]).map((k) => <option key={k} value={k}>{INTERVENTION_LABELS[k]}</option>)}
                          </Select>
                        </div>
                        {planned && (
                          <>
                            <div className="space-y-1 lg:col-span-2">
                              <Label className="text-xs">Target habitat</Label>
                              <Select aria-label={`Parcel ${i + 1} target habitat`} value={row.targetUkHabClassification ?? ''} onChange={(e) => updateRow(row.id, { targetUkHabClassification: e.target.value || undefined })}>
                                <option value="">{row.intervention === 'enhance' ? 'Same habitat (condition uplift)' : 'Choose…'}</option>
                                {targetOptions.map((h) => <option key={h.code} value={habitatLabel(h)}>{habitatLabel(h)} ({h.distinctiveness})</option>)}
                              </Select>
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Target condition</Label>
                              <Select aria-label={`Parcel ${i + 1} target condition`} value={row.targetCondition ?? 'Moderate'} onChange={(e) => updateRow(row.id, { targetCondition: e.target.value as HabitatCondition })}>
                                {HABITAT_CONDITIONS.filter((c) => c !== 'N/A').map((c) => <option key={c} value={c}>{c}</option>)}
                              </Select>
                            </div>
                          </>
                        )}
                        <div className={`space-y-1 ${planned ? 'lg:col-span-2' : 'lg:col-span-5'}`}>
                          <Label className="text-xs">Observations</Label>
                          <Input aria-label={`Parcel ${i + 1} observations`} value={row.observations} onChange={(e) => updateRow(row.id, { observations: e.target.value })} />
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                        <label className="inline-flex cursor-pointer items-center gap-1 text-[#245C42] hover:underline">
                          <Upload className="h-3.5 w-3.5" /> {row.geometryGeoJSON ? 'Replace parcel geometry' : 'Add parcel geometry (GeoJSON/KML)'}
                          <input type="file" accept=".geojson,.json,.kml" className="sr-only" onChange={(e) => void onGeometry(row, e.target.files?.[0])} />
                        </label>
                        {row.geometryMeasurement !== undefined && <span className="text-[#64748B]">Mapped: {row.geometryMeasurement} {row.unit}</span>}
                      </div>
                      {(errs.length > 0 || warns.length > 0) && (
                        <ul className="mt-2 space-y-0.5 text-xs">
                          {errs.map((e, k) => <li key={`e${k}`} className="text-red-800">✕ {e.message}</li>)}
                          {warns.map((w, k) => <li key={`w${k}`} className="text-amber-800">! {w.message}</li>)}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="bs-species">Species observations (one per line)</Label>
                  <Textarea id="bs-species" value={form.speciesObservations} onChange={(e) => setForm((f) => ({ ...f, speciesObservations: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bs-findings">Findings</Label>
                  <Textarea id="bs-findings" value={form.findings} onChange={(e) => setForm((f) => ({ ...f, findings: e.target.value }))} />
                </div>
              </div>

              {preview && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Live result (updates as you type)</div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {MODULES.filter((m) => preview.output.totals[m].meetsTarget !== null).map((m) => {
                      const t = preview.output.totals[m];
                      return (
                        <div key={m} className="rounded-md border border-[#E2E8E3] bg-white p-3">
                          <div className="text-xs text-[#64748B]">{MODULE_LABELS[m]}</div>
                          <div className="text-lg font-bold text-[#173C2B]">{t.baseline} → {t.post}</div>
                          <div className={`text-xs ${t.meetsTarget ? 'text-emerald-700' : 'text-amber-800'}`}>
                            {t.percent === null ? 'New units only' : `${t.percent >= 0 ? '+' : ''}${t.percent}%`} (target {NET_GAIN_TARGET}%)
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <EngineResultPanel
                    compact
                    result={{
                      engineName: 'Biodiversity Metric',
                      engineVersion: METRIC_ENGINE_VERSION,
                      band: preview.band,
                      confidence: preview.confidence,
                      reasons: preview.reasons,
                      warnings: [...(validation?.warnings.filter((w) => !w.rowId).map((w) => w.message) ?? []), ...preview.warnings],
                    }}
                  />
                </div>
              )}

              {validation && validation.errors.some((e) => !e.rowId) && (
                <Banner message={{ kind: 'error', text: validation.errors.filter((e) => !e.rowId).map((e) => e.message).join(' ') }} />
              )}

              <div className="flex justify-end gap-2 border-t border-[#E2E8E3] pt-4">
                <Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
                <Button onClick={() => void submit()} disabled={busy || !validation?.valid}>
                  {busy ? 'Saving…' : baseline ? 'Save new baseline version' : 'Save baseline survey'}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <CsvImportDialog
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        template="habitat_parcels"
        parse={parseParcelsCsv}
        description="Valid rows replace the parcels in the form. Review them, then save the survey."
        commitLabel="Load valid rows into the form"
        onCommit={async (parsedRows, meta) => {
          setRows(parsedRows.map((r) => ({ ...r })));
          await logFormImport(selectedSite.siteId, 'habitat_parcels', meta, parsedRows.length);
          setMessage({ kind: 'info', text: `${parsedRows.length} parcel(s) loaded from ${meta.fileName}. Check them and save the survey.` });
          return { success: true, message: 'Loaded.' };
        }}
      />
    </div>
  );
};
