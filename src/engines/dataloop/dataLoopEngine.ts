import { findHabitat } from '@/config/habitatLookup';
import type { DataLoopFeedback, LoopAdjustment } from '@/types/ecological';
import { makeResult, round2, type EngineResult } from '../engineTypes';
import type { TrajectoryParcelResult } from '../trajectory/habitatTrajectoryEngine';

/**
 * Bidirectional data loop (Element C).
 * Monitoring results are compared with what the feasibility/trajectory models predicted.
 * Where a habitat type is consistently behind or ahead across the portfolio, the engine
 * proposes a bounded change to its years-to-target multiplier. Nothing changes until an
 * ecologist approves it, and every approved change creates a new config version.
 */

export const DATALOOP_ENGINE_ID = 'data-loop';
export const DATALOOP_ENGINE_VERSION = '1.0.0';

export const MIN_OBSERVATIONS = 3;
export const MIN_MEAN_DEVIATION = 0.25;
export const MAX_STEP = 0.1;
export const MULTIPLIER_BOUNDS = { min: 0.5, max: 2 };

export interface DataLoopConfig {
  id: 'dataLoop';
  version: number;
  yearsToTargetMultipliers: Record<string, number>;
  history: Array<{ version: number; habitatCode: string; from: number; to: number; approvedBy: string; approvedAt: string }>;
}

export const EMPTY_LOOP_CONFIG: DataLoopConfig = { id: 'dataLoop', version: 0, yearsToTargetMultipliers: {}, history: [] };

/** Turns trajectory results from one monitoring survey into loop observations (|deviation| ≥ 0.25). */
export function observationsFromSurvey(
  results: TrajectoryParcelResult[],
  ctx: { siteId: string; surveyId: string; monitoringYear: number; recordedAt: string; nextId: (i: number) => string }
): DataLoopFeedback[] {
  return results
    .filter((r) => Math.abs(r.deviation) >= MIN_MEAN_DEVIATION)
    .map((r, i) => {
      const name = findHabitat(r.habitatCode)?.name ?? r.habitatCode;
      const behind = r.deviation > 0;
      return {
        feedbackId: ctx.nextId(i),
        siteId: ctx.siteId,
        sourceSurveyId: ctx.surveyId,
        parcelId: r.parcelId,
        habitatCode: r.habitatCode,
        monitoringYear: ctx.monitoringYear,
        predictedConditionScore: r.expectedScore,
        observedConditionScore: r.observedScore,
        deviation: r.deviation,
        originalAssumption: `${name} expected to reach condition score ${r.expectedScore} by year ${ctx.monitoringYear} (target ${r.targetScore} in ${r.yearsToTarget} years).`,
        monitoringObservation: `Observed condition score ${r.observedScore} on ${r.label}.`,
        identifiedDifference: behind
          ? `${r.deviation} points behind the predicted trajectory.`
          : `${Math.abs(r.deviation)} points ahead of the predicted trajectory.`,
        proposedRefinement: behind
          ? `Lengthen expected establishment time for ${name} in future feasibility assessments.`
          : `Shorten expected establishment time for ${name} in future feasibility assessments.`,
        reviewStatus: 'Pending Review',
        recordedAt: ctx.recordedAt,
      } satisfies DataLoopFeedback;
    });
}

/** Aggregates portfolio observations and proposes bounded multiplier adjustments. */
export function proposeAdjustments(
  feedback: DataLoopFeedback[],
  config: DataLoopConfig,
  existing: LoopAdjustment[],
  now = new Date()
): EngineResult<LoopAdjustment[]> {
  const usable = feedback.filter(
    (f) => f.habitatCode && typeof f.deviation === 'number' && f.reviewStatus !== 'Rejected'
  );
  const byHabitat = new Map<string, number[]>();
  for (const f of usable) {
    const list = byHabitat.get(f.habitatCode as string) ?? [];
    list.push(f.deviation as number);
    byHabitat.set(f.habitatCode as string, list);
  }

  const proposals: LoopAdjustment[] = [];
  const reasons: string[] = [];
  for (const [code, devs] of byHabitat) {
    if (devs.length < MIN_OBSERVATIONS) continue;
    const mean = devs.reduce((s, d) => s + d, 0) / devs.length;
    const sameSign = devs.filter((d) => Math.sign(d) === Math.sign(mean)).length / devs.length;
    if (Math.abs(mean) < MIN_MEAN_DEVIATION || sameSign < 2 / 3) continue;
    if (existing.some((a) => a.habitatCode === code && a.status === 'Proposed')) continue;

    const current = config.yearsToTargetMultipliers[code] ?? 1;
    const step = Math.min(MAX_STEP, Math.abs(mean) * 0.2);
    const proposed = round2(
      Math.max(MULTIPLIER_BOUNDS.min, Math.min(MULTIPLIER_BOUNDS.max, current * (mean > 0 ? 1 + step : 1 - step)))
    );
    if (proposed === current) continue;
    const name = findHabitat(code)?.name ?? code;
    const why = `${name}: ${devs.length} observations, mean deviation ${round2(mean)} (${mean > 0 ? 'slower' : 'faster'} than predicted) in ${Math.round(sameSign * 100)}% of cases.`;
    reasons.push(why);
    proposals.push({
      adjustmentId: `ADJ-${code}-${now.getTime()}`,
      habitatCode: code,
      parameter: 'yearsToTargetMultiplier',
      currentValue: current,
      proposedValue: proposed,
      observationCount: devs.length,
      meanDeviation: round2(mean),
      reasons: [
        why,
        `Change limited to ±${MAX_STEP * 100}% per cycle; proposed multiplier ${current} → ${proposed}.`,
      ],
      status: 'Proposed',
      proposedAt: now.toISOString(),
    });
  }

  return makeResult(
    DATALOOP_ENGINE_ID,
    DATALOOP_ENGINE_VERSION,
    { feedback: usable.map((f) => [f.habitatCode, f.deviation]), config: config.yearsToTargetMultipliers },
    {
      output: proposals,
      band: proposals.length ? `${proposals.length} proposal(s)` : 'No consistent pattern yet',
      confidence: usable.length >= 10 ? 'High' : usable.length >= MIN_OBSERVATIONS ? 'Medium' : 'Low',
      reasons: reasons.length
        ? reasons
        : [`Waiting for at least ${MIN_OBSERVATIONS} consistent observations per habitat type (${usable.length} observation(s) so far).`],
      warnings: [],
    },
    now
  );
}

/** Applies an approved adjustment and returns the new config version. */
export function applyAdjustment(config: DataLoopConfig, adj: LoopAdjustment, approvedBy: string, now = new Date()): DataLoopConfig {
  const version = config.version + 1;
  return {
    ...config,
    version,
    yearsToTargetMultipliers: { ...config.yearsToTargetMultipliers, [adj.habitatCode]: adj.proposedValue },
    history: [
      ...config.history,
      { version, habitatCode: adj.habitatCode, from: adj.currentValue, to: adj.proposedValue, approvedBy, approvedAt: now.toISOString() },
    ],
  };
}
