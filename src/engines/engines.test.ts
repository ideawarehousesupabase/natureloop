import { describe, expect, it } from 'vitest';
import { applyAdjustment, EMPTY_LOOP_CONFIG, observationsFromSurvey, proposeAdjustments } from './dataloop/dataLoopEngine';
import { findSpecies, runFeasibility, type FeasibilityInput } from './feasibility/habitatSuitabilityEngine';
import { isSmallSite, runRegulatoryPathway, type RegulatoryInput } from './regulatory/regulatoryPathwayEngine';
import { parseInstrumentText } from './scheduler/instrumentTermParser';
import { computeStatus, generateObligations, surveyWindow, toIcs } from './scheduler/obligationScheduler';
import { assessParcel, runTrajectory } from './trajectory/habitatTrajectoryEngine';
import type { DataLoopFeedback } from '@/types/ecological';

const ACCEPTANCE_CLAUSE =
  'Monitoring surveys shall be undertaken in years 1, 2, 3, 5, 10, 15, 20, 25 and 30, with a report submitted to the Council within 3 months of each survey.';

describe('instrumentTermParser', () => {
  it('extracts the nine survey years and a 3-month report deadline from the acceptance clause', () => {
    const r = parseInstrumentText(ACCEPTANCE_CLAUSE);
    expect(r.output.suggested.surveyYears).toEqual([1, 2, 3, 5, 10, 15, 20, 25, 30]);
    expect(r.output.suggested.reportWithinDays).toBe(90);
    expect(r.output.terms.find((t) => t.field === 'surveyYears')?.matchedText).toContain('years 1, 2, 3');
  });

  it('handles "annually for the first five years and every five years thereafter" with a 30-year term', () => {
    const r = parseInstrumentText(
      'The Owner shall monitor the habitat annually for the first five years and every five years thereafter for a period of 30 years, between April and September.'
    );
    expect(r.output.suggested.surveyYears).toEqual([1, 2, 3, 4, 5, 10, 15, 20, 25, 30]);
    expect(r.output.suggested.termYears).toBe(30);
    expect(r.output.suggested.seasonStartMonth).toBe(4);
    expect(r.output.suggested.seasonEndMonth).toBe(9);
  });

  it('reads word numbers and fixed report dates', () => {
    const r = parseInstrumentText('Surveys every two years until year 10. Reports by 31 March. Not less than thirty years.');
    expect(r.output.suggested.surveyYears).toEqual([2, 4, 6, 8, 10]);
    expect(r.output.suggested.reportByDayMonth).toEqual({ day: 31, month: 3 });
    expect(r.output.suggested.termYears).toBe(30);
  });

  it('asks for manual entry when nothing is recognised', () => {
    const r = parseInstrumentText('The monitoring arrangements will be agreed with the council in due course.');
    expect(r.output.suggested.surveyYears).toEqual([]);
    expect(r.band).toBe('Manual entry required');
    expect(r.warnings.join(' ')).toMatch(/manual/i);
  });
});

describe('obligationScheduler', () => {
  const ctx = { siteId: 's', instrumentId: 'i1', instrumentLabel: 'S106 REF', startDate: '2026-11-28', assignedSurveyor: 'Ecologist' };

  it('creates a survey and a report obligation for each confirmed year', () => {
    const items = generateObligations({ surveyYears: [1, 2, 3, 5, 10, 15, 20, 25, 30], termYears: 30, reportWithinDays: 90 }, ctx);
    expect(items.filter((i) => i.obligationType === 'survey')).toHaveLength(9);
    expect(items.filter((i) => i.obligationType === 'report')).toHaveLength(9);
  });

  it('moves the survey into the next valid season and sets the report 90 days after', () => {
    // Anniversary 28 Nov 2027 is after the Apr–Sep season, so the Year 1 survey is in 2028.
    expect(surveyWindow('2026-11-28', 1, {})).toEqual({ windowStart: '2028-04-01', windowEnd: '2028-09-30' });
    const [survey, report] = generateObligations({ surveyYears: [1], termYears: 30, reportWithinDays: 90 }, ctx);
    expect(survey.dueDate).toBe('2028-09-30');
    expect(report.dueDate).toBe('2028-12-29');
  });

  it('computes live statuses', () => {
    expect(computeStatus({ dueDate: '2026-01-01', status: 'Upcoming' }, '2026-02-01')).toBe('Overdue');
    expect(computeStatus({ dueDate: '2026-02-20', status: 'Upcoming' }, '2026-02-01')).toBe('Due Soon');
    expect(computeStatus({ dueDate: '2026-09-01', status: 'Upcoming' }, '2026-02-01')).toBe('Upcoming');
    expect(computeStatus({ dueDate: '2026-01-01', status: 'Upcoming', completedDate: '2025-12-01' }, '2026-02-01')).toBe('Completed');
  });

  it('exports valid iCalendar', () => {
    const ics = toIcs(generateObligations({ surveyYears: [1], termYears: 30 }, ctx), 'Test Farm');
    expect(ics).toMatch(/^BEGIN:VCALENDAR/);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  });
});

describe('habitatSuitabilityEngine', () => {
  const base: FeasibilityInput = {
    targetSpecies: 'Water vole',
    parcels: [
      { ukHabCode: 'r2-ditch', module: 'watercourse', measurement: 1.5, condition: 'Good', intervention: 'retain' },
      { ukHabCode: 'f2e', module: 'area', measurement: 1, condition: 'Good', intervention: 'retain' },
      { ukHabCode: 'g3c', module: 'area', measurement: 3, condition: 'Moderate', intervention: 'retain' },
    ],
    region: 'South West',
    nearestPopulationKm: 1,
    conflictFactors: [],
  };

  it('matches species from free text', () => {
    expect(findSpecies('Water vole (Arvicola amphibius)')?.id).toBe('water-vole');
    expect(findSpecies('Aporia crataegi')?.id).toBe('black-veined-white');
    expect(findSpecies('Dodo')).toBeUndefined();
  });

  it('rates a well-suited, connected site as Good with high confidence', () => {
    const r = runFeasibility(base);
    expect(r.band).toBe('Good');
    expect(r.confidence).toBe('High');
    expect(r.output.licenceRequired).toBe(true);
    expect(r.reasons.length).toBeGreaterThan(2);
  });

  it('lowers the score when predators are present and habitat is missing', () => {
    const r = runFeasibility({ ...base, parcels: [base.parcels[2]], conflictFactors: ['predators'] });
    expect(r.output.overallScore).toBeLessThan(runFeasibility(base).output.overallScore);
    expect(r.output.conflict.label).not.toBe('Low');
  });

  it('drops confidence when key facts are missing', () => {
    const r = runFeasibility({ ...base, region: undefined, nearestPopulationKm: undefined, conflictFactors: undefined });
    expect(r.confidence).not.toBe('High');
    expect(r.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it('falls back to habitat restoration mode for unknown species', () => {
    const r = runFeasibility({ ...base, targetSpecies: 'Unknown beetle' });
    expect(r.output.mode).toBe('habitat');
  });
});

describe('regulatoryPathwayEngine', () => {
  const input: RegulatoryInput = {
    clientType: 'Habitat Bank Operator',
    projectObjective: 'Habitat bank',
    areaHectares: 40,
    projectStartDate: '2026-11-28',
    isDevelopment: false,
    deliversOffSiteUnits: true,
    elmParticipant: true,
    targetSpecies: 'Water vole',
    lpaName: 'Test District Council',
    region: 'South West',
    habitatCodes: ['g3c'],
    instrumentTypes: ['S106'],
    instrumentReferences: ['S106/2026/001'],
  };

  it('lists the habitat bank pathway: metric, HMMP, legal agreement, register, licence, ELM, monitoring', () => {
    const r = runRegulatoryPathway(input);
    expect(r.output.items.map((i) => i.ruleId)).toEqual([
      'R1-metric', 'R3-hmmp', 'R4-legal-agreement', 'R5-register', 'R6-licence', 'R7-elm', 'R8-monitoring',
    ]);
    expect(r.output.items.find((i) => i.ruleId === 'R4-legal-agreement')?.instrumentReference).toBe('S106/2026/001');
    expect(r.confidence).toBe('High');
  });

  it('uses the small sites metric for a small development without high-value habitat', () => {
    expect(isSmallSite({ isDevelopment: true, areaHectares: 0.3, habitatCodes: ['g4'] })).toBe(true);
    expect(isSmallSite({ isDevelopment: true, areaHectares: 0.3, habitatCodes: ['w1f'] })).toBe(false);
  });

  it('reports missing facts', () => {
    const r = runRegulatoryPathway({ ...input, isDevelopment: undefined, lpaName: undefined });
    expect(r.output.missingInformation).toHaveLength(2);
    expect(r.confidence).toBe('Medium');
  });
});

describe('habitatTrajectoryEngine', () => {
  it('flags a created woodland that has not improved as off track', () => {
    const r = assessParcel({
      parcelId: 'p', label: 'P1', ukHabCode: 'c1c', baselineCondition: 'Poor', intervention: 'create',
      targetUkHabCode: 'g3c', targetCondition: 'Good', observedCondition: 'Poor', monitoringYear: 5,
    });
    expect(r.status).toBe('Off track');
    expect(r.projectedTargetYear).toBeNull();
  });

  it('marks retained habitat in the same condition as on track', () => {
    const r = runTrajectory([
      { parcelId: 'p', label: 'P1', ukHabCode: 'g3c', baselineCondition: 'Moderate', intervention: 'retain', observedCondition: 'Moderate', monitoringYear: 2 },
    ]);
    expect(r.band).toBe('On track');
  });
});

describe('dataLoopEngine', () => {
  const fb = (i: number, deviation: number): DataLoopFeedback => ({
    feedbackId: `f${i}`, siteId: `s${i}`, sourceSurveyId: 'x', habitatCode: 'g3c', deviation,
    originalAssumption: '', monitoringObservation: '', identifiedDifference: '', proposedRefinement: '',
    reviewStatus: 'Pending Review', recordedAt: '2026-01-01',
  });

  it('waits for at least three consistent observations', () => {
    expect(proposeAdjustments([fb(1, 0.8), fb(2, 0.9)], EMPTY_LOOP_CONFIG, []).output).toHaveLength(0);
  });

  it('proposes a bounded increase when a habitat is consistently slower than predicted', () => {
    const r = proposeAdjustments([fb(1, 0.8), fb(2, 1), fb(3, 0.6)], EMPTY_LOOP_CONFIG, []);
    expect(r.output).toHaveLength(1);
    expect(r.output[0].proposedValue).toBe(1.1);
  });

  it('applies an approved adjustment as a new config version', () => {
    const adj = proposeAdjustments([fb(1, 0.8), fb(2, 1), fb(3, 0.6)], EMPTY_LOOP_CONFIG, []).output[0];
    const next = applyAdjustment(EMPTY_LOOP_CONFIG, adj, 'Ecologist');
    expect(next.version).toBe(1);
    expect(next.yearsToTargetMultipliers.g3c).toBe(1.1);
    expect(next.history).toHaveLength(1);
  });

  it('creates observations only for meaningful deviations', () => {
    const results = [
      assessParcel({ parcelId: 'a', label: 'A', ukHabCode: 'g4', baselineCondition: 'Poor', intervention: 'enhance', targetUkHabCode: 'g3c', targetCondition: 'Good', observedCondition: 'Poor', monitoringYear: 5 }),
      assessParcel({ parcelId: 'b', label: 'B', ukHabCode: 'g3c', baselineCondition: 'Moderate', intervention: 'retain', observedCondition: 'Moderate', monitoringYear: 5 }),
    ];
    const obs = observationsFromSurvey(results, { siteId: 's', surveyId: 'm', monitoringYear: 5, recordedAt: 'now', nextId: (i) => `F${i}` });
    expect(obs).toHaveLength(1);
    expect(obs[0].parcelId).toBe('a');
  });
});
