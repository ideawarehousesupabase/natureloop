/**
 * Site repository — every create/update in NatureLoop goes through these functions.
 *
 * Each public function: checks access (accessControl), runs the relevant rule-based engines,
 * and commits the change, a site version snapshot and a hash-chained audit entry in ONE
 * DataStore transaction (all or nothing). The `*Tx` variants let CSV imports run many
 * operations inside a single transaction.
 */
import { findHabitat, habitatLabel, moduleForCategory } from '@/config/habitatLookup';
import {
  applyAdjustment,
  EMPTY_LOOP_CONFIG,
  observationsFromSurvey,
  proposeAdjustments,
  type DataLoopConfig,
} from '@/engines/dataloop/dataLoopEngine';
import type { EngineResult } from '@/engines/engineTypes';
import { FEASIBILITY_ENGINE_VERSION, runFeasibility, SPECIES_CONFIG_VERSION } from '@/engines/feasibility/habitatSuitabilityEngine';
import {
  METRIC_ENGINE_VERSION,
  observedParcelUnits,
  runBiodiversityMetric,
  type MetricOutput,
  type MetricParcelInput,
} from '@/engines/metric/biodiversityMetricEngine';
import { REGULATORY_ENGINE_VERSION, runRegulatoryPathway } from '@/engines/regulatory/regulatoryPathwayEngine';
import { parseInstrumentText } from '@/engines/scheduler/instrumentTermParser';
import { generateObligations } from '@/engines/scheduler/obligationScheduler';
import { runTrajectory } from '@/engines/trajectory/habitatTrajectoryEngine';
import { validateSurvey, type DqOutput } from '@/engines/validation/dataQualityEngine';
import type { DataStore, Transaction } from '@/storage/DataStore';
import type { SessionUser } from '@/types/auth';
import type {
  AuditTrailEntry,
  CsvImportRecord,
  BaselineHabitatEntry,
  BaselineSurvey,
  BaselineSurveyStatus,
  ClientType,
  DataLoopFeedback,
  FeasibilityAssessment,
  FeedbackReviewStatus,
  GeneratedReport,
  HabitatCondition,
  HabitatParcel,
  Instrument,
  InstrumentTerms,
  InstrumentType,
  LoopAdjustment,
  MonitoringSurvey,
  ParcelConditionRecord,
  RegulatoryRequirement,
  RegulatoryStatus,
  ReportType,
  SiteRecord,
  SiteVersionSnapshot,
  SpatialRisk,
  SpeciesRecord,
  SurveyScheduleItem,
  UnitTotals,
  Year0Baseline,
} from '@/types/ecological';
import { INSTRUMENT_TYPE_LABELS } from '@/types/ecological';
import { getTodayISO } from '@/utils/dateUtils';
import { assertCan, AccessDeniedError } from './accessControl';
import { appendAudit } from './auditService';
import { buildReport } from './reportBuilder';

export type Stored<T> = T & { id: string };

export interface MetricRunDoc {
  id: string;
  siteId: string;
  kind: 'baseline' | 'monitoring';
  surveyId: string;
  monitoringYear: number;
  recordedDate: string;
  result: EngineResult<MetricOutput>;
  /** Units observed on site (monitoring runs) — equals baseline totals for baseline runs. */
  observed: UnitTotals;
}

export interface RepoContext {
  store: DataStore;
  actor: SessionUser;
}

export interface ActionResult<T = undefined> {
  success: boolean;
  message: string;
  data?: T;
  validation?: DqOutput;
}

const ok = <T>(message: string, data?: T): ActionResult<T> => ({ success: true, message, data });
const fail = <T = undefined>(message: string, extra?: Partial<ActionResult<T>>): ActionResult<T> => ({
  success: false,
  message,
  ...extra,
});

async function guarded<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AccessDeniedError) return fail(err.message);
    if (err instanceof Error) return fail(err.message);
    return fail('Something went wrong; nothing was saved.');
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function bumpVersion(current: string, major = false): string {
  const match = current.match(/^v(\d+)\.(\d+)$/);
  if (!match) return 'v1.1';
  const maj = Number(match[1]);
  const min = Number(match[2]);
  return major ? `v${maj + 1}.0` : `v${maj}.${min + 1}`;
}

function requireSite(tx: Transaction, siteId: string): Stored<SiteRecord> {
  const site = tx.get<Stored<SiteRecord>>('sites', siteId);
  if (!site) throw new Error(`Site ${siteId} was not found.`);
  return site;
}

function habitatSummary(tx: Transaction, siteId: string): string {
  const parcels = tx.list<HabitatParcel>('parcels').filter((p) => p.siteId === siteId);
  if (!parcels.length) return 'Pending baseline survey';
  return parcels.map((p) => `${p.ukHabName} (${p.measurementValue} ${p.unit}, ${p.currentCondition})`).join('; ');
}

/** Saves a new site version (append-only snapshot) and returns the updated site. */
function commitSiteVersion(
  tx: Transaction,
  actor: SessionUser,
  site: Stored<SiteRecord>,
  patch: Partial<SiteRecord>,
  changeSummary: string,
  opts: { major?: boolean; reason?: string } = {}
): Stored<SiteRecord> {
  const next = bumpVersion(site.currentVersion, opts.major);
  const updated: Stored<SiteRecord> = { ...site, ...patch, id: site.siteId, latestUpdate: getTodayISO(), currentVersion: next };
  const snapshot: SiteVersionSnapshot = {
    versionNumber: next,
    recordedAt: new Date().toISOString(),
    recordedBy: actor.fullName,
    recordedRole: actor.role,
    changeSummary,
    reason: opts.reason,
    phase: updated.currentPhase,
    areaHectares: updated.areaHectares,
    regulatoryInstrument: updated.regulatoryInstrument,
    habitatSummary: habitatSummary(tx, site.siteId),
  };
  updated.versions = [...site.versions, snapshot];
  tx.set('sites', updated);
  return updated;
}

function nextSiteId(tx: Transaction): string {
  const year = new Date().getFullYear();
  const prefix = `NL-${year}-`;
  const max = tx
    .list<Stored<SiteRecord>>('sites')
    .filter((s) => s.siteId.startsWith(prefix))
    .reduce((m, s) => Math.max(m, Number(s.siteId.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

function uid(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function loopConfig(tx: Transaction): DataLoopConfig {
  return tx.get<DataLoopConfig>('engineConfig', 'dataLoop') ?? EMPTY_LOOP_CONFIG;
}

function parcelToMetricInput(p: HabitatParcel): MetricParcelInput {
  return {
    parcelId: p.id,
    label: p.parcelCode,
    module: p.module,
    ukHabCode: p.ukHabCode,
    measurement: p.measurementValue,
    condition: p.baselineCondition,
    strategicSignificance: p.strategicSignificance,
    distinctiveness: p.distinctiveness,
    intervention: p.intervention,
    targetUkHabCode: p.targetUkHabCode,
    targetCondition: p.targetCondition,
  };
}

function entryCode(classification: string | undefined): string {
  if (!classification) return '';
  const h = findHabitat(classification);
  return h ? h.code : classification.split(/\s+[–-]\s+/)[0].trim();
}

// ---------------------------------------------------------------------------
// Sites
// ---------------------------------------------------------------------------

export interface SiteInput {
  siteName: string;
  location: string;
  areaHectares: number;
  areaSource?: 'boundary' | 'entered';
  clientOrganisation: string;
  clientType: ClientType;
  projectObjective: string;
  existingHabitatTypes?: string[];
  accessConstraints?: string;
  regulatoryReferencesText?: string;
  projectStartDate?: string;
  targetSpecies?: string;
  lpaName?: string;
  region?: string;
  gridReference?: string;
  isDevelopment?: boolean;
  deliversOffSiteUnits?: boolean;
  elmParticipant?: boolean;
  offSiteSpatialRisk?: SpatialRisk;
  nearestPopulationKm?: number;
  conflictFactors?: string[];
  boundaryGeoJSON?: string;
}

export function validateSiteInput(input: SiteInput): string | null {
  if (!input.siteName?.trim()) return 'Site name is required.';
  if (!input.location?.trim()) return 'Location is required.';
  if (!(Number(input.areaHectares) > 0)) return 'Site area must be greater than zero (or upload a boundary).';
  if (!input.clientOrganisation?.trim()) return 'Client organisation is required.';
  if (!input.projectObjective?.trim()) return 'Project objective is required.';
  if (input.projectStartDate && Number.isNaN(Date.parse(input.projectStartDate))) return 'Project start date is not a valid date.';
  return null;
}

export async function createSiteTx(tx: Transaction, actor: SessionUser, input: SiteInput): Promise<Stored<SiteRecord>> {
  assertCan(actor, 'site.create');
  const problem = validateSiteInput(input);
  if (problem) throw new Error(problem);
  const siteId = nextSiteId(tx);
  const refs = (input.regulatoryReferencesText ?? '').split(',').map((r) => r.trim()).filter(Boolean);
  const nowIso = new Date().toISOString();
  const today = getTodayISO();
  const site: Stored<SiteRecord> = {
    id: siteId,
    siteId,
    siteName: input.siteName.trim(),
    location: input.location.trim(),
    areaHectares: Math.round(Number(input.areaHectares) * 1000) / 1000,
    areaSource: input.areaSource ?? 'entered',
    clientOrganisation: input.clientOrganisation.trim(),
    clientType: input.clientType,
    projectObjective: input.projectObjective.trim(),
    currentPhase: 'Phase A – Feasibility',
    existingHabitatTypes: input.existingHabitatTypes ?? [],
    accessConstraints: input.accessConstraints?.trim() || 'None recorded at scoping.',
    regulatoryInstrument: refs[0] || 'Not yet recorded',
    regulatoryReferences: refs,
    monitoringTermYears: 30,
    targetSpecies: input.targetSpecies?.trim() || undefined,
    projectStartDate: input.projectStartDate || today,
    baselineSurveyStatus: 'Pending',
    feasibilityStatus: 'Pending',
    regulatoryPathwayReviewed: false,
    monitoringStatus: 'Not Started',
    latestUpdate: today,
    currentVersion: 'v1.0',
    versions: [
      {
        versionNumber: 'v1.0',
        recordedAt: nowIso,
        recordedBy: actor.fullName,
        recordedRole: actor.role,
        changeSummary: 'Persistent site record created in Phase A – Feasibility.',
        phase: 'Phase A – Feasibility',
        areaHectares: Number(input.areaHectares),
        regulatoryInstrument: refs[0] || 'Not yet recorded',
        habitatSummary: 'Pending baseline survey',
      },
    ],
    lpaName: input.lpaName?.trim() || undefined,
    region: input.region || undefined,
    gridReference: input.gridReference?.trim() || undefined,
    isDevelopment: input.isDevelopment,
    deliversOffSiteUnits: input.deliversOffSiteUnits,
    elmParticipant: input.elmParticipant,
    offSiteSpatialRisk: input.offSiteSpatialRisk,
    nearestPopulationKm: input.nearestPopulationKm,
    conflictFactors: input.conflictFactors,
    boundaryGeoJSON: input.boundaryGeoJSON,
    memberUids: [actor.id],
    createdBy: actor.id,
    createdAt: nowIso,
  };
  tx.set('sites', site);
  tx.set<Stored<FeasibilityAssessment>>('feasibility', {
    id: `FA-${siteId}`,
    assessmentId: `FA-${siteId}`,
    siteId,
    projectObjective: site.projectObjective,
    targetSpecies: site.targetSpecies,
    existingHabitatConditions: 'Pending baseline survey.',
    habitatSuitability: 'Pending',
    habitatConnectivity: 'Pending',
    climateSuitability: 'Pending',
    ecologicalConflictRisk: 'Pending',
    speciesReintroductionRisks: 'Assessed after the baseline survey.',
    assessmentFindings: 'Awaiting baseline survey data.',
    recommendation: 'Record the baseline survey to run the feasibility assessment.',
    appliedLoopRefinements: [],
    status: 'Pending',
  });
  refreshRegulatoryTx(tx, siteId);
  await appendAudit(tx, actor, {
    siteId,
    siteName: site.siteName,
    versionNumber: 'v1.0',
    activityDescription: 'Site record created',
    details: `Created persistent site record ${siteId} (${site.areaHectares} ha, ${site.location}).`,
    snapshotSummary: `Phase A – Feasibility | ${site.areaHectares} ha`,
    after: { siteName: site.siteName, areaHectares: site.areaHectares, clientType: site.clientType },
  });
  return site;
}

export function createSite(ctx: RepoContext, input: SiteInput): Promise<ActionResult<SiteRecord>> {
  return guarded(async () => {
    const site = await ctx.store.runTransaction((tx) => createSiteTx(tx, ctx.actor, input));
    return ok(`Site record ${site.siteId} (${site.siteName}) created and logged in the audit trail.`, site);
  });
}

export type SiteUpdate = Partial<
  Pick<
    SiteRecord,
    | 'siteName' | 'location' | 'areaHectares' | 'areaSource' | 'clientOrganisation' | 'clientType'
    | 'projectObjective' | 'accessConstraints' | 'regulatoryInstrument' | 'regulatoryReferences'
    | 'targetSpecies' | 'lpaName' | 'region' | 'gridReference' | 'isDevelopment' | 'deliversOffSiteUnits'
    | 'elmParticipant' | 'offSiteSpatialRisk' | 'nearestPopulationKm' | 'conflictFactors' | 'boundaryGeoJSON'
    | 'projectStartDate'
  >
>;

export function updateSite(ctx: RepoContext, siteId: string, updates: SiteUpdate, reason: string): Promise<ActionResult> {
  return guarded(async () => {
    if (!reason.trim()) return fail('Please give a reason for this change.');
    await ctx.store.runTransaction(async (tx) => {
      const site = requireSite(tx, siteId);
      assertCan(ctx.actor, 'site.edit', site);
      const problem = validateSiteInput({ ...site, ...updates } as SiteInput);
      if (problem) throw new Error(problem);
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(updates)) {
        const prev = (site as unknown as Record<string, unknown>)[k];
        if (JSON.stringify(prev) !== JSON.stringify(v)) {
          before[k] = k === 'boundaryGeoJSON' ? (prev ? '[boundary]' : null) : prev;
          after[k] = k === 'boundaryGeoJSON' ? (v ? '[boundary]' : null) : v;
        }
      }
      if (Object.keys(after).length === 0) throw new Error('No changes to save.');
      const updated = commitSiteVersion(tx, ctx.actor, site, updates, 'Site record details updated.', { reason });
      if ('targetSpecies' in after || 'projectObjective' in after) {
        const fa = tx.get<Stored<FeasibilityAssessment>>('feasibility', `FA-${siteId}`);
        if (fa) tx.set('feasibility', { ...fa, targetSpecies: updated.targetSpecies, projectObjective: updated.projectObjective });
      }
      if (updated.baselineSurveyStatus === 'Completed') runFeasibilityTx(tx, siteId);
      refreshRegulatoryTx(tx, siteId);
      await appendAudit(tx, ctx.actor, {
        siteId,
        siteName: updated.siteName,
        versionNumber: updated.currentVersion,
        activityDescription: 'Site details updated',
        details: `Changed ${Object.keys(after).join(', ')}. Previous version ${site.currentVersion} preserved.`,
        reason,
        before,
        after,
      });
    });
    return ok('Site record updated; previous version preserved in the version history.');
  });
}

export function setSiteMembers(ctx: RepoContext, siteId: string, memberUids: string[]): Promise<ActionResult> {
  return guarded(async () => {
    await ctx.store.runTransaction(async (tx) => {
      const site = requireSite(tx, siteId);
      assertCan(ctx.actor, 'site.manageMembers', site);
      const unique = Array.from(new Set(memberUids));
      tx.set('sites', { ...site, memberUids: unique });
      await appendAudit(tx, ctx.actor, {
        siteId,
        siteName: site.siteName,
        versionNumber: site.currentVersion,
        activityDescription: 'Site access updated',
        details: `Site members changed (${unique.length} member(s)).`,
        before: site.memberUids,
        after: unique,
      });
    });
    return ok('Site access updated.');
  });
}

// ---------------------------------------------------------------------------
// Baseline survey (Phase A) → metric engine → parcels → feasibility + regulatory refresh
// ---------------------------------------------------------------------------

export interface BaselineSurveyInput {
  siteId: string;
  surveyDate: string;
  surveyor: string;
  methodology: string;
  weatherConditions: string;
  status: BaselineSurveyStatus;
  speciesObservations: string[];
  findings: string;
  habitats: Array<Omit<BaselineHabitatEntry, 'units'> & { units?: number }>;
}

export function validateBaseline(input: BaselineSurveyInput, siteArea?: number): DqOutput {
  return validateSurvey({
    surveyDate: input.surveyDate,
    surveyor: input.surveyor,
    methodology: input.methodology,
    siteAreaHectares: siteArea,
    habitats: input.habitats.map((h, i) => ({
      id: h.id,
      label: `Parcel ${i + 1}`,
      habitatType: h.habitatType,
      ukHabClassification: h.ukHabClassification,
      measurementValue: Number(h.measurementValue),
      unit: h.unit,
      condition: h.condition,
      intervention: h.intervention,
      targetUkHabClassification: h.targetUkHabClassification,
    })),
  }).output;
}

export async function saveBaselineSurveyTx(
  tx: Transaction,
  actor: SessionUser,
  input: BaselineSurveyInput
): Promise<{ survey: BaselineSurvey; validation: DqOutput; metric: EngineResult<MetricOutput> }> {
  const site = requireSite(tx, input.siteId);
  assertCan(actor, 'baseline.record', site);
  if (site.currentPhase !== 'Phase A – Feasibility') {
    throw new Error('The baseline is locked once the site is in Phase B (it is the Year 0 record).');
  }
  const validation = validateBaseline(input, site.areaHectares);
  if (!validation.valid) {
    const err = new Error(validation.errors.map((e) => e.message).join(' '));
    (err as Error & { validation?: DqOutput }).validation = validation;
    throw err;
  }

  const parcelsIn: HabitatParcel[] = input.habitats.map((h, idx) => {
    const code = entryCode(h.ukHabClassification);
    const habitat = findHabitat(code);
    const targetCode = entryCode(h.targetUkHabClassification);
    const target = findHabitat(targetCode);
    return {
      id: `${input.siteId}-P${String(idx + 1).padStart(2, '0')}`,
      siteId: input.siteId,
      parcelCode: `P${String(idx + 1).padStart(2, '0')} ${habitat?.name ?? h.ukHabClassification}`,
      habitatType: h.habitatType,
      module: moduleForCategory(h.habitatType),
      ukHabCode: habitat?.code ?? code,
      ukHabName: habitat ? habitatLabel(habitat) : h.ukHabClassification,
      measurementValue: Number(h.measurementValue),
      unit: h.unit,
      baselineCondition: h.condition,
      currentCondition: h.condition,
      distinctiveness: habitat?.distinctiveness ?? h.distinctiveness,
      strategicSignificance: h.strategicSignificance,
      intervention: h.intervention ?? 'retain',
      targetUkHabCode: target?.code ?? (targetCode || undefined),
      targetCondition: h.targetCondition,
      surveyDate: input.surveyDate,
      ecologicalObservations: h.observations,
      baselineUnits: 0,
      currentUnits: 0,
      geometryGeoJSON: h.geometryGeoJSON,
    };
  });

  const metric = runBiodiversityMetric({
    parcels: parcelsIn.map(parcelToMetricInput),
    spatialRisk: site.deliversOffSiteUnits ? site.offSiteSpatialRisk : undefined,
    yearsToTargetMultipliers: loopConfig(tx).yearsToTargetMultipliers,
  });
  const byId = new Map(metric.output.parcels.map((r) => [r.parcelId, r]));
  for (const p of parcelsIn) {
    const r = byId.get(p.id);
    p.baselineUnits = r?.baselineUnits ?? 0;
    p.currentUnits = r?.baselineUnits ?? 0;
    p.distinctiveness = r?.distinctiveness ?? p.distinctiveness;
  }

  // Replace this site's parcels.
  for (const old of tx.list<HabitatParcel>('parcels').filter((p) => p.siteId === input.siteId)) {
    tx.remove('parcels', old.id);
  }
  parcelsIn.forEach((p) => tx.set('parcels', p));

  const habitats: BaselineHabitatEntry[] = input.habitats.map((h, idx) => ({
    ...h,
    distinctiveness: parcelsIn[idx].distinctiveness,
    units: parcelsIn[idx].baselineUnits,
  }));
  const totals = metric.output.totals;
  const existing = tx.list<Stored<BaselineSurvey>>('baselineSurveys').find((b) => b.siteId === input.siteId);
  const nowIso = new Date().toISOString();
  const metricRunId = uid('MR');
  const survey: Stored<BaselineSurvey> = {
    id: existing?.surveyId ?? `BS-${input.siteId}`,
    surveyId: existing?.surveyId ?? `BS-${input.siteId}`,
    siteId: input.siteId,
    surveyDate: input.surveyDate,
    surveyor: input.surveyor.trim(),
    methodology: input.methodology.trim(),
    weatherConditions: input.weatherConditions.trim(),
    status: input.status,
    speciesObservations: input.speciesObservations,
    findings: input.findings,
    habitats,
    areaUnits: totals.area.baseline,
    hedgerowUnits: totals.hedgerow.baseline,
    watercourseUnits: totals.watercourse.baseline,
    versionNumber: existing ? bumpVersion(existing.versionNumber) : 'v1.0',
    previousVersions: existing
      ? [
          ...existing.previousVersions,
          {
            versionNumber: existing.versionNumber,
            savedAt: nowIso,
            savedBy: actor.fullName,
            surveyor: existing.surveyor,
            surveyDate: existing.surveyDate,
            methodology: existing.methodology,
            weatherConditions: existing.weatherConditions,
            findings: existing.findings,
            habitats: existing.habitats,
          },
        ]
      : [],
    metricRunId,
  };
  tx.set('baselineSurveys', survey);
  for (const old of tx.list<MetricRunDoc>('metricRuns').filter((m) => m.siteId === input.siteId && m.kind === 'baseline')) {
    tx.remove('metricRuns', old.id);
  }
  tx.set<MetricRunDoc>('metricRuns', {
    id: metricRunId,
    siteId: input.siteId,
    kind: 'baseline',
    surveyId: survey.surveyId,
    monitoringYear: 0,
    recordedDate: input.surveyDate,
    result: metric,
    observed: { areaUnits: totals.area.baseline, hedgerowUnits: totals.hedgerow.baseline, watercourseUnits: totals.watercourse.baseline },
  });

  const updatedSite = commitSiteVersion(
    tx,
    actor,
    site,
    {
      baselineSurveyStatus: input.status,
      existingHabitatTypes: Array.from(new Set(input.habitats.map((h) => h.habitatType))),
    },
    existing ? `Baseline survey updated (${survey.versionNumber}).` : 'Baseline survey recorded.'
  );

  if (input.status === 'Completed') runFeasibilityTx(tx, input.siteId);
  refreshRegulatoryTx(tx, input.siteId);

  await appendAudit(tx, actor, {
    siteId: input.siteId,
    siteName: updatedSite.siteName,
    versionNumber: updatedSite.currentVersion,
    activityDescription: existing ? 'Baseline survey updated' : 'Baseline survey recorded',
    details: `Baseline ${survey.surveyId} ${survey.versionNumber}: ${habitats.length} parcel(s); ${totals.area.baseline} area / ${totals.hedgerow.baseline} hedgerow / ${totals.watercourse.baseline} watercourse units (metric engine ${METRIC_ENGINE_VERSION}).`,
    snapshotSummary: metric.band,
    after: { areaUnits: totals.area.baseline, hedgerowUnits: totals.hedgerow.baseline, watercourseUnits: totals.watercourse.baseline, netGainPercent: totals.area.percent },
  });
  return { survey, validation, metric };
}

export function saveBaselineSurvey(
  ctx: RepoContext,
  input: BaselineSurveyInput
): Promise<ActionResult<{ survey: BaselineSurvey; metric: EngineResult<MetricOutput> }>> {
  return guarded(async () => {
    try {
      const res = await ctx.store.runTransaction((tx) => saveBaselineSurveyTx(tx, ctx.actor, input));
      return {
        success: true,
        message: `Baseline saved: ${res.survey.areaUnits} area, ${res.survey.hedgerowUnits} hedgerow and ${res.survey.watercourseUnits} watercourse units.`,
        data: { survey: res.survey, metric: res.metric },
        validation: res.validation,
      };
    } catch (err) {
      const validation = (err as Error & { validation?: DqOutput }).validation;
      if (validation) return fail('Fix the highlighted problems before saving.', { validation });
      throw err;
    }
  });
}

// ---------------------------------------------------------------------------
// Feasibility (rule-based habitat suitability engine)
// ---------------------------------------------------------------------------

function runFeasibilityTx(tx: Transaction, siteId: string): FeasibilityAssessment {
  const site = requireSite(tx, siteId);
  const parcels = tx.list<HabitatParcel>('parcels').filter((p) => p.siteId === siteId);
  const cfg = loopConfig(tx);
  const result = runFeasibility({
    targetSpecies: site.targetSpecies,
    projectObjective: site.projectObjective,
    parcels: parcels.map((p) => ({
      ukHabCode: p.ukHabCode,
      module: p.module,
      measurement: p.measurementValue,
      condition: p.baselineCondition,
      intervention: p.intervention,
      targetUkHabCode: p.targetUkHabCode,
      targetCondition: p.targetCondition,
    })),
    region: site.region,
    nearestPopulationKm: site.nearestPopulationKm,
    conflictFactors: site.conflictFactors,
    yearsToTargetMultipliers: cfg.yearsToTargetMultipliers,
  });
  const o = result.output;
  const existing = tx.get<Stored<FeasibilityAssessment>>('feasibility', `FA-${siteId}`);
  const fa: Stored<FeasibilityAssessment> = {
    ...(existing ?? { appliedLoopRefinements: [] }),
    id: `FA-${siteId}`,
    assessmentId: `FA-${siteId}`,
    siteId,
    projectObjective: site.projectObjective,
    targetSpecies: o.speciesName ?? site.targetSpecies,
    existingHabitatConditions: parcels.map((p) => `${p.ukHabName}: ${p.measurementValue} ${p.unit}, ${p.baselineCondition}`).join('; ') || 'No parcels recorded.',
    habitatSuitability: o.suitability.band,
    habitatConnectivity: o.connectivity.band,
    climateSuitability: o.climate.label,
    ecologicalConflictRisk: o.conflict.label,
    speciesReintroductionRisks: o.risks,
    assessmentFindings: result.reasons.join(' '),
    recommendation: o.recommendation,
    appliedLoopRefinements: o.appliedLoopAdjustments,
    overallScore: o.overallScore,
    componentScores: {
      suitability: o.suitability.score,
      connectivity: o.connectivity.score,
      climate: o.climate.score,
      conflict: o.conflict.riskScore,
    },
    confidence: result.confidence,
    reasons: result.reasons,
    warnings: result.warnings,
    engineVersion: FEASIBILITY_ENGINE_VERSION,
    engineConfigVersion: `species ${SPECIES_CONFIG_VERSION} / loop v${cfg.version}`,
    computedAt: result.computedAt,
    // A re-run after new data needs a fresh review unless the site is already in Phase B.
    status: site.currentPhase === 'Phase B – Monitoring and Compliance' ? 'Completed' : 'Ready for review',
    reviewDecision: site.currentPhase === 'Phase B – Monitoring and Compliance' ? existing?.reviewDecision : undefined,
    overrideJustification: site.currentPhase === 'Phase B – Monitoring and Compliance' ? existing?.overrideJustification : undefined,
    reviewedBy: site.currentPhase === 'Phase B – Monitoring and Compliance' ? existing?.reviewedBy : undefined,
    reviewedAt: site.currentPhase === 'Phase B – Monitoring and Compliance' ? existing?.reviewedAt : undefined,
  };
  tx.set('feasibility', fa);
  if (site.currentPhase === 'Phase A – Feasibility' && site.feasibilityStatus !== 'Ready for review') {
    tx.set('sites', { ...site, feasibilityStatus: 'Ready for review' });
  }
  return fa;
}

export function rerunFeasibility(ctx: RepoContext, siteId: string): Promise<ActionResult> {
  return guarded(async () => {
    await ctx.store.runTransaction(async (tx) => {
      const site = requireSite(tx, siteId);
      assertCan(ctx.actor, 'feasibility.run', site);
      if (!tx.list<HabitatParcel>('parcels').some((p) => p.siteId === siteId)) {
        throw new Error('Record the baseline survey first; the engine needs habitat parcels.');
      }
      const fa = runFeasibilityTx(tx, siteId);
      await appendAudit(tx, ctx.actor, {
        siteId,
        siteName: site.siteName,
        versionNumber: site.currentVersion,
        activityDescription: 'Feasibility assessment run',
        details: `Rule-based engine ${FEASIBILITY_ENGINE_VERSION}: score ${fa.overallScore} (${fa.habitatSuitability} suitability, ${fa.confidence} confidence).`,
      });
    });
    return ok('Feasibility assessment recalculated.');
  });
}

export function reviewFeasibility(
  ctx: RepoContext,
  siteId: string,
  decision: 'accepted' | 'overridden',
  justification: string,
  overrides?: Partial<Pick<FeasibilityAssessment, 'recommendation' | 'habitatSuitability' | 'ecologicalConflictRisk'>>
): Promise<ActionResult> {
  return guarded(async () => {
    if (decision === 'overridden' && !justification.trim()) return fail('An override needs a written justification.');
    await ctx.store.runTransaction(async (tx) => {
      const site = requireSite(tx, siteId);
      assertCan(ctx.actor, 'feasibility.review', site);
      const fa = tx.get<Stored<FeasibilityAssessment>>('feasibility', `FA-${siteId}`);
      if (!fa || fa.overallScore === undefined) throw new Error('There is no engine assessment to review yet.');
      const reviewed: Stored<FeasibilityAssessment> = {
        ...fa,
        ...(decision === 'overridden' ? overrides : {}),
        reviewDecision: decision,
        overrideJustification: justification.trim() || undefined,
        reviewedBy: ctx.actor.fullName,
        reviewedAt: new Date().toISOString(),
        status: 'Completed',
      };
      tx.set('feasibility', reviewed);
      const updated = commitSiteVersion(tx, ctx.actor, site, { feasibilityStatus: 'Completed' }, `Feasibility ${decision} by reviewer.`, {
        reason: justification || undefined,
      });
      await appendAudit(tx, ctx.actor, {
        siteId,
        siteName: site.siteName,
        versionNumber: updated.currentVersion,
        activityDescription: 'Feasibility assessment reviewed',
        details:
          decision === 'accepted'
            ? `Engine result accepted (score ${fa.overallScore}).`
            : `Engine result overridden: ${justification}. Engine output kept alongside.`,
        before: { recommendation: fa.recommendation, habitatSuitability: fa.habitatSuitability },
        after: decision === 'overridden' ? overrides : undefined,
        reason: justification || undefined,
      });
    });
    return ok(decision === 'accepted' ? 'Feasibility accepted.' : 'Override saved; the engine result is kept for the record.');
  });
}

// ---------------------------------------------------------------------------
// Regulatory pathway (rule-based)
// ---------------------------------------------------------------------------

function refreshRegulatoryTx(tx: Transaction, siteId: string): void {
  const site = requireSite(tx, siteId);
  const parcels = tx.list<HabitatParcel>('parcels').filter((p) => p.siteId === siteId);
  const instruments = tx.list<Stored<Instrument>>('instruments').filter((i) => i.siteId === siteId);
  const result = runRegulatoryPathway({
    clientType: site.clientType,
    projectObjective: site.projectObjective,
    areaHectares: site.areaHectares,
    projectStartDate: site.projectStartDate,
    isDevelopment: site.isDevelopment,
    deliversOffSiteUnits: site.deliversOffSiteUnits,
    elmParticipant: site.elmParticipant,
    targetSpecies: site.targetSpecies,
    lpaName: site.lpaName,
    region: site.region,
    habitatCodes: parcels.map((p) => p.ukHabCode),
    instrumentTypes: instruments.map((i) => i.type),
    instrumentReferences: instruments.map((i) => i.reference),
  });
  const existing = tx.list<RegulatoryRequirement>('regulatory').filter((r) => r.siteId === siteId);
  const keep = new Map(existing.map((r) => [r.ruleId, r.status]));
  for (const r of existing) tx.remove('regulatory', r.id);
  for (const item of result.output.items) {
    tx.set<RegulatoryRequirement>('regulatory', {
      ...item,
      id: `${siteId}-${item.ruleId}`,
      siteId,
      status: keep.get(item.ruleId) ?? 'Pending',
      engineVersion: REGULATORY_ENGINE_VERSION,
    });
  }
  const missingKey = `regMissing-${siteId}`;
  tx.set('appMeta', { id: missingKey, missing: result.output.missingInformation, metricApplied: result.output.metricApplied, confidence: result.confidence });
}

export function updateRegulatoryStatus(ctx: RepoContext, reqId: string, status: RegulatoryStatus): Promise<ActionResult> {
  return guarded(async () => {
    await ctx.store.runTransaction(async (tx) => {
      const req = tx.get<RegulatoryRequirement>('regulatory', reqId);
      if (!req) throw new Error('Requirement not found.');
      const site = requireSite(tx, req.siteId);
      assertCan(ctx.actor, 'regulatory.review', site);
      tx.set('regulatory', { ...req, status });
      await appendAudit(tx, ctx.actor, {
        siteId: site.siteId,
        siteName: site.siteName,
        versionNumber: site.currentVersion,
        activityDescription: 'Regulatory requirement updated',
        details: `${req.framework} (${req.instrumentReference}) → ${status}.`,
        before: req.status,
        after: status,
      });
    });
    return ok('Requirement status updated.');
  });
}

export function markRegulatoryReviewed(ctx: RepoContext, siteId: string): Promise<ActionResult> {
  return guarded(async () => {
    await ctx.store.runTransaction(async (tx) => {
      const site = requireSite(tx, siteId);
      assertCan(ctx.actor, 'regulatory.review', site);
      const updated = commitSiteVersion(tx, ctx.actor, site, { regulatoryPathwayReviewed: true }, 'Regulatory pathway reviewed and confirmed.');
      await appendAudit(tx, ctx.actor, {
        siteId,
        siteName: site.siteName,
        versionNumber: updated.currentVersion,
        activityDescription: 'Regulatory pathway reviewed',
        details: `Regulatory pathway for ${site.siteName} reviewed and confirmed for the Phase B decision.`,
      });
    });
    return ok('Regulatory pathway marked as reviewed.');
  });
}

// ---------------------------------------------------------------------------
// Phase transition (Element B: automatic baseline carry-forward)
// ---------------------------------------------------------------------------

export function phaseBBlockers(tx: Pick<Transaction, 'get' | 'list'>, siteId: string): string[] {
  const site = tx.get<Stored<SiteRecord>>('sites', siteId);
  if (!site) return ['Site not found.'];
  const blockers: string[] = [];
  if (site.currentPhase === 'Phase B – Monitoring and Compliance') blockers.push('The site is already in Phase B.');
  const baseline = tx.list<Stored<BaselineSurvey>>('baselineSurveys').find((b) => b.siteId === siteId);
  if (!baseline) blockers.push('No baseline survey has been recorded.');
  else if (baseline.status !== 'Completed') blockers.push('The baseline survey is not marked Completed.');
  const fa = tx.get<Stored<FeasibilityAssessment>>('feasibility', `FA-${siteId}`);
  if (!fa || fa.status !== 'Completed') blockers.push('The feasibility assessment has not been reviewed.');
  if (!site.regulatoryPathwayReviewed) blockers.push('The regulatory pathway has not been reviewed.');
  return blockers;
}

export function transitionToPhaseB(ctx: RepoContext, siteId: string): Promise<ActionResult> {
  return guarded(async () => {
    const message = await ctx.store.runTransaction(async (tx) => {
      const site = requireSite(tx, siteId);
      assertCan(ctx.actor, 'phase.transition', site);
      const blockers = phaseBBlockers(tx, siteId);
      if (blockers.length) throw new Error(`Cannot move to Phase B yet: ${blockers.join(' ')}`);
      const baseline = tx.list<Stored<BaselineSurvey>>('baselineSurveys').find((b) => b.siteId === siteId) as Stored<BaselineSurvey>;
      const nowIso = new Date().toISOString();
      const today = getTodayISO();
      const year0: Stored<Year0Baseline> = {
        id: siteId,
        siteId,
        carriedForwardAt: nowIso,
        carriedForwardBy: ctx.actor.fullName,
        originalSurveyId: baseline.surveyId,
        originalSurveyVersion: baseline.versionNumber,
        baselineSurveyDate: baseline.surveyDate,
        habitats: baseline.habitats,
        speciesObservations: baseline.speciesObservations,
        regulatoryReferences: site.regulatoryReferences,
        areaUnits: baseline.areaUnits,
        hedgerowUnits: baseline.hedgerowUnits,
        watercourseUnits: baseline.watercourseUnits,
        metricRunId: baseline.metricRunId,
      };
      tx.set('year0Baselines', year0);

      // Generate obligations from any instruments whose terms are already confirmed.
      let generated = 0;
      for (const inst of tx.list<Stored<Instrument>>('instruments').filter((i) => i.siteId === siteId && i.confirmedTerms)) {
        generated += regenerateObligationsTx(tx, inst, site);
      }

      const updated = commitSiteVersion(
        tx,
        ctx.actor,
        site,
        {
          currentPhase: 'Phase B – Monitoring and Compliance',
          feasibilityStatus: 'Completed',
          monitoringStatus: 'Active',
          monitoringStartDate: today,
          currentMonitoringYear: 0,
        },
        `Automatic baseline carry-forward (${baseline.surveyId} ${baseline.versionNumber} → Year 0). Moved to Phase B.`,
        { major: true }
      );
      await appendAudit(tx, ctx.actor, {
        siteId,
        siteName: site.siteName,
        versionNumber: updated.currentVersion,
        activityDescription: 'Baseline carried forward into Phase B',
        details: `Year 0 references baseline ${baseline.surveyId} ${baseline.versionNumber} (no re-entry). ${generated} obligation(s) generated from confirmed instrument terms.`,
        snapshotSummary: 'Phase B – Monitoring and Compliance | Year 0 locked',
      });
      return generated
        ? `${site.siteName} is now in Phase B. Year 0 baseline locked; ${generated} obligations scheduled.`
        : `${site.siteName} is now in Phase B. Year 0 baseline locked. Add the monitoring instrument terms in Survey Schedule to generate the 30-year schedule.`;
    });
    return ok(message);
  });
}

// ---------------------------------------------------------------------------
// Monitoring (Phase B) → observed units, trajectory, data loop observations
// ---------------------------------------------------------------------------

export interface MonitoringSurveyInput {
  siteId: string;
  surveyDate: string;
  surveyor: string;
  monitoringYear: number;
  parcelConditions: ParcelConditionRecord[];
  methodology: string;
  weatherConditions: string;
  speciesObservations: string[];
  ecologicalFindings: string;
  followUpObservations: string;
  linkedScheduleId?: string;
}

export async function addMonitoringSurveyTx(tx: Transaction, actor: SessionUser, input: MonitoringSurveyInput): Promise<MonitoringSurvey> {
  const site = requireSite(tx, input.siteId);
  assertCan(actor, 'monitoring.record', site);
  if (site.currentPhase !== 'Phase B – Monitoring and Compliance') {
    throw new Error('Monitoring surveys can only be recorded once the site is in Phase B.');
  }
  if (!input.surveyDate || input.surveyDate > getTodayISO()) throw new Error('Survey date is missing or in the future.');
  if (!input.surveyor.trim()) throw new Error('Surveyor name is required.');
  if (!(input.monitoringYear >= 1 && input.monitoringYear <= site.monitoringTermYears)) {
    throw new Error(`Monitoring year must be between 1 and ${site.monitoringTermYears}.`);
  }
  const parcels = tx.list<HabitatParcel>('parcels').filter((p) => p.siteId === input.siteId);
  if (!parcels.length) throw new Error('This site has no habitat parcels.');
  const condById = new Map(input.parcelConditions.map((c) => [c.parcelId, c.condition]));
  const missing = parcels.filter((p) => p.intervention !== 'lose' && !condById.has(p.id));
  if (missing.length) throw new Error(`Record a condition for every parcel (${missing.map((p) => p.parcelCode).join(', ')} missing).`);

  const totals: UnitTotals = { areaUnits: 0, hedgerowUnits: 0, watercourseUnits: 0 };
  const updatedParcels = parcels.map((p) => {
    const observed: HabitatCondition = condById.get(p.id) ?? p.currentCondition;
    const units = observedParcelUnits(
      {
        module: p.module,
        ukHabCode: p.ukHabCode,
        targetUkHabCode: p.targetUkHabCode,
        intervention: p.intervention,
        measurement: p.measurementValue,
        strategicSignificance: p.strategicSignificance,
        distinctiveness: p.distinctiveness,
      },
      observed
    );
    const key = p.module === 'area' ? 'areaUnits' : p.module === 'hedgerow' ? 'hedgerowUnits' : 'watercourseUnits';
    totals[key] = Math.round((totals[key] + units) * 100) / 100;
    return {
      ...p,
      currentCondition: observed,
      currentUnits: units,
      surveyDate: input.surveyDate,
      recordedChange:
        observed === p.baselineCondition
          ? `Same as Year 0 (${observed}) in year ${input.monitoringYear}`
          : `${p.baselineCondition} (Year 0) → ${observed} (Year ${input.monitoringYear})`,
    };
  });
  updatedParcels.forEach((p) => tx.set('parcels', p));

  const surveyId = `MS-${input.siteId}-Y${input.monitoringYear}-${uid('').slice(-4)}`;
  const metricRunId = uid('MR');
  const baselineRun = tx.list<MetricRunDoc>('metricRuns').find((m) => m.siteId === input.siteId && m.kind === 'baseline');
  const survey: Stored<MonitoringSurvey> = {
    id: surveyId,
    surveyId,
    siteId: input.siteId,
    surveyDate: input.surveyDate,
    surveyor: input.surveyor.trim(),
    monitoringYear: input.monitoringYear,
    parcelConditions: input.parcelConditions,
    methodology: input.methodology,
    weatherConditions: input.weatherConditions,
    speciesObservations: input.speciesObservations,
    ecologicalFindings: input.ecologicalFindings,
    keyObservations: input.ecologicalFindings.slice(0, 140),
    followUpObservations: input.followUpObservations,
    linkedScheduleId: input.linkedScheduleId,
    metricRunId,
    ...totals,
  };
  tx.set('monitoringSurveys', survey);
  if (baselineRun) {
    tx.set<MetricRunDoc>('metricRuns', {
      id: metricRunId,
      siteId: input.siteId,
      kind: 'monitoring',
      surveyId,
      monitoringYear: input.monitoringYear,
      recordedDate: input.surveyDate,
      result: baselineRun.result,
      observed: totals,
    });
  }

  // Trajectory + data loop observations
  const cfg = loopConfig(tx);
  const trajectory = runTrajectory(
    updatedParcels
      .filter((p) => p.intervention !== 'lose')
      .map((p) => ({
        parcelId: p.id,
        label: p.parcelCode,
        ukHabCode: p.ukHabCode,
        baselineCondition: p.baselineCondition,
        intervention: p.intervention,
        targetUkHabCode: p.targetUkHabCode,
        targetCondition: p.targetCondition,
        observedCondition: p.currentCondition,
        monitoringYear: input.monitoringYear,
      })),
    cfg.yearsToTargetMultipliers
  );
  const observations = observationsFromSurvey(trajectory.output.parcels, {
    siteId: input.siteId,
    surveyId,
    monitoringYear: input.monitoringYear,
    recordedAt: new Date().toISOString(),
    nextId: (i) => `FB-${surveyId}-${i + 1}`,
  });
  observations.forEach((o) => tx.set<Stored<DataLoopFeedback>>('dataLoop', { ...o, id: o.feedbackId }));

  // Complete the linked (or matching) survey obligation.
  const schedules = tx.list<Stored<SurveyScheduleItem>>('schedules').filter((s) => s.siteId === input.siteId);
  const target =
    schedules.find((s) => s.scheduleId === input.linkedScheduleId) ??
    schedules.find((s) => s.obligationType === 'survey' && s.monitoringYear === input.monitoringYear && !s.completedDate);
  if (target) tx.set('schedules', { ...target, status: 'Completed', completedDate: input.surveyDate });

  const updated = commitSiteVersion(
    tx,
    actor,
    site,
    { currentMonitoringYear: Math.max(site.currentMonitoringYear ?? 0, input.monitoringYear) },
    `Year ${input.monitoringYear} monitoring survey ${surveyId} recorded.`
  );
  await appendAudit(tx, actor, {
    siteId: input.siteId,
    siteName: site.siteName,
    versionNumber: updated.currentVersion,
    activityDescription: 'Monitoring survey recorded',
    details: `Year ${input.monitoringYear}: ${totals.areaUnits} area / ${totals.hedgerowUnits} hedgerow / ${totals.watercourseUnits} watercourse units observed. Trajectory: ${trajectory.band}. ${observations.length} data-loop observation(s). Year 0 unchanged.`,
    after: totals,
  });
  return survey;
}

export function addMonitoringSurvey(ctx: RepoContext, input: MonitoringSurveyInput): Promise<ActionResult<MonitoringSurvey>> {
  return guarded(async () => {
    const survey = await ctx.store.runTransaction((tx) => addMonitoringSurveyTx(tx, ctx.actor, input));
    return ok(`Year ${survey.monitoringYear} survey saved: ${survey.areaUnits} area units observed.`, survey);
  });
}

// ---------------------------------------------------------------------------
// Instruments + obligation schedule (Element E)
// ---------------------------------------------------------------------------

export interface InstrumentInput {
  siteId: string;
  type: InstrumentType;
  reference: string;
  authority: string;
  startDate: string;
  rawTermsText: string;
}

export async function addInstrumentTx(tx: Transaction, actor: SessionUser, input: InstrumentInput): Promise<Instrument> {
  const site = requireSite(tx, input.siteId);
  assertCan(actor, 'instrument.manage', site);
  if (!input.reference.trim()) throw new Error('Instrument reference is required.');
  if (!input.startDate || Number.isNaN(Date.parse(input.startDate))) throw new Error('A valid start date is required.');
  const parsed = parseInstrumentText(input.rawTermsText);
  const instrumentId = uid('INS');
  const inst: Stored<Instrument> = {
    id: instrumentId,
    instrumentId,
    siteId: input.siteId,
    type: input.type,
    reference: input.reference.trim(),
    authority: input.authority.trim(),
    startDate: input.startDate,
    rawTermsText: input.rawTermsText,
    extractedTerms: parsed.output.terms,
    parserWarnings: parsed.warnings,
    createdAt: new Date().toISOString(),
    createdBy: actor.fullName,
  };
  tx.set('instruments', inst);
  const refs = Array.from(new Set([...site.regulatoryReferences, inst.reference]));
  const updated = commitSiteVersion(
    tx,
    actor,
    site,
    {
      regulatoryReferences: refs,
      regulatoryInstrument: site.regulatoryInstrument === 'Not yet recorded' ? `${INSTRUMENT_TYPE_LABELS[inst.type]} ${inst.reference}` : site.regulatoryInstrument,
    },
    `Instrument ${inst.reference} recorded.`
  );
  refreshRegulatoryTx(tx, input.siteId);
  await appendAudit(tx, actor, {
    siteId: input.siteId,
    siteName: site.siteName,
    versionNumber: updated.currentVersion,
    activityDescription: 'Instrument recorded',
    details: `${INSTRUMENT_TYPE_LABELS[inst.type]} ${inst.reference}: parser found ${parsed.output.terms.length} term(s) (${parsed.confidence} confidence). Awaiting confirmation.`,
  });
  return inst;
}

export function addInstrument(ctx: RepoContext, input: InstrumentInput): Promise<ActionResult<Instrument>> {
  return guarded(async () => {
    const inst = await ctx.store.runTransaction((tx) => addInstrumentTx(tx, ctx.actor, input));
    return ok('Instrument saved. Check and confirm the extracted terms to generate the schedule.', inst);
  });
}

function regenerateObligationsTx(tx: Transaction, inst: Stored<Instrument>, site: SiteRecord): number {
  if (!inst.confirmedTerms) return 0;
  const existing = tx.list<Stored<SurveyScheduleItem>>('schedules').filter((s) => s.instrumentId === inst.instrumentId);
  const completed = new Map(existing.filter((s) => s.completedDate).map((s) => [s.scheduleId, s]));
  for (const s of existing) if (!s.completedDate) tx.remove('schedules', s.id);
  const items = generateObligations(inst.confirmedTerms, {
    siteId: site.siteId,
    instrumentId: inst.instrumentId,
    instrumentLabel: `${INSTRUMENT_TYPE_LABELS[inst.type]} ${inst.reference}`,
    startDate: inst.startDate,
    assignedSurveyor: 'Unassigned',
  });
  let count = 0;
  for (const it of items) {
    if (completed.has(it.scheduleId)) continue;
    tx.set<Stored<SurveyScheduleItem>>('schedules', { ...it, id: it.scheduleId });
    count++;
  }
  return count;
}

export function confirmInstrumentTerms(ctx: RepoContext, instrumentId: string, terms: InstrumentTerms): Promise<ActionResult<number>> {
  return guarded(async () => {
    if (!terms.surveyYears.length) return fail('Enter at least one monitoring year.');
    if (!(terms.termYears >= 1 && terms.termYears <= 125)) return fail('Term length must be between 1 and 125 years.');
    const count = await ctx.store.runTransaction(async (tx) => {
      const inst = tx.get<Stored<Instrument>>('instruments', instrumentId);
      if (!inst) throw new Error('Instrument not found.');
      const site = requireSite(tx, inst.siteId);
      assertCan(ctx.actor, 'instrument.manage', site);
      const confirmed: Stored<Instrument> = {
        ...inst,
        confirmedTerms: { ...terms, surveyYears: Array.from(new Set(terms.surveyYears)).sort((a, b) => a - b) },
        termsConfirmedBy: ctx.actor.fullName,
        termsConfirmedAt: new Date().toISOString(),
      };
      tx.set('instruments', confirmed);
      const generated = site.currentPhase === 'Phase B – Monitoring and Compliance' ? regenerateObligationsTx(tx, confirmed, site) : 0;
      await appendAudit(tx, ctx.actor, {
        siteId: site.siteId,
        siteName: site.siteName,
        versionNumber: site.currentVersion,
        activityDescription: 'Instrument terms confirmed',
        details: `${inst.reference}: survey years ${confirmed.confirmedTerms?.surveyYears.join(', ')} over ${terms.termYears} years. ${generated} obligation(s) generated.`,
        before: inst.confirmedTerms,
        after: confirmed.confirmedTerms,
      });
      return generated;
    });
    return ok(
      count ? `Terms confirmed; ${count} obligations scheduled.` : 'Terms confirmed. The schedule is generated when the site moves to Phase B.',
      count
    );
  });
}

export function addManualObligation(
  ctx: RepoContext,
  item: Omit<SurveyScheduleItem, 'scheduleId' | 'status' | 'generatedBy'>
): Promise<ActionResult> {
  return guarded(async () => {
    if (!item.surveyName.trim() || !item.dueDate) return fail('Name and due date are required.');
    await ctx.store.runTransaction(async (tx) => {
      const site = requireSite(tx, item.siteId);
      assertCan(ctx.actor, 'schedule.manage', site);
      const scheduleId = uid('SCH');
      tx.set<Stored<SurveyScheduleItem>>('schedules', { ...item, id: scheduleId, scheduleId, status: 'Upcoming', generatedBy: 'manual' });
      await appendAudit(tx, ctx.actor, {
        siteId: site.siteId,
        siteName: site.siteName,
        versionNumber: site.currentVersion,
        activityDescription: 'Survey schedule updated',
        details: `Added "${item.surveyName}" due ${item.dueDate}.`,
      });
    });
    return ok('Obligation added.');
  });
}

export function updateObligation(
  ctx: RepoContext,
  scheduleId: string,
  updates: Partial<Pick<SurveyScheduleItem, 'surveyName' | 'dueDate' | 'assignedSurveyor' | 'completedDate'>>
): Promise<ActionResult> {
  return guarded(async () => {
    await ctx.store.runTransaction(async (tx) => {
      const item = tx.get<Stored<SurveyScheduleItem>>('schedules', scheduleId);
      if (!item) throw new Error('Obligation not found.');
      const site = requireSite(tx, item.siteId);
      assertCan(ctx.actor, 'schedule.manage', site);
      const next = { ...item, ...updates, status: updates.completedDate ? ('Completed' as const) : item.status };
      tx.set('schedules', next);
      await appendAudit(tx, ctx.actor, {
        siteId: site.siteId,
        siteName: site.siteName,
        versionNumber: site.currentVersion,
        activityDescription: 'Survey schedule updated',
        details: `${item.surveyName}: ${Object.keys(updates).join(', ')} changed.`,
        before: { dueDate: item.dueDate, assignedSurveyor: item.assignedSurveyor, completedDate: item.completedDate },
        after: updates,
      });
    });
    return ok('Obligation updated.');
  });
}

// ---------------------------------------------------------------------------
// Data loop (Element C)
// ---------------------------------------------------------------------------

export function reviewFeedback(ctx: RepoContext, feedbackId: string, status: FeedbackReviewStatus, refinement: string): Promise<ActionResult> {
  return guarded(async () => {
    await ctx.store.runTransaction(async (tx) => {
      const fb = tx.get<Stored<DataLoopFeedback>>('dataLoop', feedbackId);
      if (!fb) throw new Error('Observation not found.');
      const site = requireSite(tx, fb.siteId);
      assertCan(ctx.actor, 'dataLoop.review', site);
      tx.set('dataLoop', { ...fb, reviewStatus: status, proposedRefinement: refinement, reviewedBy: ctx.actor.fullName });
      await appendAudit(tx, ctx.actor, {
        siteId: site.siteId,
        siteName: site.siteName,
        versionNumber: site.currentVersion,
        activityDescription: 'Data loop observation reviewed',
        details: `${feedbackId} → ${status}. Historical records unchanged.`,
      });
    });
    return ok('Observation reviewed.');
  });
}

export function runLoopAnalysis(ctx: RepoContext): Promise<ActionResult<number>> {
  return guarded(async () => {
    assertCan(ctx.actor, 'dataLoop.review');
    const count = await ctx.store.runTransaction((tx) => {
      const proposals = proposeAdjustments(
        tx.list<Stored<DataLoopFeedback>>('dataLoop'),
        loopConfig(tx),
        tx.list<Stored<LoopAdjustment>>('loopAdjustments')
      );
      proposals.output.forEach((p) => tx.set<Stored<LoopAdjustment>>('loopAdjustments', { ...p, id: p.adjustmentId }));
      tx.set('appMeta', { id: 'loopLastRun', at: new Date().toISOString(), reasons: proposals.reasons, confidence: proposals.confidence });
      return proposals.output.length;
    });
    return ok(count ? `${count} adjustment(s) proposed for review.` : 'No consistent pattern across the portfolio yet.', count);
  });
}

export function decideAdjustment(ctx: RepoContext, adjustmentId: string, approve: boolean): Promise<ActionResult> {
  return guarded(async () => {
    await ctx.store.runTransaction(async (tx) => {
      assertCan(ctx.actor, 'dataLoop.review');
      const adj = tx.get<Stored<LoopAdjustment>>('loopAdjustments', adjustmentId);
      if (!adj || adj.status !== 'Proposed') throw new Error('Adjustment not found or already decided.');
      const decided = { ...adj, status: approve ? ('Approved' as const) : ('Rejected' as const), decidedBy: ctx.actor.fullName, decidedAt: new Date().toISOString() };
      if (approve) {
        const next = applyAdjustment(loopConfig(tx), adj, ctx.actor.fullName);
        tx.set('engineConfig', next);
        decided.configVersion = next.version;
        // Re-run feasibility for Phase A sites so future assessments use the new assumption.
        for (const s of tx.list<Stored<SiteRecord>>('sites').filter((x) => x.currentPhase === 'Phase A – Feasibility')) {
          if (tx.list<HabitatParcel>('parcels').some((p) => p.siteId === s.siteId)) runFeasibilityTx(tx, s.siteId);
        }
      }
      tx.set('loopAdjustments', decided);
      await appendAudit(tx, ctx.actor, {
        siteId: 'PORTFOLIO',
        siteName: 'Portfolio',
        versionNumber: `loop v${loopConfig(tx).version}`,
        activityDescription: approve ? 'Data loop adjustment approved' : 'Data loop adjustment rejected',
        details: `${findHabitat(adj.habitatCode)?.name ?? adj.habitatCode}: years-to-target multiplier ${adj.currentValue} → ${adj.proposedValue} ${approve ? 'applied' : 'rejected'}.`,
        before: adj.currentValue,
        after: approve ? adj.proposedValue : adj.currentValue,
      });
    });
    return ok(approve ? 'Adjustment approved; future assessments use the new assumption.' : 'Adjustment rejected.');
  });
}

// ---------------------------------------------------------------------------
// Species records
// ---------------------------------------------------------------------------

export async function addSpeciesRecordsTx(tx: Transaction, actor: SessionUser, siteId: string, records: Omit<SpeciesRecord, 'recordId' | 'siteId'>[]): Promise<number> {
  const site = requireSite(tx, siteId);
  assertCan(actor, 'baseline.record', site);
  for (const r of records) {
    const recordId = uid('SP');
    tx.set<Stored<SpeciesRecord>>('speciesRecords', { ...r, id: recordId, recordId, siteId });
  }
  await appendAudit(tx, actor, {
    siteId,
    siteName: site.siteName,
    versionNumber: site.currentVersion,
    activityDescription: 'Species records added',
    details: `${records.length} species record(s) added (${records.filter((r) => r.isSensitive).length} sensitive).`,
  });
  return records.length;
}

export function addSpeciesRecords(ctx: RepoContext, siteId: string, records: Omit<SpeciesRecord, 'recordId' | 'siteId'>[]): Promise<ActionResult> {
  return guarded(async () => {
    const n = await ctx.store.runTransaction((tx) => addSpeciesRecordsTx(tx, ctx.actor, siteId, records));
    return ok(`${n} species record(s) saved.`);
  });
}

// ---------------------------------------------------------------------------
// Reports (Element D)
// ---------------------------------------------------------------------------

export function generateReport(
  ctx: RepoContext,
  siteId: string,
  reportType: ReportType,
  reportingPeriod: string,
  relevantSurveyId?: string
): Promise<ActionResult<GeneratedReport>> {
  return guarded(async () => {
    const report = await ctx.store.runTransaction(async (tx) => {
      const site = requireSite(tx, siteId);
      assertCan(ctx.actor, 'report.generate', site);
      const report = buildReport(tx, site, reportType, reportingPeriod, ctx.actor.fullName, relevantSurveyId);
      tx.set<Stored<GeneratedReport>>('reports', { ...report, id: report.reportId });
      await appendAudit(tx, ctx.actor, {
        siteId,
        siteName: site.siteName,
        versionNumber: site.currentVersion,
        activityDescription: 'Compliance report generated',
        details: `${reportType} ${report.reportId} for "${reportingPeriod}" from site record ${site.currentVersion}.`,
        snapshotSummary: report.title,
      });
      return report;
    });
    return ok(`${reportType} generated.`, report);
  });
}

// ---------------------------------------------------------------------------
// CSV imports — all rows in ONE transaction (all or nothing) + an import log record
// ---------------------------------------------------------------------------


function logImportTx(
  tx: Transaction,
  actor: SessionUser,
  rec: Omit<CsvImportRecord, 'importId' | 'importedBy' | 'importedAt'>
): void {
  const importId = uid('CSV');
  tx.set<Stored<CsvImportRecord>>('csvImports', {
    ...rec,
    id: importId,
    importId,
    importedBy: actor.fullName,
    importedAt: new Date().toISOString(),
  });
}

export interface ImportMeta {
  fileName: string;
  rowsTotal: number;
  rejected: string[];
}

export function importSites(ctx: RepoContext, rows: SiteInput[], meta: ImportMeta): Promise<ActionResult<number>> {
  return guarded(async () => {
    assertCan(ctx.actor, 'site.create');
    const n = await ctx.store.runTransaction(async (tx) => {
      for (const r of rows) await createSiteTx(tx, ctx.actor, r);
      logImportTx(tx, ctx.actor, { templateType: 'sites', fileName: meta.fileName, rowsTotal: meta.rowsTotal, rowsImported: rows.length, rowsRejected: meta.rejected.length, errors: meta.rejected.slice(0, 50) });
      return rows.length;
    });
    return ok(`${n} site(s) imported.`, n);
  });
}

export function importSpecies(ctx: RepoContext, siteId: string, rows: Omit<SpeciesRecord, 'recordId' | 'siteId'>[], meta: ImportMeta): Promise<ActionResult<number>> {
  return guarded(async () => {
    const n = await ctx.store.runTransaction(async (tx) => {
      const count = await addSpeciesRecordsTx(tx, ctx.actor, siteId, rows);
      logImportTx(tx, ctx.actor, { siteId, templateType: 'species_records', fileName: meta.fileName, rowsTotal: meta.rowsTotal, rowsImported: count, rowsRejected: meta.rejected.length, errors: meta.rejected.slice(0, 50) });
      return count;
    });
    return ok(`${n} species record(s) imported.`, n);
  });
}

export function importInstruments(ctx: RepoContext, siteId: string, rows: InstrumentInput[], meta: ImportMeta): Promise<ActionResult<number>> {
  return guarded(async () => {
    const n = await ctx.store.runTransaction(async (tx) => {
      for (const r of rows) await addInstrumentTx(tx, ctx.actor, { ...r, siteId });
      logImportTx(tx, ctx.actor, { siteId, templateType: 'instruments', fileName: meta.fileName, rowsTotal: meta.rowsTotal, rowsImported: rows.length, rowsRejected: meta.rejected.length, errors: meta.rejected.slice(0, 50) });
      return rows.length;
    });
    return ok(`${n} instrument(s) imported. Confirm each one's extracted terms.`, n);
  });
}

/** Records a CSV that was loaded into a form (parcels, monitoring) — the form save does the write. */
export function logFormImport(ctx: RepoContext, siteId: string, templateType: string, meta: ImportMeta, imported: number): Promise<ActionResult> {
  return guarded(async () => {
    await ctx.store.runTransaction((tx) => {
      logImportTx(tx, ctx.actor, { siteId, templateType, fileName: meta.fileName, rowsTotal: meta.rowsTotal, rowsImported: imported, rowsRejected: meta.rejected.length, errors: meta.rejected.slice(0, 50) });
    });
    return ok('Import logged.');
  });
}

export type { AuditTrailEntry };
