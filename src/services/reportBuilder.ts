import { findHabitat } from '@/config/habitatLookup';
import { FEASIBILITY_ENGINE_VERSION } from '@/engines/feasibility/habitatSuitabilityEngine';
import {
  METRIC_CONFIG_VERIFIED,
  METRIC_ENGINE_VERSION,
  MODULE_LABELS,
  MODULES,
  NET_GAIN_TARGET,
} from '@/engines/metric/biodiversityMetricEngine';
import { REGULATORY_ENGINE_VERSION } from '@/engines/regulatory/regulatoryPathwayEngine';
import { computeStatus, SCHEDULER_ENGINE_VERSION } from '@/engines/scheduler/obligationScheduler';
import { runTrajectory, TRAJECTORY_ENGINE_VERSION } from '@/engines/trajectory/habitatTrajectoryEngine';
import type { Transaction } from '@/storage/DataStore';
import type {
  BaselineSurvey,
  FeasibilityAssessment,
  GeneratedReport,
  HabitatParcel,
  MonitoringSurvey,
  RegulatoryRequirement,
  ReportType,
  SiteRecord,
  SpeciesRecord,
  SurveyScheduleItem,
} from '@/types/ecological';
import { INTERVENTION_LABELS } from '@/types/ecological';
import { formatDateUK, getTodayISO } from '@/utils/dateUtils';
import type { MetricRunDoc } from './siteRepository';

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const STYLE = `
  body{font-family:Inter,Segoe UI,Arial,sans-serif;color:#24332B;max-width:960px;margin:24px auto;padding:0 20px;line-height:1.5}
  h1{color:#173C2B;font-size:22px;margin:0 0 4px} h2{color:#173C2B;font-size:16px;margin:24px 0 8px;border-bottom:2px solid #E8F3E9;padding-bottom:4px}
  table{border-collapse:collapse;width:100%;font-size:12px;margin:8px 0} th,td{border:1px solid #E2E8E3;padding:6px 8px;text-align:left;vertical-align:top}
  th{background:#F7F9F6;color:#64748B;text-transform:uppercase;font-size:10px;letter-spacing:.04em}
  .meta{font-size:12px;color:#64748B} .box{background:#F7F9F6;border:1px solid #E2E8E3;border-radius:6px;padding:10px 12px;margin:8px 0;font-size:13px}
  .warn{background:#FFFBEB;border-color:#FDE68A;color:#78350F} .ok{color:#047857;font-weight:600} .bad{color:#B91C1C;font-weight:600}
  ul{margin:4px 0 8px 18px;padding:0;font-size:13px} .num{text-align:right}
`;

function table(headers: string[], rows: Array<Array<string | number>>, numericFrom = Infinity): string {
  if (!rows.length) return '<p class="meta">No records.</p>';
  return `<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c, i) => `<td${i >= numericFrom ? ' class="num"' : ''}>${escapeHtml(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

function list(items: string[]): string {
  return items.length ? `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>` : '<p class="meta">None.</p>';
}

export interface ReportData {
  site: SiteRecord;
  parcels: HabitatParcel[];
  baseline?: BaselineSurvey;
  feasibility?: FeasibilityAssessment;
  regulatory: RegulatoryRequirement[];
  monitoring: MonitoringSurvey[];
  metricRun?: MetricRunDoc;
  species: SpeciesRecord[];
  schedules: SurveyScheduleItem[];
  loopMultipliers: Record<string, number>;
}

export function collectReportData(tx: Pick<Transaction, 'list' | 'get'>, site: SiteRecord): ReportData {
  const id = site.siteId;
  const by = <T extends { siteId: string }>(c: Parameters<Transaction['list']>[0]) =>
    tx.list<T & { id: string }>(c).filter((x) => x.siteId === id);
  const cfg = tx.get<{ id: string; yearsToTargetMultipliers: Record<string, number> }>('engineConfig', 'dataLoop');
  return {
    site,
    parcels: by<HabitatParcel>('parcels'),
    baseline: by<BaselineSurvey>('baselineSurveys')[0],
    feasibility: tx.get<FeasibilityAssessment & { id: string }>('feasibility', `FA-${id}`) ?? undefined,
    regulatory: by<RegulatoryRequirement>('regulatory').sort((a, b) => a.roadmapOrder - b.roadmapOrder),
    monitoring: by<MonitoringSurvey>('monitoringSurveys').sort((a, b) => a.monitoringYear - b.monitoringYear),
    metricRun: by<MetricRunDoc>('metricRuns').find((m) => m.kind === 'baseline'),
    species: by<SpeciesRecord>('speciesRecords'),
    schedules: by<SurveyScheduleItem>('schedules').sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    loopMultipliers: cfg?.yearsToTargetMultipliers ?? {},
  };
}

function header(d: ReportData, type: ReportType, period: string, generatedBy: string, reportId: string, generatedAt: string): string {
  const s = d.site;
  return `
  <h1>${escapeHtml(s.siteName)} — ${escapeHtml(type)}</h1>
  <div class="meta">Report ${escapeHtml(reportId)} · Site ${escapeHtml(s.siteId)} (record ${escapeHtml(s.currentVersion)}) · Reporting period: ${escapeHtml(period)}<br/>
  Generated ${escapeHtml(formatDateUK(generatedAt))} by ${escapeHtml(generatedBy)} from the NatureLoop persistent site record.</div>
  ${METRIC_CONFIG_VERIFIED ? '' : '<div class="box warn">Metric multipliers in this build have not yet been verified against the official Defra Statutory Biodiversity Metric tool. Check figures before submission.</div>'}
  <h2>Site</h2>
  ${table(['Field', 'Value'], [
    ['Location', s.location],
    ['Grid reference', s.gridReference ?? '—'],
    ['Local planning authority', s.lpaName ?? '—'],
    ['Area', `${s.areaHectares} ha (${s.areaSource === 'boundary' ? 'from mapped boundary' : 'entered'})`],
    ['Client', `${s.clientOrganisation} (${s.clientType})`],
    ['Phase', s.currentPhase],
    ['Instruments', s.regulatoryReferences.join(', ') || '—'],
  ])}`;
}

function metricSection(d: ReportData): string {
  const run = d.metricRun?.result;
  if (!run) return '<h2>Biodiversity metric</h2><p class="meta">No baseline metric calculation yet.</p>';
  const o = run.output;
  const parts: string[] = ['<h2>Biodiversity metric — headline results</h2>'];
  parts.push(
    table(
      ['Module', 'Baseline units', 'Post-intervention units', 'Change', 'Net change %', `Meets ${NET_GAIN_TARGET}%`],
      MODULES.filter((m) => o.totals[m].meetsTarget !== null).map((m) => {
        const t = o.totals[m];
        return [MODULE_LABELS[m], t.baseline, t.post, t.change, t.percent === null ? 'n/a' : `${t.percent}%`, t.meetsTarget ? 'Yes' : 'No'];
      }),
      1
    )
  );
  for (const m of MODULES) {
    const rows = o.parcels.filter((p) => p.module === m);
    if (!rows.length) continue;
    parts.push(`<h2>${escapeHtml(MODULE_LABELS[m])} — parcel detail</h2>`);
    parts.push(
      table(
        ['Parcel', 'Baseline habitat', 'Distinctiveness', 'Condition score', 'SS multiplier', 'Baseline units', 'Intervention', 'Target habitat', 'Difficulty', 'Years', 'Post units'],
        rows.map((p) => [
          p.label,
          p.habitatName,
          p.distinctiveness,
          p.conditionScore,
          p.strategicMultiplier,
          p.baselineUnits,
          INTERVENTION_LABELS[p.intervention],
          p.targetHabitatName ?? '—',
          p.difficultyMultiplier ?? '—',
          p.yearsToTarget ?? '—',
          p.postUnits,
        ]),
        3
      )
    );
  }
  if (o.tradingRules.length) {
    parts.push('<h2>Trading rules</h2>');
    parts.push(table(['Parcel', 'Lost distinctiveness', 'Lost units', 'Rule', 'Result'], o.tradingRules.map((t) => [t.label, t.lostDistinctiveness, t.lostUnits, t.rule, `${t.satisfied ? 'Satisfied' : 'Not satisfied'} — ${t.explanation}`])));
  }
  parts.push(`<p class="meta">Metric engine ${escapeHtml(run.engineVersion)}, config ${escapeHtml(o.configVersion)}, inputs fingerprint ${escapeHtml(run.inputsFingerprint)}.</p>`);
  if (run.warnings.length) parts.push(`<div class="box warn">${list(run.warnings)}</div>`);
  return parts.join('\n');
}

function feasibilitySection(d: ReportData): string {
  const f = d.feasibility;
  if (!f || f.overallScore === undefined) return '<h2>Feasibility</h2><p class="meta">Feasibility not yet assessed.</p>';
  return `
  <h2>Feasibility assessment</h2>
  <div class="box"><strong>${escapeHtml(f.recommendation)}</strong><br/>Overall score ${f.overallScore}/100 · ${escapeHtml(f.confidence ?? '')} confidence · Target: ${escapeHtml(f.targetSpecies ?? 'Habitat restoration')}</div>
  ${table(['Factor', 'Result', 'Score'], [
    ['Habitat suitability', f.habitatSuitability, f.componentScores?.suitability ?? '—'],
    ['Connectivity', f.habitatConnectivity, f.componentScores?.connectivity ?? '—'],
    ['Climate', f.climateSuitability, f.componentScores?.climate ?? '—'],
    ['Conflict risk', f.ecologicalConflictRisk, f.componentScores?.conflict ?? '—'],
  ])}
  <strong>Why this result</strong>${list(f.reasons ?? [])}
  <strong>Risks</strong><p>${escapeHtml(f.speciesReintroductionRisks)}</p>
  ${f.reviewDecision ? `<p class="meta">Reviewed by ${escapeHtml(f.reviewedBy)} on ${escapeHtml(formatDateUK(f.reviewedAt))}: ${escapeHtml(f.reviewDecision)}${f.overrideJustification ? ` — ${escapeHtml(f.overrideJustification)}` : ''}.</p>` : '<p class="meta">Not yet reviewed by an ecologist.</p>'}
  <p class="meta">Rule-based habitat suitability engine ${escapeHtml(f.engineVersion ?? FEASIBILITY_ENGINE_VERSION)} (${escapeHtml(f.engineConfigVersion ?? '')}).</p>`;
}

function regulatorySection(d: ReportData): string {
  return `<h2>Regulatory roadmap</h2>${table(
    ['#', 'Framework', 'Requirement', 'Authority', 'Submission', 'Deadline', 'Status'],
    d.regulatory.map((r) => [r.roadmapOrder, r.framework, r.requirementDescription, r.applicableAuthority, r.submissionRequirement, formatDateUK(r.relevantDeadline), r.status])
  )}`;
}

function monitoringSection(d: ReportData, surveyId?: string): string {
  const survey = d.monitoring.find((m) => m.surveyId === surveyId) ?? d.monitoring[d.monitoring.length - 1];
  if (!survey) return '<h2>Monitoring</h2><p class="meta">No monitoring survey recorded yet.</p>';
  const base = d.baseline;
  const target = d.metricRun?.result.output.totals;
  const condById = new Map(survey.parcelConditions.map((c) => [c.parcelId, c.condition]));
  const traj = runTrajectory(
    d.parcels
      .filter((p) => p.intervention !== 'lose' && condById.has(p.id))
      .map((p) => ({
        parcelId: p.id,
        label: p.parcelCode,
        ukHabCode: p.ukHabCode,
        baselineCondition: p.baselineCondition,
        intervention: p.intervention,
        targetUkHabCode: p.targetUkHabCode,
        targetCondition: p.targetCondition,
        observedCondition: condById.get(p.id)!,
        monitoringYear: survey.monitoringYear,
      })),
    d.loopMultipliers
  );
  const today = getTodayISO();
  const pct = (obs: number, b?: number) => (b && b > 0 ? `${Math.round(((obs - b) / b) * 1000) / 10}%` : 'n/a');
  return `
  <h2>Year ${survey.monitoringYear} monitoring survey</h2>
  <div class="meta">Survey ${escapeHtml(survey.surveyId)} on ${escapeHtml(formatDateUK(survey.surveyDate))} by ${escapeHtml(survey.surveyor)}. Methodology: ${escapeHtml(survey.methodology)}. Weather: ${escapeHtml(survey.weatherConditions)}.</div>
  ${table(['Module', 'Year 0 baseline', `Observed (Year ${survey.monitoringYear})`, 'Change vs baseline', 'Planned target'], [
    ['Area habitat units', base?.areaUnits ?? '—', survey.areaUnits, pct(survey.areaUnits, base?.areaUnits), target?.area.post ?? '—'],
    ['Hedgerow units', base?.hedgerowUnits ?? '—', survey.hedgerowUnits, pct(survey.hedgerowUnits, base?.hedgerowUnits), target?.hedgerow.post ?? '—'],
    ['Watercourse units', base?.watercourseUnits ?? '—', survey.watercourseUnits, pct(survey.watercourseUnits, base?.watercourseUnits), target?.watercourse.post ?? '—'],
  ], 1)}
  <h2>Habitat condition and trajectory</h2>
  ${table(['Parcel', 'Year 0 condition', 'Observed', 'Expected score', 'Observed score', 'Status'], traj.output.parcels.map((r) => {
    const p = d.parcels.find((x) => x.id === r.parcelId)!;
    return [r.label, p.baselineCondition, condById.get(r.parcelId) ?? '—', r.expectedScore, r.observedScore, r.status];
  }))}
  ${traj.reasons.length ? `<div class="box warn">${list(traj.reasons)}</div>` : '<p class="ok">All parcels on track against the expected condition trajectory.</p>'}
  <strong>Findings</strong><p>${escapeHtml(survey.ecologicalFindings || '—')}</p>
  <strong>Follow-up actions</strong><p>${escapeHtml(survey.followUpObservations || 'None recorded.')}</p>
  <h2>Obligations</h2>
  ${table(['Obligation', 'Instrument', 'Due', 'Status'], d.schedules.filter((s) => s.monitoringYear <= survey.monitoringYear + 5).map((s) => [s.surveyName, s.regulatoryInstrument, formatDateUK(s.dueDate), computeStatus(s, today)]))}
  <p class="meta">Trajectory engine ${TRAJECTORY_ENGINE_VERSION}; scheduler ${SCHEDULER_ENGINE_VERSION}.</p>`;
}

function elmSection(d: ReportData): string {
  return `
  <h2>Parcel actions (ELM-aligned summary)</h2>
  ${table(['Parcel', 'Habitat (UKHab)', 'Broad habitat', 'Action', 'Measure', 'Year 0 condition', 'Current condition', 'Target'], d.parcels.map((p) => [
    p.parcelCode,
    p.ukHabName,
    findHabitat(p.ukHabCode)?.broadHabitat ?? '—',
    INTERVENTION_LABELS[p.intervention],
    `${p.measurementValue} ${p.unit}`,
    p.baselineCondition,
    p.currentCondition,
    p.targetUkHabCode ? `${findHabitat(p.targetUkHabCode)?.name ?? p.targetUkHabCode} (${p.targetCondition ?? 'Moderate'})` : '—',
  ]))}
  <div class="box">Where these parcels are also in an SFI/ELM agreement, confirm that BNG actions are additional to, and not double-funded by, the agreement.</div>`;
}

function speciesSection(d: ReportData): string {
  return `
  <h2>Species records (Natural England-aligned)</h2>
  ${table(['Scientific name', 'Common name', 'Date', 'Status', 'Count', 'Location', 'Recorded by'], d.species.map((r) => [
    r.scientificName,
    r.speciesName,
    formatDateUK(r.eventDate),
    r.occurrenceStatus,
    r.individualCount ?? '—',
    r.isSensitive ? `${r.gridReference ? r.gridReference.slice(0, 6) : 'withheld'} (sensitive — 1 km)` : r.gridReference ?? (r.latitude ? `${r.latitude}, ${r.longitude}` : '—'),
    r.recordedBy,
  ]))}
  <h2>Licensing</h2>
  ${list(d.regulatory.filter((r) => r.framework === 'Natural England Species Licensing').map((r) => `${r.requirementDescription} — ${r.status}`))}`;
}

export function buildReport(
  tx: Pick<Transaction, 'list' | 'get'>,
  site: SiteRecord,
  reportType: ReportType,
  reportingPeriod: string,
  generatedBy: string,
  relevantSurveyId?: string
): GeneratedReport {
  const d = collectReportData(tx, site);
  const generatedAt = new Date().toISOString();
  const count = tx.list('reports').filter((r) => (r as { siteId?: string }).siteId === site.siteId).length + 1;
  const reportId = `REP-${site.siteId}-${String(count).padStart(3, '0')}`;

  let body: string;
  let summary: string;
  switch (reportType) {
    case 'Feasibility Report':
      body = feasibilitySection(d) + metricSection(d) + regulatorySection(d);
      summary = d.feasibility?.recommendation ?? 'Feasibility not yet assessed.';
      break;
    case 'Defra Biodiversity Metric-Aligned Report': {
      body = metricSection(d);
      const t = d.metricRun?.result.output.totals.area;
      summary = t ? `Area units ${t.baseline} → ${t.post} (${t.percent ?? 'n/a'}%).` : 'No metric calculation yet.';
      break;
    }
    case 'ELM-Aligned Report':
      body = elmSection(d);
      summary = `${d.parcels.length} parcel(s) summarised for ELM evidence.`;
      break;
    case 'Natural England-Aligned Report':
      body = speciesSection(d);
      summary = `${d.species.length} species record(s).`;
      break;
    case 'LPA Annual Monitoring Report':
    default: {
      body = monitoringSection(d, relevantSurveyId) + metricSection(d);
      const s = d.monitoring.find((m) => m.surveyId === relevantSurveyId) ?? d.monitoring[d.monitoring.length - 1];
      summary = s ? `Year ${s.monitoringYear}: ${s.areaUnits} area units observed (Year 0: ${d.baseline?.areaUnits ?? '—'}).` : 'No monitoring survey yet.';
    }
  }

  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"/><title>${escapeHtml(site.siteName)} — ${escapeHtml(reportType)}</title><style>${STYLE}</style></head><body>${header(d, reportType, reportingPeriod, generatedBy, reportId, generatedAt)}${body}</body></html>`;

  return {
    reportId,
    siteId: site.siteId,
    siteName: site.siteName,
    reportType,
    reportingPeriod,
    relevantSurveyId,
    generatedAt,
    generatedBy,
    title: `${site.siteName} (${site.siteId}) – ${reportType}`,
    summaryText: summary,
    htmlContent: html,
    siteVersion: site.currentVersion,
    metricRunId: d.metricRun?.id,
    engineVersions: {
      metric: METRIC_ENGINE_VERSION,
      feasibility: FEASIBILITY_ENGINE_VERSION,
      regulatory: REGULATORY_ENGINE_VERSION,
      trajectory: TRAJECTORY_ENGINE_VERSION,
    },
  };
}
