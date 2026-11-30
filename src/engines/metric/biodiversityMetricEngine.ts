import multipliers from '@/config/metricMultipliers.v1.json';
import { findHabitat, type Difficulty, type UkHabHabitat } from '@/config/habitatLookup';
import type {
  HabitatCondition,
  HabitatDistinctiveness,
  InterventionType,
  MetricModule,
  SpatialRisk,
  StrategicSignificance,
} from '@/types/ecological';
import { makeResult, round2, type EngineResult } from '../engineTypes';

export const METRIC_ENGINE_ID = 'biodiversity-metric';
export const METRIC_ENGINE_VERSION = '1.0.0';
export const METRIC_CONFIG_VERSION: string = multipliers.version;
export const METRIC_CONFIG_VERIFIED: boolean = multipliers.verified;
export const NET_GAIN_TARGET: number = multipliers.netGainTargetPercent;

export const MODULES: MetricModule[] = ['area', 'hedgerow', 'watercourse'];
export const MODULE_LABELS: Record<MetricModule, string> = {
  area: 'Area habitat units',
  hedgerow: 'Hedgerow units',
  watercourse: 'Watercourse units',
};

export interface MetricParcelInput {
  parcelId: string;
  label: string;
  module: MetricModule;
  ukHabCode: string;
  /** Hectares for area habitats; km for hedgerows and watercourses. */
  measurement: number;
  condition: HabitatCondition;
  strategicSignificance: StrategicSignificance;
  /** Used only when the UKHab code is not in the habitat list. */
  distinctiveness?: HabitatDistinctiveness;
  intervention: InterventionType;
  targetUkHabCode?: string;
  targetCondition?: HabitatCondition;
}

export interface MetricRunInput {
  parcels: MetricParcelInput[];
  /** Off-site location relative to the impact site; applies to created/enhanced units. */
  spatialRisk?: SpatialRisk;
  /** Data-loop multipliers on years-to-target-condition, keyed by habitat code. */
  yearsToTargetMultipliers?: Record<string, number>;
}

export interface ParcelResult {
  parcelId: string;
  label: string;
  module: MetricModule;
  habitatName: string;
  habitatCode: string;
  distinctiveness: HabitatDistinctiveness;
  distinctivenessScore: number;
  conditionScore: number;
  strategicMultiplier: number;
  baselineUnits: number;
  intervention: InterventionType;
  targetHabitatName?: string;
  targetHabitatCode?: string;
  targetDistinctiveness?: HabitatDistinctiveness;
  difficultyMultiplier?: number;
  yearsToTarget?: number;
  temporalMultiplier?: number;
  spatialMultiplier?: number;
  postUnits: number;
  change: number;
  notes: string[];
}

export interface ModuleTotals {
  baseline: number;
  post: number;
  change: number;
  /** Null when the baseline is zero (percentage undefined). */
  percent: number | null;
  /** Null when the module has no parcels at all. */
  meetsTarget: boolean | null;
}

export interface TradingRuleResult {
  parcelId: string;
  label: string;
  module: MetricModule;
  lostDistinctiveness: HabitatDistinctiveness;
  lostUnits: number;
  rule: string;
  satisfied: boolean;
  explanation: string;
}

export interface MetricOutput {
  parcels: ParcelResult[];
  totals: Record<MetricModule, ModuleTotals>;
  tradingRules: TradingRuleResult[];
  meetsAllTargets: boolean;
  configVersion: string;
  configVerified: boolean;
}

const D_SCORES = multipliers.distinctivenessScores as Record<HabitatDistinctiveness, number>;
const C_SCORES = multipliers.conditionScores as Record<HabitatCondition, number>;
const SS = multipliers.strategicSignificance as Record<StrategicSignificance, number>;
const DIFFICULTY = multipliers.difficultyMultipliers as Record<Difficulty, number>;
const SPATIAL = multipliers.spatialRisk as Record<SpatialRisk, number>;
const RATE = multipliers.temporalDiscountRate;

const D_RANK: Record<HabitatDistinctiveness, number> = {
  'Very Low': 0,
  Low: 1,
  Medium: 2,
  High: 3,
  'Very High': 4,
};

export function distinctivenessScore(d: HabitatDistinctiveness): number {
  return D_SCORES[d] ?? 0;
}

export function conditionScore(c: HabitatCondition): number {
  return C_SCORES[c] ?? 1;
}

/** Years for a newly created/enhanced habitat to reach the target condition. */
export function yearsToTarget(habitat: UkHabHabitat | undefined, target: HabitatCondition, multiplier = 1): number {
  if (!habitat) return 10 * multiplier;
  let years: number;
  switch (target) {
    case 'Good':
    case 'Fairly Good':
      years = habitat.yearsToGood;
      break;
    case 'Moderate':
    case 'N/A':
      years = habitat.yearsToModerate;
      break;
    default:
      years = Math.max(1, Math.round(habitat.yearsToModerate / 2));
  }
  return Math.max(0, Math.round(years * multiplier * 10) / 10);
}

export function temporalMultiplier(years: number): number {
  return 1 / Math.pow(1 + RATE, years);
}

interface ResolvedHabitat {
  habitat?: UkHabHabitat;
  name: string;
  code: string;
  distinctiveness: HabitatDistinctiveness;
}

function resolve(
  code: string,
  fallback: HabitatDistinctiveness | undefined,
  notes: string[],
  label: string
): ResolvedHabitat {
  const habitat = findHabitat(code);
  if (habitat) {
    return { habitat, name: habitat.name, code: habitat.code, distinctiveness: habitat.distinctiveness };
  }
  notes.push(
    `${label}: UKHab code "${code}" is not in the habitat list; using the entered distinctiveness (${fallback ?? 'Low'}).`
  );
  return { name: code || 'Unclassified habitat', code, distinctiveness: fallback ?? 'Low' };
}

function effectiveCondition(
  habitat: UkHabHabitat | undefined,
  condition: HabitatCondition,
  notes: string[],
  label: string
): HabitatCondition {
  if (habitat && !habitat.conditionAssessed && condition !== 'N/A') {
    notes.push(`${label}: ${habitat.name} has no condition assessment; condition treated as N/A.`);
    return 'N/A';
  }
  return condition;
}

/** Units for a habitat in a given condition (no risk multipliers) — used for observed monitoring units. */
export function habitatUnits(
  measurement: number,
  distinctiveness: HabitatDistinctiveness,
  condition: HabitatCondition,
  strategic: StrategicSignificance
): number {
  return measurement * distinctivenessScore(distinctiveness) * conditionScore(condition) * (SS[strategic] ?? 1);
}

export function calculateParcel(p: MetricParcelInput, input: Omit<MetricRunInput, 'parcels'> = {}): ParcelResult {
  const notes: string[] = [];
  const measurement = Number.isFinite(p.measurement) && p.measurement > 0 ? p.measurement : 0;
  if (measurement === 0) notes.push(`${p.label}: measurement is zero or missing.`);

  const base = resolve(p.ukHabCode, p.distinctiveness, notes, p.label);
  const baseCondition = effectiveCondition(base.habitat, p.condition, notes, p.label);
  const ssMult = SS[p.strategicSignificance] ?? 1;
  const baselineUnits = habitatUnits(measurement, base.distinctiveness, baseCondition, p.strategicSignificance);

  const result: ParcelResult = {
    parcelId: p.parcelId,
    label: p.label,
    module: p.module,
    habitatName: base.name,
    habitatCode: base.code,
    distinctiveness: base.distinctiveness,
    distinctivenessScore: distinctivenessScore(base.distinctiveness),
    conditionScore: conditionScore(baseCondition),
    strategicMultiplier: ssMult,
    baselineUnits: round2(baselineUnits),
    intervention: p.intervention,
    postUnits: round2(baselineUnits),
    change: 0,
    notes,
  };

  if (p.intervention === 'retain') return result;

  if (p.intervention === 'lose') {
    result.postUnits = 0;
    result.change = round2(-baselineUnits);
    return result;
  }

  // enhance or create
  const targetCode = p.targetUkHabCode || (p.intervention === 'enhance' ? p.ukHabCode : '');
  if (!targetCode) {
    notes.push(`${p.label}: no target habitat given for habitat creation; treated as retained.`);
    result.intervention = 'retain';
    return result;
  }
  const target = resolve(targetCode, p.distinctiveness, notes, `${p.label} (target)`);
  const targetConditionRaw = p.targetCondition ?? (p.intervention === 'enhance' ? 'Moderate' : 'Moderate');
  if (!p.targetCondition) notes.push(`${p.label}: no target condition given; assumed Moderate.`);
  const targetCondition = effectiveCondition(target.habitat, targetConditionRaw, notes, `${p.label} (target)`);

  const difficultyBand: Difficulty = target.habitat?.creationDifficulty ?? 'Medium';
  const difficulty = DIFFICULTY[difficultyBand] ?? 1;
  const loopMult = input.yearsToTargetMultipliers?.[target.code] ?? 1;
  const years = yearsToTarget(target.habitat, targetCondition, loopMult);
  const temporal = temporalMultiplier(years);
  const spatial = input.spatialRisk ? SPATIAL[input.spatialRisk] ?? 1 : 1;
  const targetUnits = habitatUnits(measurement, target.distinctiveness, targetCondition, p.strategicSignificance);

  let post: number;
  if (p.intervention === 'create') {
    post = targetUnits * difficulty * temporal * spatial;
  } else {
    const uplift = targetUnits - baselineUnits;
    if (uplift < 0) {
      notes.push(`${p.label}: target units are lower than baseline — this "enhancement" reduces value.`);
    }
    post = baselineUnits + uplift * difficulty * temporal * spatial;
    if (D_RANK[target.distinctiveness] < D_RANK[base.distinctiveness]) {
      notes.push(`${p.label}: enhancement targets a lower-distinctiveness habitat.`);
    }
  }

  return {
    ...result,
    targetHabitatName: target.name,
    targetHabitatCode: target.code,
    targetDistinctiveness: target.distinctiveness,
    difficultyMultiplier: difficulty,
    yearsToTarget: years,
    temporalMultiplier: round2(temporal * 1000) / 1000,
    spatialMultiplier: spatial,
    postUnits: round2(post),
    change: round2(post - baselineUnits),
  };
}

function totalsFor(parcels: ParcelResult[], module: MetricModule): ModuleTotals {
  const rows = parcels.filter((p) => p.module === module);
  const baseline = round2(rows.reduce((s, p) => s + p.baselineUnits, 0));
  const post = round2(rows.reduce((s, p) => s + p.postUnits, 0));
  const change = round2(post - baseline);
  const percent = baseline > 0 ? round2((change / baseline) * 100) : null;
  let meetsTarget: boolean | null = null;
  if (rows.length > 0) meetsTarget = percent === null ? post >= baseline : percent >= NET_GAIN_TARGET;
  return { baseline, post, change, percent, meetsTarget };
}

function tradingRules(parcels: ParcelResult[]): TradingRuleResult[] {
  const losses = parcels.filter(
    (p) => (p.intervention === 'lose' || p.intervention === 'create') && p.baselineUnits > 0
  );
  const gains = parcels.filter((p) => p.intervention === 'create' || p.intervention === 'enhance');
  const gainOf = (p: ParcelResult) => (p.intervention === 'create' ? p.postUnits : Math.max(0, p.change));

  return losses.map((loss) => {
    const sameModule = gains.filter((g) => g.module === loss.module && g.parcelId !== loss.parcelId);
    const habitatOf = (g: ParcelResult) => findHabitat(g.targetHabitatCode ?? g.habitatCode);
    const lossHabitat = findHabitat(loss.habitatCode);
    let eligible: ParcelResult[];
    let rule: string;
    switch (loss.distinctiveness) {
      case 'Very High':
        rule = 'Very High distinctiveness losses need bespoke compensation agreed with the LPA.';
        return {
          parcelId: loss.parcelId,
          label: loss.label,
          module: loss.module,
          lostDistinctiveness: loss.distinctiveness,
          lostUnits: loss.baselineUnits,
          rule,
          satisfied: false,
          explanation: `${loss.habitatName} is Very High distinctiveness — flag for bespoke compensation.`,
        };
      case 'High':
        rule = 'High distinctiveness losses must be replaced with the same habitat type.';
        eligible = sameModule.filter((g) => {
          return (g.targetHabitatCode ?? g.habitatCode) === loss.habitatCode;
        });
        break;
      case 'Medium':
        rule = 'Medium distinctiveness losses must be replaced with the same broad habitat or a higher distinctiveness habitat.';
        eligible = sameModule.filter((g) => {
          const gd = g.targetDistinctiveness ?? g.distinctiveness;
          const broad = habitatOf(g)?.broadHabitat;
          return D_RANK[gd] > D_RANK.Medium || (lossHabitat && broad === lossHabitat.broadHabitat);
        });
        break;
      default:
        rule = 'Low distinctiveness losses must be replaced with the same or higher distinctiveness.';
        eligible = sameModule.filter(
          (g) => D_RANK[g.targetDistinctiveness ?? g.distinctiveness] >= D_RANK[loss.distinctiveness]
        );
    }
    const available = round2(eligible.reduce((s, g) => s + gainOf(g), 0));
    const satisfied = available >= loss.baselineUnits;
    return {
      parcelId: loss.parcelId,
      label: loss.label,
      module: loss.module,
      lostDistinctiveness: loss.distinctiveness,
      lostUnits: loss.baselineUnits,
      rule,
      satisfied,
      explanation: satisfied
        ? `${available} eligible units from ${eligible.length} parcel(s) cover the ${loss.baselineUnits} units lost.`
        : `Only ${available} eligible units found for the ${loss.baselineUnits} units lost.`,
    };
  });
}

export function runBiodiversityMetric(input: MetricRunInput, now = new Date()): EngineResult<MetricOutput> {
  const parcels = input.parcels.map((p) => calculateParcel(p, input));
  const totals = {
    area: totalsFor(parcels, 'area'),
    hedgerow: totalsFor(parcels, 'hedgerow'),
    watercourse: totalsFor(parcels, 'watercourse'),
  };
  const trading = tradingRules(parcels);
  const present = MODULES.filter((m) => totals[m].meetsTarget !== null);
  const meetsAllTargets =
    present.length > 0 && present.every((m) => totals[m].meetsTarget) && trading.every((t) => t.satisfied);

  const reasons: string[] = [];
  for (const m of present) {
    const t = totals[m];
    reasons.push(
      `${MODULE_LABELS[m]}: ${t.baseline} baseline → ${t.post} post-intervention (${t.percent === null ? 'new units only' : `${t.percent >= 0 ? '+' : ''}${t.percent}%`}).`
    );
  }
  const failedTrading = trading.filter((t) => !t.satisfied);
  if (failedTrading.length) reasons.push(`${failedTrading.length} trading-rule check(s) not satisfied.`);
  const warnings = parcels.flatMap((p) => p.notes);
  if (!METRIC_CONFIG_VERIFIED) {
    warnings.push('Metric multipliers have not yet been verified against the official Defra tool.');
  }

  const known = input.parcels.filter((p) => findHabitat(p.ukHabCode)).length;
  const ratio = input.parcels.length ? known / input.parcels.length : 0;
  const hasInterventions = input.parcels.some((p) => p.intervention !== 'retain');

  return makeResult(
    METRIC_ENGINE_ID,
    METRIC_ENGINE_VERSION,
    input,
    {
      output: { parcels, totals, tradingRules: trading, meetsAllTargets, configVersion: METRIC_CONFIG_VERSION, configVerified: METRIC_CONFIG_VERIFIED },
      score: totals.area.percent ?? undefined,
      band: !hasInterventions
        ? 'Baseline only'
        : meetsAllTargets
          ? `Meets ${NET_GAIN_TARGET}% net gain`
          : `Below ${NET_GAIN_TARGET}% net gain`,
      confidence: ratio === 1 ? 'High' : ratio >= 0.6 ? 'Medium' : 'Low',
      reasons,
      warnings,
    },
    now
  );
}

export interface ObservedParcelInput {
  module: MetricModule;
  ukHabCode: string;
  targetUkHabCode?: string;
  intervention: InterventionType;
  measurement: number;
  strategicSignificance: StrategicSignificance;
  distinctiveness?: HabitatDistinctiveness;
}

/**
 * Units actually present at a monitoring survey: the habitat now on the parcel (the target
 * habitat for created/enhanced parcels) in its observed condition. No risk multipliers apply
 * because the condition has been observed, not predicted.
 */
export function observedParcelUnits(p: ObservedParcelInput, observed: HabitatCondition): number {
  if (p.intervention === 'lose') return 0;
  const planned = (p.intervention === 'create' || p.intervention === 'enhance') && p.targetUkHabCode;
  const habitat = findHabitat(planned ? p.targetUkHabCode : p.ukHabCode);
  const d = habitat?.distinctiveness ?? p.distinctiveness ?? 'Low';
  const c = habitat && !habitat.conditionAssessed ? 'N/A' : observed;
  return round2(habitatUnits(Math.max(0, p.measurement || 0), d, c, p.strategicSignificance));
}
