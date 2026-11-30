import { findHabitat } from '@/config/habitatLookup';
import type { HabitatCondition, InterventionType } from '@/types/ecological';
import { conditionScore, yearsToTarget } from '../metric/biodiversityMetricEngine';
import { makeResult, round2, type EngineResult } from '../engineTypes';

export const TRAJECTORY_ENGINE_ID = 'habitat-trajectory';
export const TRAJECTORY_ENGINE_VERSION = '1.0.0';

export type TrajectoryStatus = 'On track' | 'At risk' | 'Off track';

export interface TrajectoryParcelInput {
  parcelId: string;
  label: string;
  ukHabCode: string;
  baselineCondition: HabitatCondition;
  intervention: InterventionType;
  targetUkHabCode?: string;
  targetCondition?: HabitatCondition;
  observedCondition: HabitatCondition;
  monitoringYear: number;
}

export interface TrajectoryParcelResult {
  parcelId: string;
  label: string;
  habitatCode: string;
  baselineScore: number;
  targetScore: number;
  expectedScore: number;
  observedScore: number;
  /** Positive = behind the expected curve. */
  deviation: number;
  status: TrajectoryStatus;
  yearsToTarget: number;
  projectedTargetYear: number | null;
  explanation: string;
}

export interface TrajectoryOutput {
  parcels: TrajectoryParcelResult[];
  onTrack: number;
  atRisk: number;
  offTrack: number;
}

export function assessParcel(p: TrajectoryParcelInput, multipliers?: Record<string, number>): TrajectoryParcelResult {
  const planned = p.intervention === 'create' || p.intervention === 'enhance';
  const code = planned && p.targetUkHabCode ? p.targetUkHabCode : p.ukHabCode;
  const habitat = findHabitat(code);
  const b = conditionScore(p.baselineCondition);
  const targetCondition = planned ? p.targetCondition ?? 'Moderate' : p.baselineCondition;
  const T = conditionScore(targetCondition);
  const Y = planned ? yearsToTarget(habitat, targetCondition, multipliers?.[habitat?.code ?? code] ?? 1) : 0;
  const t = Math.max(0, p.monitoringYear);
  const expected = Y <= 0 ? T : b + (T - b) * Math.min(1, t / Y);
  const o = conditionScore(p.observedCondition);
  const deviation = round2(expected - o);

  let status: TrajectoryStatus;
  if (deviation <= 0.25) status = 'On track';
  else if (deviation <= 0.75) status = 'At risk';
  else status = 'Off track';

  let projected: number | null = null;
  if (o >= T) projected = t;
  else if (t > 0 && o > b) projected = Math.ceil((T - b) / ((o - b) / t));

  const name = habitat?.name ?? code;
  const explanation =
    status === 'On track'
      ? `${p.label} (${name}) is at or ahead of the expected condition for year ${t}.`
      : `${p.label} (${name}) is ${deviation} condition points behind the expected curve for year ${t}${
          projected ? `; at the current rate the target is reached around year ${projected}` : '; no improvement since baseline'
        }.`;

  return {
    parcelId: p.parcelId,
    label: p.label,
    habitatCode: habitat?.code ?? code,
    baselineScore: b,
    targetScore: T,
    expectedScore: round2(expected),
    observedScore: o,
    deviation,
    status,
    yearsToTarget: Y,
    projectedTargetYear: projected,
    explanation,
  };
}

export function runTrajectory(
  parcels: TrajectoryParcelInput[],
  multipliers?: Record<string, number>,
  now = new Date()
): EngineResult<TrajectoryOutput> {
  const results = parcels.map((p) => assessParcel(p, multipliers));
  const count = (s: TrajectoryStatus) => results.filter((r) => r.status === s).length;
  const onTrack = count('On track');
  const atRisk = count('At risk');
  const offTrack = count('Off track');
  const band = offTrack > 0 ? 'Off track' : atRisk > 0 ? 'At risk' : 'On track';
  return makeResult(
    TRAJECTORY_ENGINE_ID,
    TRAJECTORY_ENGINE_VERSION,
    { parcels, multipliers },
    {
      output: { parcels: results, onTrack, atRisk, offTrack },
      score: results.length ? Math.round((onTrack / results.length) * 100) : undefined,
      band,
      confidence: results.length >= 3 ? 'High' : results.length > 0 ? 'Medium' : 'Low',
      reasons: results.filter((r) => r.status !== 'On track').map((r) => r.explanation),
      warnings: results.length === 0 ? ['No parcels with monitoring results yet.'] : [],
    },
    now
  );
}
