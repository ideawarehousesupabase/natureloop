import { describe, expect, it } from 'vitest';
import { calculateParcel, runBiodiversityMetric, type MetricParcelInput } from './biodiversityMetricEngine';

/**
 * Reference cases worked by hand from the formula:
 *   units = measurement × distinctiveness × condition × strategic significance
 *   created/enhanced uplift × difficulty × 1/1.035^years × spatial risk
 *
 * TODO before production: replace/extend with cases built in the official Defra
 * Statutory Biodiversity Metric tool and assert equality to 2 decimal places.
 */

const parcel = (over: Partial<MetricParcelInput>): MetricParcelInput => ({
  parcelId: 'p',
  label: 'Parcel',
  module: 'area',
  ukHabCode: 'g3c',
  measurement: 1,
  condition: 'Moderate',
  strategicSignificance: 'Low',
  intervention: 'retain',
  ...over,
});

describe('biodiversityMetricEngine — parcel units', () => {
  it('retained area habitat: 2 ha other neutral grassland, Moderate, low SS = 16 units', () => {
    const r = calculateParcel(parcel({ measurement: 2 }));
    expect(r.baselineUnits).toBe(16);
    expect(r.postUnits).toBe(16);
    expect(r.distinctiveness).toBe('Medium');
  });

  it('hedgerow: 0.5 km native hedgerow, Good, medium SS = 3.3 units', () => {
    const r = calculateParcel(
      parcel({ module: 'hedgerow', ukHabCode: 'h2a-native', measurement: 0.5, condition: 'Good', strategicSignificance: 'Medium' })
    );
    expect(r.baselineUnits).toBe(3.3);
  });

  it('creation: 1 ha cereal → other broadleaved woodland (Moderate, 10 yrs) = 5.67 units', () => {
    const r = calculateParcel(
      parcel({ ukHabCode: 'c1c', condition: 'N/A', intervention: 'create', targetUkHabCode: 'w1g', targetCondition: 'Moderate' })
    );
    expect(r.baselineUnits).toBe(2);
    expect(r.yearsToTarget).toBe(10);
    expect(r.postUnits).toBe(5.67);
  });

  it('enhancement: 3 ha modified grassland Poor → other neutral grassland Moderate = 21.16 units', () => {
    const r = calculateParcel(
      parcel({ ukHabCode: 'g4', measurement: 3, condition: 'Poor', intervention: 'enhance', targetUkHabCode: 'g3c', targetCondition: 'Moderate' })
    );
    expect(r.baselineUnits).toBe(6);
    expect(r.postUnits).toBe(21.16);
  });

  it('loss: post-intervention units are zero', () => {
    const r = calculateParcel(parcel({ intervention: 'lose' }));
    expect(r.baselineUnits).toBe(8);
    expect(r.postUnits).toBe(0);
    expect(r.change).toBe(-8);
  });

  it('applies the off-site spatial risk multiplier to created units', () => {
    const r = calculateParcel(
      parcel({ ukHabCode: 'c1c', condition: 'N/A', intervention: 'create', targetUkHabCode: 'w1g', targetCondition: 'Moderate' }),
      { spatialRisk: 'neighbouring' }
    );
    expect(r.postUnits).toBe(4.25);
  });

  it('data-loop multiplier lengthens years to target and lowers created units', () => {
    const r = calculateParcel(
      parcel({ ukHabCode: 'c1c', condition: 'N/A', intervention: 'create', targetUkHabCode: 'w1g', targetCondition: 'Moderate' }),
      { yearsToTargetMultipliers: { w1g: 1.2 } }
    );
    expect(r.yearsToTarget).toBe(12);
    expect(r.postUnits).toBeLessThan(5.67);
  });

  it('treats condition as N/A for habitats without a condition assessment', () => {
    const r = calculateParcel(parcel({ ukHabCode: 'c1c', condition: 'Good' }));
    expect(r.conditionScore).toBe(1);
    expect(r.notes.join(' ')).toMatch(/no condition assessment/);
  });

  it('falls back to entered distinctiveness for unknown codes, with a note', () => {
    const r = calculateParcel(parcel({ ukHabCode: 'zz9', distinctiveness: 'High', condition: 'Good' }));
    expect(r.baselineUnits).toBe(18);
    expect(r.notes[0]).toMatch(/not in the habitat list/);
  });
});

describe('biodiversityMetricEngine — site totals', () => {
  const site: MetricParcelInput[] = [
    parcel({ parcelId: 'a', label: 'A', measurement: 2 }),
    parcel({ parcelId: 'b', label: 'B', ukHabCode: 'c1c', condition: 'N/A', intervention: 'create', targetUkHabCode: 'w1g', targetCondition: 'Moderate' }),
    parcel({ parcelId: 'c', label: 'C', ukHabCode: 'g4', measurement: 3, condition: 'Poor', intervention: 'enhance', targetUkHabCode: 'g3c', targetCondition: 'Moderate' }),
    parcel({ parcelId: 'd', label: 'D', intervention: 'lose' }),
  ];

  it('sums modules and computes net gain percentage', () => {
    const { output } = runBiodiversityMetric({ parcels: site });
    expect(output.totals.area.baseline).toBe(32);
    expect(output.totals.area.post).toBe(42.83);
    expect(output.totals.area.percent).toBe(33.84);
    expect(output.totals.area.meetsTarget).toBe(true);
    expect(output.totals.hedgerow.meetsTarget).toBeNull();
  });

  it('checks trading rules: Medium grassland loss covered by grassland enhancement', () => {
    const { output } = runBiodiversityMetric({ parcels: site });
    const rule = output.tradingRules.find((t) => t.parcelId === 'd')!;
    expect(rule.satisfied).toBe(true);
  });

  it('flags High distinctiveness losses without like-for-like replacement', () => {
    const { output } = runBiodiversityMetric({
      parcels: [parcel({ parcelId: 'w', label: 'Wood', ukHabCode: 'w1f', intervention: 'lose' })],
    });
    expect(output.tradingRules[0].satisfied).toBe(false);
    expect(output.meetsAllTargets).toBe(false);
  });

  it('is deterministic: same inputs give the same fingerprint and outputs', () => {
    const a = runBiodiversityMetric({ parcels: site }, new Date('2026-01-01'));
    const b = runBiodiversityMetric({ parcels: site }, new Date('2026-01-01'));
    expect(a).toEqual(b);
  });

  it('reports a baseline-only band when nothing is planned', () => {
    const r = runBiodiversityMetric({ parcels: [parcel({})] });
    expect(r.band).toBe('Baseline only');
    expect(r.reasons[0]).toMatch(/Area habitat units/);
  });
});
