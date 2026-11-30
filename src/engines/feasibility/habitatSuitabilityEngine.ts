import speciesConfig from '@/config/speciesProfiles.json';
import { findHabitat } from '@/config/habitatLookup';
import type { HabitatCondition, InterventionType, MetricModule } from '@/types/ecological';
import { conditionScore } from '../metric/biodiversityMetricEngine';
import { confidenceFromCompleteness, makeResult, round2, type EngineResult } from '../engineTypes';

export const FEASIBILITY_ENGINE_ID = 'habitat-suitability';
export const FEASIBILITY_ENGINE_VERSION = '1.0.0';
export const SPECIES_CONFIG_VERSION: string = speciesConfig.version;

export interface SpeciesRequirement {
  label: string;
  codes?: string[];
  broadHabitats?: string[];
  module: MetricModule;
  minAmount: number;
  weight: number;
}

export interface SpeciesProfile {
  id: string;
  commonName: string;
  scientificName: string;
  status: string;
  licenceRequired: boolean;
  licenceNote: string;
  dispersalKm: number;
  requirements: SpeciesRequirement[];
  climate: { suitable: string[]; marginal: string[] };
  conflicts: Record<string, number>;
}

export const SPECIES_PROFILES = speciesConfig.species as unknown as SpeciesProfile[];
export const UK_REGIONS: string[] = speciesConfig.regions;
export const CONFLICT_FACTORS = speciesConfig.conflictFactors as Record<string, string>;

/** Matches free text such as "Water vole (Arvicola amphibius)" to a species profile. */
export function findSpecies(text: string | undefined | null): SpeciesProfile | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase();
  return SPECIES_PROFILES.find(
    (s) =>
      t.includes(s.commonName.toLowerCase()) ||
      t.includes(s.scientificName.toLowerCase()) ||
      t.includes(s.id.replace(/-/g, ' ')) ||
      t === s.id
  );
}

export interface FeasibilityParcel {
  ukHabCode: string;
  module: MetricModule;
  measurement: number;
  condition: HabitatCondition;
  intervention: InterventionType;
  targetUkHabCode?: string;
  targetCondition?: HabitatCondition;
}

export interface FeasibilityInput {
  targetSpecies?: string;
  projectObjective?: string;
  parcels: FeasibilityParcel[];
  region?: string;
  nearestPopulationKm?: number;
  /** Undefined = not yet answered; [] = answered "none". */
  conflictFactors?: string[];
  yearsToTargetMultipliers?: Record<string, number>;
}

export type Band = 'Good' | 'Moderate' | 'Low';

export interface RequirementResult {
  label: string;
  available: number;
  required: number;
  unit: string;
  score: number;
}

export interface FeasibilityOutput {
  mode: 'species' | 'habitat';
  speciesId?: string;
  speciesName?: string;
  overallScore: number;
  overallBand: Band;
  suitability: { score: number; band: Band };
  connectivity: { score: number; band: Band };
  climate: { score: number; label: 'Suitable' | 'Marginal' | 'Under Review' };
  conflict: { riskScore: number; label: 'Low' | 'Moderate' | 'High' };
  requirements: RequirementResult[];
  licenceRequired: boolean;
  licenceNote?: string;
  recommendation: string;
  risks: string;
  appliedLoopAdjustments: string[];
}

export const WEIGHTS = { suitability: 0.45, connectivity: 0.2, climate: 0.2, conflict: 0.15 };

export function bandFor(score: number): Band {
  if (score >= 70) return 'Good';
  if (score >= 45) return 'Moderate';
  return 'Low';
}

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));

/** Habitat the parcel will hold for the assessment: planned target habitat if one is set. */
function effective(p: FeasibilityParcel, multipliers: Record<string, number> | undefined, applied: Set<string>) {
  const planned = (p.intervention === 'create' || p.intervention === 'enhance') && p.targetUkHabCode;
  const code = planned ? (p.targetUkHabCode as string) : p.ukHabCode;
  const condition = planned ? p.targetCondition ?? 'Moderate' : p.condition;
  const habitat = findHabitat(code);
  let factor = conditionScore(condition) / 3;
  if (planned) {
    // Planned habitat is uncertain until established; portfolio learning can lower this further.
    const mult = multipliers?.[habitat?.code ?? code] ?? 1;
    factor *= 0.75 / mult;
    if (mult !== 1) applied.add(`${habitat?.name ?? code}: establishment time ×${mult} from monitoring results`);
  }
  if (p.intervention === 'lose') factor = 0;
  return { habitat, factor };
}

export function runFeasibility(input: FeasibilityInput, now = new Date()): EngineResult<FeasibilityOutput> {
  const species = findSpecies(input.targetSpecies);
  const reasons: string[] = [];
  const warnings: string[] = [];
  const applied = new Set<string>();

  // ---- Habitat suitability ----
  const requirements: RequirementResult[] = [];
  let suitabilityScore: number;

  if (species) {
    let weighted = 0;
    let totalWeight = 0;
    for (const req of species.requirements) {
      let available = 0;
      for (const p of input.parcels) {
        if (p.module !== req.module) continue;
        const { habitat, factor } = effective(p, input.yearsToTargetMultipliers, applied);
        if (!habitat) continue;
        const match =
          (req.codes && req.codes.includes(habitat.code)) ||
          (req.broadHabitats && req.broadHabitats.includes(habitat.broadHabitat));
        if (match) available += (Number(p.measurement) || 0) * factor;
      }
      const score = clamp((available / req.minAmount) * 100);
      const unit = req.module === 'area' ? 'ha' : 'km';
      requirements.push({ label: req.label, available: round2(available), required: req.minAmount, unit, score: Math.round(score) });
      weighted += score * req.weight;
      totalWeight += req.weight;
      reasons.push(
        score >= 100
          ? `${req.label}: ${round2(available)} ${unit} condition-weighted, meeting the ${req.minAmount} ${unit} needed.`
          : `${req.label}: ${round2(available)} ${unit} condition-weighted against ${req.minAmount} ${unit} needed (${Math.round(score)}%).`
      );
    }
    suitabilityScore = totalWeight ? weighted / totalWeight : 0;
  } else {
    // Habitat restoration focus: value = condition-weighted share of medium+ distinctiveness habitat.
    let good = 0;
    let total = 0;
    for (const p of input.parcels) {
      if (p.module !== 'area') continue;
      const { habitat, factor } = effective(p, input.yearsToTargetMultipliers, applied);
      const m = Number(p.measurement) || 0;
      total += m;
      if (habitat && ['Medium', 'High', 'Very High'].includes(habitat.distinctiveness)) good += m * factor;
    }
    suitabilityScore = total > 0 ? clamp((good / total) * 130) : 0;
    reasons.push(
      total > 0
        ? `${Math.round((good / total) * 100)}% of the site area will hold condition-weighted medium-or-higher distinctiveness habitat.`
        : 'No area habitat parcels are recorded yet.'
    );
    if (input.targetSpecies) {
      warnings.push(`"${input.targetSpecies}" is not in the species library; assessed as habitat restoration.`);
    }
  }

  // ---- Connectivity ----
  let connectivityScore: number;
  if (!species) {
    const parcelsCount = input.parcels.filter((p) => p.intervention !== 'lose').length;
    connectivityScore = clamp(40 + parcelsCount * 8);
    reasons.push(`Connectivity estimated from ${parcelsCount} habitat parcel(s) on site.`);
  } else if (input.nearestPopulationKm === undefined || input.nearestPopulationKm === null) {
    connectivityScore = 50;
    warnings.push('Distance to the nearest known population is not recorded; connectivity set to a neutral 50.');
  } else {
    const d = Math.max(0, input.nearestPopulationKm);
    const disp = species.dispersalKm;
    connectivityScore = d <= disp ? 100 - (d / disp) * 30 : d <= disp * 3 ? 70 - ((d - disp) / (disp * 2)) * 50 : 10;
    reasons.push(
      d <= disp
        ? `Nearest known population (${d} km) is within the species' typical ${disp} km dispersal range.`
        : `Nearest known population (${d} km) is beyond the typical ${disp} km dispersal range — natural colonisation is unlikely.`
    );
  }

  // ---- Climate ----
  let climateScore = 50;
  let climateLabel: FeasibilityOutput['climate']['label'] = 'Under Review';
  if (!input.region) {
    warnings.push('Region is not recorded; climate suitability is under review.');
  } else if (!species) {
    climateScore = 80;
    climateLabel = 'Suitable';
  } else if (species.climate.suitable.includes(input.region)) {
    climateScore = 90;
    climateLabel = 'Suitable';
    reasons.push(`${input.region} is within the climatically suitable range for ${species.commonName}.`);
  } else if (species.climate.marginal.includes(input.region)) {
    climateScore = 55;
    climateLabel = 'Marginal';
    reasons.push(`${input.region} is at the margin of the climatic range for ${species.commonName}.`);
  } else {
    climateScore = 15;
    climateLabel = 'Marginal';
    reasons.push(`${input.region} is outside the known climatic range for ${species.commonName}.`);
  }

  // ---- Conflict risk ----
  let riskScore = 0;
  if (input.conflictFactors === undefined) {
    riskScore = 30;
    warnings.push('Conflict factors have not been assessed; a moderate default risk is assumed.');
  } else if (species) {
    const max = Object.values(species.conflicts).reduce((s, w) => s + w, 0) || 1;
    const hit = input.conflictFactors.filter((f) => species.conflicts[f]);
    riskScore = clamp((hit.reduce((s, f) => s + species.conflicts[f], 0) / max) * 100);
    for (const f of hit) reasons.push(`Conflict factor: ${CONFLICT_FACTORS[f] ?? f}.`);
  } else {
    riskScore = clamp(input.conflictFactors.length * 15);
  }
  const conflictLabel: FeasibilityOutput['conflict']['label'] = riskScore >= 60 ? 'High' : riskScore >= 30 ? 'Moderate' : 'Low';

  const overall = Math.round(
    suitabilityScore * WEIGHTS.suitability +
      connectivityScore * WEIGHTS.connectivity +
      climateScore * WEIGHTS.climate +
      (100 - riskScore) * WEIGHTS.conflict
  );
  const overallBand = bandFor(overall);

  const subject = species ? species.commonName : 'habitat restoration';
  const recommendation =
    overallBand === 'Good'
      ? `Proceed: the site is well suited to ${subject}. Move to the regulatory pathway and Phase B planning.`
      : overallBand === 'Moderate'
        ? `Proceed with conditions: ${subject} is feasible if the weakest factors below are addressed first.`
        : `Not recommended yet: the site does not currently meet the core needs for ${subject}.`;

  const weakest = requirements.filter((r) => r.score < 60).map((r) => r.label.toLowerCase());
  const risks = [
    weakest.length ? `Habitat shortfall: ${weakest.join('; ')}.` : '',
    riskScore >= 30 ? `Conflict risk is ${conflictLabel.toLowerCase()}.` : '',
    species?.licenceRequired ? 'Natural England licence required before any release or translocation.' : '',
  ]
    .filter(Boolean)
    .join(' ') || 'No significant risks identified from the recorded data.';

  const filled = [
    input.parcels.length > 0,
    Boolean(input.region),
    !species || input.nearestPopulationKm !== undefined,
    input.conflictFactors !== undefined,
    input.parcels.every((p) => p.condition !== 'N/A' || !findHabitat(p.ukHabCode)?.conditionAssessed),
  ].filter(Boolean).length;

  return makeResult(
    FEASIBILITY_ENGINE_ID,
    FEASIBILITY_ENGINE_VERSION,
    input,
    {
      output: {
        mode: species ? 'species' : 'habitat',
        speciesId: species?.id,
        speciesName: species ? `${species.commonName} (${species.scientificName})` : undefined,
        overallScore: overall,
        overallBand,
        suitability: { score: Math.round(suitabilityScore), band: bandFor(suitabilityScore) },
        connectivity: { score: Math.round(connectivityScore), band: bandFor(connectivityScore) },
        climate: { score: climateScore, label: climateLabel },
        conflict: { riskScore: Math.round(riskScore), label: conflictLabel },
        requirements,
        licenceRequired: species?.licenceRequired ?? false,
        licenceNote: species?.licenceNote,
        recommendation,
        risks,
        appliedLoopAdjustments: Array.from(applied),
      },
      score: overall,
      band: overallBand,
      confidence: confidenceFromCompleteness(filled, 5),
      reasons,
      warnings,
    },
    now
  );
}
