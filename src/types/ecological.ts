export type ProjectPhase = 'Phase A – Feasibility' | 'Phase B – Monitoring and Compliance';

export type ClientType =
  | 'Habitat Bank Operator'
  | 'Farm Estate'
  | 'Developer'
  | 'Community Land Trust'
  | 'Conservation Organisation';

export const CLIENT_TYPES: ClientType[] = [
  'Habitat Bank Operator',
  'Farm Estate',
  'Developer',
  'Community Land Trust',
  'Conservation Organisation',
];

export type HabitatCategory =
  | 'Grassland'
  | 'Woodland'
  | 'Hedgerow'
  | 'Watercourse'
  | 'Wetland'
  | 'Other Habitat';

export const HABITAT_CATEGORIES: HabitatCategory[] = [
  'Grassland',
  'Woodland',
  'Hedgerow',
  'Watercourse',
  'Wetland',
  'Other Habitat',
];

export type MetricModule = 'area' | 'hedgerow' | 'watercourse';

export type MeasurementUnit = 'hectares' | 'km';

export type HabitatCondition = 'Good' | 'Fairly Good' | 'Moderate' | 'Fairly Poor' | 'Poor' | 'N/A';

export const HABITAT_CONDITIONS: HabitatCondition[] = [
  'Good',
  'Fairly Good',
  'Moderate',
  'Fairly Poor',
  'Poor',
  'N/A',
];

export type HabitatDistinctiveness = 'Very High' | 'High' | 'Medium' | 'Low' | 'Very Low';

export type StrategicSignificance = 'High' | 'Medium' | 'Low';

/** What is planned for a baseline parcel. */
export type InterventionType = 'retain' | 'enhance' | 'create' | 'lose';

export const INTERVENTION_LABELS: Record<InterventionType, string> = {
  retain: 'Retain as existing',
  enhance: 'Enhance condition',
  create: 'Create new habitat',
  lose: 'Lost to development',
};

/** Location of off-site habitat relative to the impact site (Defra spatial risk). */
export type SpatialRisk = 'same' | 'neighbouring' | 'beyond';

export type BaselineSurveyStatus = 'Completed' | 'In Progress' | 'Pending';
export type FeasibilityStatus = 'Ready for review' | 'Completed' | 'Pending' | 'Under Review';
export type MonitoringStatus = 'Active' | 'Not Started' | 'Pending Setup';

export interface SiteVersionSnapshot {
  versionNumber: string;
  recordedAt: string;
  recordedBy: string;
  recordedRole: string;
  changeSummary: string;
  reason?: string;
  phase: ProjectPhase;
  areaHectares: number;
  regulatoryInstrument: string;
  habitatSummary: string;
}

export interface SiteRecord {
  siteId: string;
  siteName: string;
  location: string;
  /** Computed from the boundary when one is uploaded; otherwise entered at scoping. */
  areaHectares: number;
  areaSource: 'boundary' | 'entered';
  clientOrganisation: string;
  clientType: ClientType;
  projectObjective: string;
  currentPhase: ProjectPhase;
  existingHabitatTypes: string[];
  accessConstraints: string;
  regulatoryInstrument: string;
  regulatoryReferences: string[];
  monitoringTermYears: number;
  targetSpecies?: string;
  projectStartDate: string;
  baselineSurveyStatus: BaselineSurveyStatus;
  feasibilityStatus: FeasibilityStatus;
  regulatoryPathwayReviewed: boolean;
  monitoringStatus: MonitoringStatus;
  monitoringStartDate?: string;
  currentMonitoringYear?: number;
  latestUpdate: string;
  currentVersion: string;
  versions: SiteVersionSnapshot[];

  // Scoping facts used by the rule-based engines
  lpaName?: string;
  gridReference?: string;
  region?: string;
  /** Site is a development that must deliver BNG (vs a habitat bank / estate). */
  isDevelopment?: boolean;
  /** Site sells or supplies off-site biodiversity units. */
  deliversOffSiteUnits?: boolean;
  elmParticipant?: boolean;
  offSiteSpatialRisk?: SpatialRisk;
  /** Distance (km) to the nearest known population of the target species, if known. */
  nearestPopulationKm?: number;
  /** Conflict factors flagged at scoping (keys from speciesProfiles conflictFactors). */
  conflictFactors?: string[];
  /** GeoJSON FeatureCollection/Feature (simplified) of the site boundary, stored as text. */
  boundaryGeoJSON?: string;

  /** User ids that can see this site (ecologists see every site). */
  memberUids: string[];
  createdBy: string;
  createdAt: string;
}

export interface HabitatParcel {
  id: string;
  siteId: string;
  parcelCode: string;
  habitatType: HabitatCategory;
  module: MetricModule;
  ukHabCode: string;
  ukHabName: string;
  measurementValue: number;
  unit: MeasurementUnit;
  baselineCondition: HabitatCondition;
  currentCondition: HabitatCondition;
  distinctiveness: HabitatDistinctiveness;
  strategicSignificance: StrategicSignificance;
  intervention: InterventionType;
  targetUkHabCode?: string;
  targetCondition?: HabitatCondition;
  surveyDate: string;
  ecologicalObservations: string;
  recordedChange?: string;
  /** Computed by the metric engine. */
  baselineUnits: number;
  currentUnits: number;
  /** GeoJSON geometry (Polygon / LineString), stored as text. */
  geometryGeoJSON?: string;
}

export interface BaselineHabitatEntry {
  id: string;
  habitatType: HabitatCategory;
  /** "code – name", e.g. "g3c – Other neutral grassland". */
  ukHabClassification: string;
  measurementValue: number;
  unit: MeasurementUnit;
  condition: HabitatCondition;
  distinctiveness: HabitatDistinctiveness;
  strategicSignificance: StrategicSignificance;
  intervention?: InterventionType;
  targetUkHabClassification?: string;
  targetCondition?: HabitatCondition;
  /** Computed by the metric engine on save — never typed in. */
  units: number;
  observations: string;
  geometryGeoJSON?: string;
}

export interface BaselineSurveyVersion {
  versionNumber: string;
  savedAt: string;
  savedBy: string;
  surveyor: string;
  surveyDate: string;
  methodology: string;
  weatherConditions: string;
  findings: string;
  habitats: BaselineHabitatEntry[];
}

export interface UnitTotals {
  areaUnits: number;
  hedgerowUnits: number;
  watercourseUnits: number;
}

export interface BaselineSurvey extends UnitTotals {
  surveyId: string;
  siteId: string;
  surveyDate: string;
  surveyor: string;
  methodology: string;
  weatherConditions: string;
  status: BaselineSurveyStatus;
  speciesObservations: string[];
  findings: string;
  habitats: BaselineHabitatEntry[];
  versionNumber: string;
  previousVersions: BaselineSurveyVersion[];
  metricRunId?: string;
}

export interface Year0Baseline extends UnitTotals {
  siteId: string;
  carriedForwardAt: string;
  carriedForwardBy: string;
  originalSurveyId: string;
  originalSurveyVersion: string;
  baselineSurveyDate: string;
  habitats: BaselineHabitatEntry[];
  speciesObservations: string[];
  regulatoryReferences: string[];
  metricRunId?: string;
}

export type SuitabilityBand = 'Good' | 'Moderate' | 'Low' | 'Pending';

export interface FeasibilityAssessment {
  assessmentId: string;
  siteId: string;
  projectObjective: string;
  targetSpecies?: string;
  existingHabitatConditions: string;
  habitatSuitability: SuitabilityBand;
  habitatConnectivity: SuitabilityBand;
  climateSuitability: 'Suitable' | 'Under Review' | 'Marginal' | 'Pending';
  ecologicalConflictRisk: 'Low' | 'Moderate' | 'High' | 'Pending';
  speciesReintroductionRisks: string;
  assessmentFindings: string;
  recommendation: string;
  appliedLoopRefinements: string[];
  reviewedBy?: string;
  reviewedAt?: string;
  status: FeasibilityStatus;

  // Rule-based engine output
  overallScore?: number;
  componentScores?: { suitability: number; connectivity: number; climate: number; conflict: number };
  confidence?: 'High' | 'Medium' | 'Low';
  reasons?: string[];
  warnings?: string[];
  engineVersion?: string;
  engineConfigVersion?: string;
  computedAt?: string;
  /** Ecologist decision; the engine output is kept alongside, never overwritten. */
  reviewDecision?: 'accepted' | 'overridden';
  overrideJustification?: string;
}

export type RegulatoryFramework =
  | 'Defra Statutory Biodiversity Metric'
  | 'Defra Small Sites Metric'
  | 'Biodiversity Gain Plan'
  | 'Biodiversity Gain Site Register'
  | 'Section 106 Agreements'
  | 'Conservation Covenants'
  | 'Habitat Management and Monitoring Plan'
  | 'Natural England Species Licensing'
  | 'Environmental Land Management requirements';

export type RegulatoryStatus = 'Recorded' | 'Under Review' | 'Pending' | 'Completed' | 'Not Applicable';

export interface RegulatoryRequirement {
  id: string;
  siteId: string;
  ruleId: string;
  framework: RegulatoryFramework;
  instrumentReference: string;
  applicableAuthority: string;
  requirementDescription: string;
  submissionRequirement: string;
  monitoringFrequency: string;
  relevantDeadline: string;
  status: RegulatoryStatus;
  roadmapOrder: number;
  reasons: string[];
  engineVersion: string;
}

export interface BiodiversityMetricPoint {
  id: string;
  siteId: string;
  yearLabel: string;
  monitoringYear: number;
  recordedDate: string;
  areaHabitatUnits: number | null;
  hedgerowUnits: number | null;
  watercourseUnits: number | null;
  /** Planned post-intervention area units (target) from the baseline metric run. */
  targetAreaUnits: number | null;
  notes: string;
  metricRunId?: string;
}

export interface ParcelConditionRecord {
  parcelId: string;
  condition: HabitatCondition;
}

export interface MonitoringSurvey extends UnitTotals {
  surveyId: string;
  siteId: string;
  surveyDate: string;
  surveyor: string;
  monitoringYear: number;
  /** Per-parcel condition recorded in this survey. */
  parcelConditions: ParcelConditionRecord[];
  methodology: string;
  weatherConditions: string;
  speciesObservations: string[];
  ecologicalFindings: string;
  keyObservations: string;
  followUpObservations: string;
  linkedScheduleId?: string;
  metricRunId?: string;
}

export type ScheduleStatus = 'Upcoming' | 'Due Soon' | 'Completed' | 'Overdue';
export type ObligationType = 'survey' | 'report';

export interface SurveyScheduleItem {
  scheduleId: string;
  surveyName: string;
  siteId: string;
  obligationType: ObligationType;
  instrumentId?: string;
  regulatoryInstrument: string;
  monitoringPeriod: 'Establishment Phase (Years 1–5)' | 'Maintenance Phase (Years 6–30)' | 'Licensing / ELM Term';
  monitoringYear: number;
  surveyFrequency: string;
  dueDate: string;
  windowStart?: string;
  windowEnd?: string;
  assignedSurveyor: string;
  status: ScheduleStatus;
  instrumentTermsSummary: string;
  completedDate?: string;
  generatedBy: 'scheduler' | 'manual';
}

export type InstrumentType = 'S106' | 'ConservationCovenant' | 'HMMP' | 'SpeciesLicence' | 'ELM';

export const INSTRUMENT_TYPE_LABELS: Record<InstrumentType, string> = {
  S106: 'Section 106 agreement',
  ConservationCovenant: 'Conservation covenant',
  HMMP: 'Habitat Management and Monitoring Plan',
  SpeciesLicence: 'Natural England species licence',
  ELM: 'ELM / SFI agreement',
};

export interface ExtractedTerm {
  field: 'surveyYears' | 'frequency' | 'termYears' | 'reportDeadline' | 'surveySeason' | 'noticePeriod';
  value: string;
  matchedText: string;
  startIndex: number;
  confidence: 'High' | 'Medium' | 'Low';
}

export interface InstrumentTerms {
  surveyYears: number[];
  termYears: number;
  reportWithinDays?: number;
  reportByDayMonth?: { day: number; month: number };
  seasonStartMonth?: number;
  seasonEndMonth?: number;
}

export interface Instrument {
  instrumentId: string;
  siteId: string;
  type: InstrumentType;
  reference: string;
  authority: string;
  startDate: string;
  rawTermsText: string;
  extractedTerms: ExtractedTerm[];
  parserWarnings: string[];
  confirmedTerms?: InstrumentTerms;
  termsConfirmedBy?: string;
  termsConfirmedAt?: string;
  createdAt: string;
  createdBy: string;
}

export type FeedbackReviewStatus = 'Pending Review' | 'Reviewed' | 'Applied to Future Assumptions' | 'Rejected';

export interface DataLoopFeedback {
  feedbackId: string;
  siteId: string;
  sourceSurveyId: string;
  parcelId?: string;
  habitatCode?: string;
  monitoringYear?: number;
  predictedConditionScore?: number;
  observedConditionScore?: number;
  deviation?: number;
  originalAssumption: string;
  monitoringObservation: string;
  identifiedDifference: string;
  proposedRefinement: string;
  reviewStatus: FeedbackReviewStatus;
  recordedAt: string;
  reviewedBy?: string;
}

/** A portfolio-level adjustment proposed by the data loop engine. */
export interface LoopAdjustment {
  adjustmentId: string;
  habitatCode: string;
  parameter: 'yearsToTargetMultiplier';
  currentValue: number;
  proposedValue: number;
  observationCount: number;
  meanDeviation: number;
  reasons: string[];
  status: 'Proposed' | 'Approved' | 'Rejected';
  proposedAt: string;
  decidedBy?: string;
  decidedAt?: string;
  configVersion?: number;
}

export type ReportType =
  | 'Feasibility Report'
  | 'Defra Biodiversity Metric-Aligned Report'
  | 'ELM-Aligned Report'
  | 'Natural England-Aligned Report'
  | 'LPA Annual Monitoring Report';

export interface GeneratedReport {
  reportId: string;
  siteId: string;
  siteName: string;
  reportType: ReportType;
  reportingPeriod: string;
  relevantSurveyId?: string;
  generatedAt: string;
  generatedBy: string;
  title: string;
  summaryText: string;
  htmlContent: string;
  siteVersion: string;
  metricRunId?: string;
  engineVersions: Record<string, string>;
}

export interface AuditTrailEntry {
  eventId: string;
  sequence: number;
  siteId: string;
  siteName: string;
  versionNumber: string;
  activityDescription: string;
  performedBy: string;
  performedByUid: string;
  userRole: string;
  timestamp: string;
  details: string;
  snapshotSummary?: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
  prevHash: string;
  hash: string;
}

export interface SpeciesRecord {
  recordId: string;
  siteId: string;
  speciesName: string;
  scientificName: string;
  eventDate: string;
  occurrenceStatus: 'present' | 'absent';
  individualCount?: number;
  recordedBy: string;
  gridReference?: string;
  latitude?: number;
  longitude?: number;
  isSensitive: boolean;
  notes?: string;
}

export interface CsvImportRecord {
  importId: string;
  siteId?: string;
  templateType: string;
  fileName: string;
  rowsTotal: number;
  rowsImported: number;
  rowsRejected: number;
  errors: string[];
  importedBy: string;
  importedAt: string;
}
