import { describe, expect, it } from 'vitest';
import { validateSurvey, type DqHabitatInput, type DqSurveyInput } from './dataQualityEngine';

const h = (over: Partial<DqHabitatInput> = {}): DqHabitatInput => ({
  id: 'h1',
  label: 'Parcel 1',
  habitatType: 'Grassland',
  ukHabClassification: 'g3c – Other neutral grassland',
  measurementValue: 2,
  unit: 'hectares',
  condition: 'Moderate',
  ...over,
});

const survey = (over: Partial<DqSurveyInput> = {}): DqSurveyInput => ({
  surveyDate: '2026-06-10',
  surveyor: 'A. Ecologist',
  methodology: 'UKHab + condition sheets',
  habitats: [h()],
  today: '2026-11-28',
  ...over,
});

describe('dataQualityEngine', () => {
  it('passes a clean survey', () => {
    const r = validateSurvey(survey());
    expect(r.output.valid).toBe(true);
    expect(r.output.warnings).toHaveLength(0);
  });

  it('rejects future survey dates and missing surveyor', () => {
    const r = validateSurvey(survey({ surveyDate: '2027-06-01', surveyor: ' ' }));
    expect(r.output.valid).toBe(false);
    expect(r.output.errors.map((e) => e.field)).toEqual(expect.arrayContaining(['surveyDate', 'surveyor']));
  });

  it('warns about out-of-season surveys', () => {
    const r = validateSurvey(survey({ surveyDate: '2026-01-15' }));
    expect(r.output.warnings[0].message).toMatch(/April–September/);
  });

  it('rejects wrong units and zero measurements', () => {
    const r = validateSurvey(
      survey({ habitats: [h({ habitatType: 'Hedgerow', ukHabClassification: 'h2a-native', unit: 'hectares', measurementValue: 0 })] })
    );
    expect(r.output.errors.map((e) => e.field)).toEqual(expect.arrayContaining(['unit', 'measurementValue']));
  });

  it('rejects a habitat code that belongs to another module', () => {
    const r = validateSurvey(survey({ habitats: [h({ ukHabClassification: 'h2a-native' })] }));
    expect(r.output.errors[0].message).toMatch(/hedgerow habitat/);
  });

  it('warns when parcel areas do not add up to the site area', () => {
    const r = validateSurvey(survey({ siteAreaHectares: 10 }));
    expect(r.output.warnings.some((w) => /Every part of the site/.test(w.message))).toBe(true);
  });

  it('warns when the recorded area differs from the mapped geometry by more than 5%', () => {
    const r = validateSurvey(survey({ habitats: [h({ geometryMeasurement: 2.5 })] }));
    expect(r.output.warnings[0].message).toMatch(/differs from the mapped/);
  });

  it('requires a target habitat for creation', () => {
    const r = validateSurvey(survey({ habitats: [h({ intervention: 'create' })] }));
    expect(r.output.valid).toBe(false);
  });
});
