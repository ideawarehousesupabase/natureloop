import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { EMPTY_LOOP_CONFIG, type DataLoopConfig } from '@/engines/dataloop/dataLoopEngine';
import { computeStatus } from '@/engines/scheduler/obligationScheduler';
import { canViewSite, isStaff } from '@/services/accessControl';
import * as repo from '@/services/siteRepository';
import type { MetricRunDoc, Stored } from '@/services/siteRepository';
import { getDataStore, type CollectionName, type DataStore, type StoredDoc } from '@/storage';
import type {
  AuditTrailEntry,
  BaselineSurvey,
  BiodiversityMetricPoint,
  CsvImportRecord,
  DataLoopFeedback,
  FeasibilityAssessment,
  GeneratedReport,
  HabitatParcel,
  Instrument,
  LoopAdjustment,
  MonitoringSurvey,
  RegulatoryRequirement,
  SiteRecord,
  SpeciesRecord,
  SurveyScheduleItem,
  Year0Baseline,
} from '@/types/ecological';
import { getTodayISO } from '@/utils/dateUtils';
import { useAuth } from './AuthContext';

/** Live subscription to one collection. Re-renders whenever the collection changes (any tab). */
export function useCollection<T extends StoredDoc>(store: DataStore, name: CollectionName): T[] {
  const [docs, setDocs] = useState<T[]>(() => store.peek<T>(name));
  useEffect(() => store.subscribe<T>(name, setDocs), [store, name]);
  return docs;
}

export interface RegulatoryMeta {
  missing: string[];
  metricApplied: string;
  confidence: string;
}

type Bound<F> = F extends (ctx: repo.RepoContext, ...args: infer A) => infer R ? (...args: A) => R : never;

const REPO_ACTIONS = [
  'createSite',
  'updateSite',
  'setSiteMembers',
  'saveBaselineSurvey',
  'rerunFeasibility',
  'reviewFeasibility',
  'updateRegulatoryStatus',
  'markRegulatoryReviewed',
  'transitionToPhaseB',
  'addMonitoringSurvey',
  'addInstrument',
  'confirmInstrumentTerms',
  'addManualObligation',
  'updateObligation',
  'reviewFeedback',
  'runLoopAnalysis',
  'decideAdjustment',
  'addSpeciesRecords',
  'generateReport',
  'importSites',
  'importSpecies',
  'importInstruments',
  'logFormImport',
] as const;

type RepoActions = { [K in (typeof REPO_ACTIONS)[number]]: Bound<(typeof repo)[K]> };

interface SiteContextValue extends RepoActions {
  store: DataStore;
  /** False while the signed-in user's data is still loading. */
  ready: boolean;
  sites: SiteRecord[];
  selectedSiteId: string;
  setSelectedSiteId: (siteId: string) => void;
  selectedSite: SiteRecord | undefined;
  habitats: HabitatParcel[];
  speciesRecords: SpeciesRecord[];
  baselineSurveys: BaselineSurvey[];
  year0Baselines: Record<string, Year0Baseline>;
  feasibilityAssessments: FeasibilityAssessment[];
  regulatoryRequirements: RegulatoryRequirement[];
  regulatoryMeta: Record<string, RegulatoryMeta>;
  monitoringSurveys: MonitoringSurvey[];
  metricRuns: MetricRunDoc[];
  metricHistory: BiodiversityMetricPoint[];
  surveySchedules: SurveyScheduleItem[];
  instruments: Instrument[];
  feedbackRecords: DataLoopFeedback[];
  loopAdjustments: LoopAdjustment[];
  loopConfig: DataLoopConfig;
  loopLastRun?: { at: string; reasons: string[]; confidence: string };
  reports: GeneratedReport[];
  auditTrail: AuditTrailEntry[];
  csvImports: CsvImportRecord[];
  phaseBBlockers: (siteId: string) => string[];
}

const SiteContext = createContext<SiteContextValue | undefined>(undefined);

interface MetaDoc extends StoredDoc {
  [key: string]: unknown;
}

export const SiteProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const store = useMemo(() => getDataStore(), []);
  const [ready, setReady] = useState(store.provider === 'local');
  useEffect(() => {
    store.setSessionUser(user?.id ?? null);
  }, [store, user?.id]);
  useEffect(() => {
    let cancelled = false;
    if (store.provider === 'local') return;
    setReady(false);
    void store.whenReady(user?.id ?? null).then(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [store, user?.id]);

  const allSites = useCollection<Stored<SiteRecord>>(store, 'sites');
  const parcels = useCollection<HabitatParcel>(store, 'parcels');
  const species = useCollection<Stored<SpeciesRecord>>(store, 'speciesRecords');
  const baselines = useCollection<Stored<BaselineSurvey>>(store, 'baselineSurveys');
  const year0 = useCollection<Stored<Year0Baseline>>(store, 'year0Baselines');
  const feasibility = useCollection<Stored<FeasibilityAssessment>>(store, 'feasibility');
  const regulatory = useCollection<RegulatoryRequirement>(store, 'regulatory');
  const monitoring = useCollection<Stored<MonitoringSurvey>>(store, 'monitoringSurveys');
  const metricRuns = useCollection<MetricRunDoc>(store, 'metricRuns');
  const instruments = useCollection<Stored<Instrument>>(store, 'instruments');
  const schedules = useCollection<Stored<SurveyScheduleItem>>(store, 'schedules');
  const feedback = useCollection<Stored<DataLoopFeedback>>(store, 'dataLoop');
  const adjustments = useCollection<Stored<LoopAdjustment>>(store, 'loopAdjustments');
  const engineConfig = useCollection<DataLoopConfig & StoredDoc>(store, 'engineConfig');
  const reports = useCollection<Stored<GeneratedReport>>(store, 'reports');
  const audit = useCollection<Stored<AuditTrailEntry>>(store, 'auditLog');
  const csvImports = useCollection<Stored<CsvImportRecord>>(store, 'csvImports');
  const appMeta = useCollection<MetaDoc>(store, 'appMeta');

  // Today's date, refreshed every minute so obligation statuses roll over at midnight.
  const [today, setToday] = useState(getTodayISO());
  useEffect(() => {
    const t = window.setInterval(() => setToday(getTodayISO()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const sites = useMemo(
    () => allSites.filter((s) => canViewSite(user, s)).sort((a, b) => a.siteId.localeCompare(b.siteId)),
    [allSites, user]
  );
  const visible = useMemo(() => new Set(sites.map((s) => s.siteId)), [sites]);
  const mine = <T extends { siteId: string }>(list: T[]) => list.filter((x) => visible.has(x.siteId));

  const [selectedSiteId, setSelectedSiteId] = useState('');
  useEffect(() => {
    if (!sites.length) {
      if (selectedSiteId) setSelectedSiteId('');
    } else if (!visible.has(selectedSiteId)) {
      setSelectedSiteId(sites[0].siteId);
    }
  }, [sites, visible, selectedSiteId]);
  const selectedSite = sites.find((s) => s.siteId === selectedSiteId);

  const staff = user ? isStaff(user.role) : false;
  const speciesRecords = useMemo(
    () =>
      mine(species).map((r) =>
        r.isSensitive && !staff
          ? { ...r, latitude: undefined, longitude: undefined, gridReference: r.gridReference?.replace(/\s+/g, '').slice(0, 6) }
          : r
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [species, visible, staff]
  );

  const metricHistory = useMemo<BiodiversityMetricPoint[]>(() => {
    const points: BiodiversityMetricPoint[] = [];
    for (const run of metricRuns.filter((m) => visible.has(m.siteId))) {
      const baselineRun = metricRuns.find((m) => m.siteId === run.siteId && m.kind === 'baseline');
      const target = baselineRun?.result.output.totals;
      const nz = (n: number) => (n > 0 ? n : null);
      points.push({
        id: run.id,
        siteId: run.siteId,
        yearLabel: run.kind === 'baseline' ? 'Year 0 (Baseline)' : `Year ${run.monitoringYear}`,
        monitoringYear: run.monitoringYear,
        recordedDate: run.recordedDate,
        areaHabitatUnits: run.observed.areaUnits,
        hedgerowUnits: nz(run.observed.hedgerowUnits),
        watercourseUnits: nz(run.observed.watercourseUnits),
        targetAreaUnits: target ? target.area.post : null,
        notes: run.kind === 'baseline' ? `Baseline metric (${run.result.band})` : `Monitoring survey ${run.surveyId}`,
        metricRunId: run.id,
      });
    }
    return points.sort((a, b) => a.siteId.localeCompare(b.siteId) || a.monitoringYear - b.monitoringYear || a.recordedDate.localeCompare(b.recordedDate));
  }, [metricRuns, visible]);

  const surveySchedules = useMemo(
    () =>
      mine(schedules)
        .map((s) => ({ ...s, status: computeStatus(s, today) }))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schedules, visible, today]
  );

  const regulatoryMeta = useMemo(() => {
    const out: Record<string, RegulatoryMeta> = {};
    for (const m of appMeta) {
      if (m.id.startsWith('regMissing-')) out[m.id.slice('regMissing-'.length)] = m as unknown as RegulatoryMeta;
    }
    return out;
  }, [appMeta]);

  const loopLastRun = appMeta.find((m) => m.id === 'loopLastRun') as unknown as SiteContextValue['loopLastRun'];

  const actions = useMemo(() => {
    const out = {} as Record<string, unknown>;
    for (const name of REPO_ACTIONS) {
      const fn = repo[name] as (ctx: repo.RepoContext, ...args: unknown[]) => Promise<repo.ActionResult<unknown>>;
      out[name] = (...args: unknown[]) =>
        user ? fn({ store, actor: user }, ...args) : Promise.resolve({ success: false, message: 'Please sign in to continue.' });
    }
    return out as unknown as RepoActions;
  }, [store, user]);

  const value: SiteContextValue = {
    ...actions,
    store,
    ready,
    sites,
    selectedSiteId,
    setSelectedSiteId,
    selectedSite,
    habitats: mine(parcels),
    speciesRecords,
    baselineSurveys: mine(baselines),
    year0Baselines: Object.fromEntries(mine(year0).map((y) => [y.siteId, y])),
    feasibilityAssessments: mine(feasibility),
    regulatoryRequirements: mine(regulatory).sort((a, b) => a.roadmapOrder - b.roadmapOrder),
    regulatoryMeta,
    monitoringSurveys: mine(monitoring).sort((a, b) => a.monitoringYear - b.monitoringYear),
    metricRuns: metricRuns.filter((m) => visible.has(m.siteId)),
    metricHistory,
    surveySchedules,
    instruments: mine(instruments),
    feedbackRecords: mine(feedback).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    loopAdjustments: staff ? [...adjustments].sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)) : [],
    loopConfig: engineConfig.find((c) => c.id === 'dataLoop') ?? EMPTY_LOOP_CONFIG,
    loopLastRun,
    reports: mine(reports).sort((a, b) => b.generatedAt.localeCompare(a.generatedAt)),
    auditTrail: audit
      .filter((a) => visible.has(a.siteId) || (a.siteId === 'PORTFOLIO' && staff))
      .sort((a, b) => b.sequence - a.sequence),
    csvImports: [...csvImports].filter((c) => !c.siteId || visible.has(c.siteId)).sort((a, b) => b.importedAt.localeCompare(a.importedAt)),
    phaseBBlockers: (siteId: string) =>
      repo.phaseBBlockers(
        {
          get: <T extends StoredDoc>(c: CollectionName, id: string) => (store.peek<T>(c).find((d) => d.id === id) ?? null),
          list: <T extends StoredDoc>(c: CollectionName) => store.peek<T>(c),
        },
        siteId
      ),
  };

  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
};

export function useSiteContext(): SiteContextValue {
  const ctx = useContext(SiteContext);
  if (!ctx) throw new Error('useSiteContext must be used within a SiteProvider');
  return ctx;
}
