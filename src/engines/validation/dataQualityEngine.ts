import { findHabitat, moduleForCategory } from '@/config/habitatLookup';
import type { HabitatCategory, HabitatCondition, MeasurementUnit } from '@/types/ecological';
import { localISODate } from '@/utils/dateUtils';
import { makeResult, round2, type EngineResult } from '../engineTypes';

export const DQ_ENGINE_ID = 'data-quality';
export const DQ_ENGINE_VERSION = '1.0.0';

export interface DqHabitatInput {
  id: string;
  label: string;
  habitatType: HabitatCategory;
  ukHabClassification: string;
  measurementValue: number;
  unit: MeasurementUnit;
  condition: HabitatCondition;
  /** Area (ha) or length (km) measured from the parcel geometry, if any. */
  geometryMeasurement?: number;
  targetUkHabClassification?: string;
  intervention?: string;
}

export interface DqSurveyInput {
  surveyDate: string;
  surveyor: string;
  methodology: string;
  habitats: DqHabitatInput[];
  /** Site area in hectares, for the parcel-total consistency check. */
  siteAreaHectares?: number;
  today?: string;
}

export interface DqIssue {
  field: string;
  rowId?: string;
  message: string;
}

export interface DqOutput {
  valid: boolean;
  errors: DqIssue[];
  warnings: DqIssue[];
}

/** Months (1–12) in which UKHab habitat condition surveys are generally recommended. */
const HABITAT_SURVEY_MONTHS = [4, 5, 6, 7, 8, 9];
const TOLERANCE = 0.05;

export function validateSurvey(input: DqSurveyInput, now = new Date()): EngineResult<DqOutput> {
  const errors: DqIssue[] = [];
  const warnings: DqIssue[] = [];
  const today = input.today ?? localISODate(now);

  if (!input.surveyDate) errors.push({ field: 'surveyDate', message: 'Survey date is required.' });
  else if (Number.isNaN(Date.parse(input.surveyDate))) {
    errors.push({ field: 'surveyDate', message: 'Survey date is not a valid date.' });
  } else {
    if (input.surveyDate > today) errors.push({ field: 'surveyDate', message: 'Survey date cannot be in the future.' });
    const month = new Date(input.surveyDate).getUTCMonth() + 1;
    if (!HABITAT_SURVEY_MONTHS.includes(month)) {
      warnings.push({
        field: 'surveyDate',
        message: 'Survey date is outside the April–September habitat survey season; condition results may be less reliable.',
      });
    }
  }
  if (!input.surveyor?.trim()) errors.push({ field: 'surveyor', message: 'Surveyor name is required.' });
  if (!input.methodology?.trim()) warnings.push({ field: 'methodology', message: 'Methodology is not recorded.' });
  if (input.habitats.length === 0) errors.push({ field: 'habitats', message: 'Record at least one habitat parcel.' });

  for (const h of input.habitats) {
    const row = h.label;
    const module = moduleForCategory(h.habitatType);
    if (!h.ukHabClassification?.trim()) {
      errors.push({ field: 'ukHabClassification', rowId: h.id, message: `${row}: UKHab classification is required.` });
    }
    const habitat = findHabitat(h.ukHabClassification);
    if (h.ukHabClassification && !habitat) {
      warnings.push({
        field: 'ukHabClassification',
        rowId: h.id,
        message: `${row}: "${h.ukHabClassification}" is not in the UKHab habitat list; entered distinctiveness will be used.`,
      });
    }
    if (habitat && habitat.module !== module) {
      errors.push({
        field: 'habitatType',
        rowId: h.id,
        message: `${row}: ${habitat.name} is a ${habitat.module} habitat but the parcel is recorded as ${h.habitatType}.`,
      });
    }
    if (!(Number(h.measurementValue) > 0)) {
      errors.push({ field: 'measurementValue', rowId: h.id, message: `${row}: measurement must be greater than zero.` });
    }
    const expectedUnit: MeasurementUnit = module === 'area' ? 'hectares' : 'km';
    if (h.unit !== expectedUnit) {
      errors.push({
        field: 'unit',
        rowId: h.id,
        message: `${row}: ${module} habitats must be measured in ${expectedUnit}.`,
      });
    }
    if (habitat && !habitat.conditionAssessed && h.condition !== 'N/A') {
      warnings.push({
        field: 'condition',
        rowId: h.id,
        message: `${row}: ${habitat.name} has no condition assessment — condition will be treated as N/A.`,
      });
    }
    if (habitat?.conditionAssessed && h.condition === 'N/A') {
      warnings.push({ field: 'condition', rowId: h.id, message: `${row}: ${habitat.name} needs a condition assessment.` });
    }
    if (h.intervention === 'create' && !h.targetUkHabClassification) {
      errors.push({ field: 'targetUkHabClassification', rowId: h.id, message: `${row}: habitat creation needs a target habitat.` });
    }
    if (h.geometryMeasurement && h.measurementValue > 0) {
      const diff = Math.abs(h.geometryMeasurement - h.measurementValue) / h.measurementValue;
      if (diff > TOLERANCE) {
        warnings.push({
          field: 'measurementValue',
          rowId: h.id,
          message: `${row}: recorded ${h.measurementValue} ${h.unit} differs from the mapped ${round2(h.geometryMeasurement)} ${h.unit} by ${Math.round(diff * 100)}%.`,
        });
      }
    }
  }

  if (input.siteAreaHectares && input.siteAreaHectares > 0) {
    const areaTotal = input.habitats
      .filter((h) => moduleForCategory(h.habitatType) === 'area')
      .reduce((s, h) => s + (Number(h.measurementValue) || 0), 0);
    if (areaTotal > 0) {
      const diff = Math.abs(areaTotal - input.siteAreaHectares) / input.siteAreaHectares;
      if (diff > TOLERANCE) {
        warnings.push({
          field: 'habitats',
          message: `Area parcels total ${round2(areaTotal)} ha but the site is ${round2(input.siteAreaHectares)} ha (${Math.round(diff * 100)}% difference). Every part of the site should be mapped.`,
        });
      }
    }
  }

  const valid = errors.length === 0;
  return makeResult(
    DQ_ENGINE_ID,
    DQ_ENGINE_VERSION,
    input,
    {
      output: { valid, errors, warnings },
      band: valid ? (warnings.length ? 'Valid with warnings' : 'Valid') : 'Invalid',
      confidence: 'High',
      reasons: valid
        ? [`${input.habitats.length} parcel(s) passed validation${warnings.length ? ` with ${warnings.length} warning(s)` : ''}.`]
        : [`${errors.length} error(s) must be fixed before saving.`],
      warnings: warnings.map((w) => w.message),
    },
    now
  );
}
