import Papa from 'papaparse';
import { findHabitat, habitatLabel, moduleForCategory } from '@/config/habitatLookup';
import { findSpecies, UK_REGIONS } from '@/engines/feasibility/habitatSuitabilityEngine';
import {
  CLIENT_TYPES,
  HABITAT_CATEGORIES,
  HABITAT_CONDITIONS,
  type BaselineHabitatEntry,
  type ClientType,
  type HabitatCategory,
  type HabitatCondition,
  type InstrumentType,
  type InterventionType,
  type SpeciesRecord,
  type StrategicSignificance,
} from '@/types/ecological';
import type { InstrumentInput, SiteInput } from './siteRepository';

export type TemplateType = 'sites' | 'habitat_parcels' | 'monitoring_survey' | 'species_records' | 'instruments';

export interface TemplateSpec {
  type: TemplateType;
  fileName: string;
  title: string;
  columns: { name: string; required: boolean; help: string }[];
  example: string[];
}

export const TEMPLATES: Record<TemplateType, TemplateSpec> = {
  sites: {
    type: 'sites',
    fileName: 'sites.csv',
    title: 'Sites',
    columns: [
      { name: 'siteName', required: true, help: 'Site name' },
      { name: 'location', required: true, help: 'Town / parish, county' },
      { name: 'areaHectares', required: true, help: 'Number, hectares' },
      { name: 'clientOrganisation', required: true, help: 'Client organisation' },
      { name: 'clientType', required: true, help: CLIENT_TYPES.join(' | ') },
      { name: 'projectObjective', required: true, help: 'What the project aims to do' },
      { name: 'projectStartDate', required: false, help: 'DD/MM/YYYY or YYYY-MM-DD' },
      { name: 'targetSpecies', required: false, help: 'e.g. Water vole' },
      { name: 'lpaName', required: false, help: 'Local planning authority' },
      { name: 'region', required: false, help: UK_REGIONS.join(' | ') },
      { name: 'gridReference', required: false, help: 'OS grid reference' },
      { name: 'isDevelopment', required: false, help: 'yes | no' },
      { name: 'deliversOffSiteUnits', required: false, help: 'yes | no' },
      { name: 'elmParticipant', required: false, help: 'yes | no' },
      { name: 'regulatoryReferences', required: false, help: 'Semicolon-separated references' },
      { name: 'accessConstraints', required: false, help: 'Free text' },
    ],
    example: ['Example Farm', 'Exeter, Devon', '42.5', 'Example Estates Ltd', 'Farm Estate', 'Riparian habitat restoration', '01/04/2026', 'Water vole', 'Teignbridge District Council', 'South West', 'SX 1234 5678', 'no', 'yes', 'yes', 'S106/2026/001', 'Gate code required'],
  },
  habitat_parcels: {
    type: 'habitat_parcels',
    fileName: 'habitat_parcels.csv',
    title: 'Baseline habitat parcels',
    columns: [
      { name: 'habitatType', required: true, help: HABITAT_CATEGORIES.join(' | ') },
      { name: 'ukHabCode', required: true, help: 'UKHab code, e.g. g3c, w1g, h2a-native, r2-ditch' },
      { name: 'measurementValue', required: true, help: 'Hectares (area) or km (hedgerow/watercourse)' },
      { name: 'condition', required: true, help: HABITAT_CONDITIONS.join(' | ') },
      { name: 'strategicSignificance', required: false, help: 'High | Medium | Low (default Low)' },
      { name: 'intervention', required: false, help: 'retain | enhance | create | lose (default retain)' },
      { name: 'targetUkHabCode', required: false, help: 'Target habitat for enhance/create' },
      { name: 'targetCondition', required: false, help: HABITAT_CONDITIONS.join(' | ') },
      { name: 'observations', required: false, help: 'Free text' },
    ],
    example: ['Grassland', 'g4', '3.2', 'Poor', 'Low', 'enhance', 'g3c', 'Moderate', 'Heavily grazed sward'],
  },
  monitoring_survey: {
    type: 'monitoring_survey',
    fileName: 'monitoring_survey.csv',
    title: 'Monitoring parcel conditions',
    columns: [
      { name: 'parcelCode', required: true, help: 'Parcel code shown on the site record, e.g. P01' },
      { name: 'condition', required: true, help: HABITAT_CONDITIONS.join(' | ') },
    ],
    example: ['P01', 'Moderate'],
  },
  species_records: {
    type: 'species_records',
    fileName: 'species_records.csv',
    title: 'Species records',
    columns: [
      { name: 'speciesName', required: true, help: 'Common name' },
      { name: 'scientificName', required: false, help: 'Filled in automatically for library species' },
      { name: 'eventDate', required: true, help: 'DD/MM/YYYY or YYYY-MM-DD' },
      { name: 'occurrenceStatus', required: false, help: 'present | absent (default present)' },
      { name: 'individualCount', required: false, help: 'Whole number' },
      { name: 'recordedBy', required: true, help: 'Recorder name' },
      { name: 'gridReference', required: false, help: 'OS grid reference' },
      { name: 'latitude', required: false, help: 'Decimal degrees' },
      { name: 'longitude', required: false, help: 'Decimal degrees' },
      { name: 'isSensitive', required: false, help: 'yes | no — hides exact location from clients and LPA' },
      { name: 'notes', required: false, help: 'Free text' },
    ],
    example: ['Water vole', 'Arvicola amphibius', '12/05/2026', 'present', '3', 'A. Ecologist', 'SX 1234 5678', '50.7184', '-3.5339', 'no', 'Latrines on east ditch'],
  },
  instruments: {
    type: 'instruments',
    fileName: 'instruments.csv',
    title: 'Instruments',
    columns: [
      { name: 'type', required: true, help: 'S106 | ConservationCovenant | HMMP | SpeciesLicence | ELM' },
      { name: 'reference', required: true, help: 'Instrument reference' },
      { name: 'authority', required: false, help: 'LPA / responsible body' },
      { name: 'startDate', required: true, help: 'DD/MM/YYYY or YYYY-MM-DD' },
      { name: 'monitoringClause', required: false, help: 'Paste the monitoring clause text' },
    ],
    example: ['S106', 'S106/2026/001', 'Teignbridge District Council', '28/11/2026', 'Monitoring surveys shall be undertaken in years 1, 2, 3, 5, 10, 15, 20, 25 and 30, with a report within 3 months of each survey.'],
  },
};

export function templateCsv(type: TemplateType): string {
  const spec = TEMPLATES[type];
  return Papa.unparse({ fields: spec.columns.map((c) => c.name), data: [spec.example] });
}

export interface RowError {
  row: number;
  message: string;
}

export interface ParsedCsv<T> {
  rows: Array<{ row: number; raw: Record<string, string>; value?: T; errors: string[] }>;
  valid: T[];
  errors: RowError[];
  fileErrors: string[];
}

// ---- value parsers ----------------------------------------------------------

export function parseDate(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const uk = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (uk) {
    const [, d, m, y] = uk.map(Number) as unknown as [number, number, number, number];
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d) return date.toISOString().slice(0, 10);
    return null;
  }
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso && !Number.isNaN(Date.parse(t))) return t;
  return null;
}

export function parseBool(text: string): boolean | undefined | 'invalid' {
  const t = text.trim().toLowerCase();
  if (!t) return undefined;
  if (['yes', 'y', 'true', '1'].includes(t)) return true;
  if (['no', 'n', 'false', '0'].includes(t)) return false;
  return 'invalid';
}

function pick<T extends string>(text: string, options: readonly T[]): T | undefined {
  const t = text.trim().toLowerCase();
  return options.find((o) => o.toLowerCase() === t);
}

const num = (text: string) => {
  const t = text.trim().replace(/,/g, '');
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

// ---- generic parse ----------------------------------------------------------

export function parseCsvText<T>(
  type: TemplateType,
  text: string,
  convert: (raw: Record<string, string>, errors: string[]) => T | undefined
): ParsedCsv<T> {
  const spec = TEMPLATES[type];
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
    transform: (v) => (typeof v === 'string' ? v.trim() : v),
  });
  const fileErrors: string[] = [];
  const headers = parsed.meta.fields ?? [];
  const known = new Set(spec.columns.map((c) => c.name.toLowerCase()));
  const unknown = headers.filter((h) => !known.has(h.toLowerCase()));
  if (unknown.length) fileErrors.push(`Unknown column(s): ${unknown.join(', ')}. Download the template to see the expected columns.`);
  const missing = spec.columns.filter((c) => c.required && !headers.some((h) => h.toLowerCase() === c.name.toLowerCase()));
  if (missing.length) fileErrors.push(`Missing required column(s): ${missing.map((c) => c.name).join(', ')}.`);
  if (!parsed.data.length) fileErrors.push('The file has no data rows.');

  const rows: ParsedCsv<T>['rows'] = [];
  const valid: T[] = [];
  const errors: RowError[] = [];
  if (fileErrors.length === 0) {
    parsed.data.forEach((rawIn, i) => {
      // Case-insensitive column lookup.
      const raw: Record<string, string> = {};
      for (const c of spec.columns) {
        const key = Object.keys(rawIn).find((k) => k.toLowerCase() === c.name.toLowerCase());
        raw[c.name] = key ? String(rawIn[key] ?? '') : '';
      }
      const rowErrors: string[] = [];
      for (const c of spec.columns) if (c.required && !raw[c.name]) rowErrors.push(`${c.name} is required.`);
      const value = rowErrors.length ? undefined : convert(raw, rowErrors);
      const rowNumber = i + 2; // header is row 1
      rows.push({ row: rowNumber, raw, value: rowErrors.length ? undefined : value, errors: rowErrors });
      if (!rowErrors.length && value !== undefined) valid.push(value);
      rowErrors.forEach((m) => errors.push({ row: rowNumber, message: m }));
    });
  }
  return { rows, valid, errors, fileErrors };
}

// ---- type-specific converters ----------------------------------------------

export function parseSitesCsv(text: string): ParsedCsv<SiteInput> {
  return parseCsvText<SiteInput>('sites', text, (r, errs) => {
    const area = num(r.areaHectares);
    if (!(area && area > 0)) errs.push('areaHectares must be a number greater than zero.');
    const clientType = pick<ClientType>(r.clientType, CLIENT_TYPES);
    if (!clientType) errs.push(`clientType must be one of: ${CLIENT_TYPES.join(', ')}.`);
    const start = r.projectStartDate ? parseDate(r.projectStartDate) : undefined;
    if (r.projectStartDate && !start) errs.push('projectStartDate must be DD/MM/YYYY or YYYY-MM-DD.');
    const region = r.region ? pick(r.region, UK_REGIONS) : undefined;
    if (r.region && !region) errs.push(`region must be one of: ${UK_REGIONS.join(', ')}.`);
    const bools = (['isDevelopment', 'deliversOffSiteUnits', 'elmParticipant'] as const).map((k) => {
      const b = parseBool(r[k]);
      if (b === 'invalid') errs.push(`${k} must be yes or no.`);
      return b === 'invalid' ? undefined : b;
    });
    if (errs.length) return undefined;
    return {
      siteName: r.siteName,
      location: r.location,
      areaHectares: area as number,
      clientOrganisation: r.clientOrganisation,
      clientType: clientType as ClientType,
      projectObjective: r.projectObjective,
      projectStartDate: start ?? undefined,
      targetSpecies: r.targetSpecies || undefined,
      lpaName: r.lpaName || undefined,
      region,
      gridReference: r.gridReference || undefined,
      isDevelopment: bools[0],
      deliversOffSiteUnits: bools[1],
      elmParticipant: bools[2],
      regulatoryReferencesText: r.regulatoryReferences.split(';').map((s) => s.trim()).filter(Boolean).join(', '),
      accessConstraints: r.accessConstraints || undefined,
    };
  });
}

export type ParcelRow = Omit<BaselineHabitatEntry, 'units'>;

export function parseParcelsCsv(text: string): ParsedCsv<ParcelRow> {
  let n = 0;
  return parseCsvText<ParcelRow>('habitat_parcels', text, (r, errs) => {
    const habitatType = pick<HabitatCategory>(r.habitatType, HABITAT_CATEGORIES);
    if (!habitatType) errs.push(`habitatType must be one of: ${HABITAT_CATEGORIES.join(', ')}.`);
    const habitat = findHabitat(r.ukHabCode);
    if (!habitat) errs.push(`ukHabCode "${r.ukHabCode}" is not in the UKHab habitat list.`);
    if (habitat && habitatType && moduleForCategory(habitatType) !== habitat.module) {
      errs.push(`${habitat.name} is a ${habitat.module} habitat, not ${habitatType}.`);
    }
    const measurement = num(r.measurementValue);
    if (!(measurement && measurement > 0)) errs.push('measurementValue must be greater than zero.');
    const condition = pick<HabitatCondition>(r.condition, HABITAT_CONDITIONS);
    if (!condition) errs.push(`condition must be one of: ${HABITAT_CONDITIONS.join(', ')}.`);
    const ss = r.strategicSignificance ? pick<StrategicSignificance>(r.strategicSignificance, ['High', 'Medium', 'Low']) : 'Low';
    if (!ss) errs.push('strategicSignificance must be High, Medium or Low.');
    const intervention = r.intervention ? pick<InterventionType>(r.intervention, ['retain', 'enhance', 'create', 'lose']) : 'retain';
    if (!intervention) errs.push('intervention must be retain, enhance, create or lose.');
    const target = r.targetUkHabCode ? findHabitat(r.targetUkHabCode) : undefined;
    if (r.targetUkHabCode && !target) errs.push(`targetUkHabCode "${r.targetUkHabCode}" is not in the UKHab habitat list.`);
    if (intervention === 'create' && !target) errs.push('Habitat creation needs a targetUkHabCode.');
    const targetCondition = r.targetCondition ? pick<HabitatCondition>(r.targetCondition, HABITAT_CONDITIONS) : undefined;
    if (r.targetCondition && !targetCondition) errs.push('targetCondition is not a valid condition.');
    if (errs.length || !habitat || !habitatType) return undefined;
    n += 1;
    return {
      id: `csv-${Date.now()}-${n}`,
      habitatType,
      ukHabClassification: habitatLabel(habitat),
      measurementValue: measurement as number,
      unit: habitat.module === 'area' ? 'hectares' : 'km',
      condition: condition as HabitatCondition,
      distinctiveness: habitat.distinctiveness,
      strategicSignificance: ss as StrategicSignificance,
      intervention: intervention as InterventionType,
      targetUkHabClassification: target ? habitatLabel(target) : undefined,
      targetCondition,
      observations: r.observations,
    };
  });
}

export function parseMonitoringCsv(text: string): ParsedCsv<{ parcelCode: string; condition: HabitatCondition }> {
  return parseCsvText('monitoring_survey', text, (r, errs) => {
    const condition = pick<HabitatCondition>(r.condition, HABITAT_CONDITIONS);
    if (!condition) errs.push(`condition must be one of: ${HABITAT_CONDITIONS.join(', ')}.`);
    if (errs.length) return undefined;
    return { parcelCode: r.parcelCode.toUpperCase().split(/\s+/)[0], condition: condition as HabitatCondition };
  });
}

export type SpeciesRow = Omit<SpeciesRecord, 'recordId' | 'siteId'>;

export function parseSpeciesCsv(text: string): ParsedCsv<SpeciesRow> {
  return parseCsvText<SpeciesRow>('species_records', text, (r, errs) => {
    const date = parseDate(r.eventDate);
    if (!date) errs.push('eventDate must be DD/MM/YYYY or YYYY-MM-DD.');
    const status = r.occurrenceStatus ? pick(r.occurrenceStatus, ['present', 'absent'] as const) : 'present';
    if (!status) errs.push('occurrenceStatus must be present or absent.');
    const count = num(r.individualCount);
    if (count !== undefined && !(Number.isInteger(count) && count >= 0)) errs.push('individualCount must be a whole number.');
    const lat = num(r.latitude);
    const lng = num(r.longitude);
    if ((lat !== undefined || lng !== undefined) && !(lat! >= 49 && lat! <= 61 && lng! >= -9 && lng! <= 2.5)) {
      errs.push('latitude/longitude must both be given and lie within Great Britain.');
    }
    const sensitive = parseBool(r.isSensitive);
    if (sensitive === 'invalid') errs.push('isSensitive must be yes or no.');
    if (errs.length) return undefined;
    const profile = findSpecies(r.speciesName) ?? findSpecies(r.scientificName);
    return {
      speciesName: r.speciesName,
      scientificName: r.scientificName || profile?.scientificName || '',
      eventDate: date as string,
      occurrenceStatus: status as 'present' | 'absent',
      individualCount: count,
      recordedBy: r.recordedBy,
      gridReference: r.gridReference || undefined,
      latitude: lat,
      longitude: lng,
      isSensitive: sensitive === true,
      notes: r.notes || undefined,
    };
  });
}

const INSTRUMENT_TYPES: InstrumentType[] = ['S106', 'ConservationCovenant', 'HMMP', 'SpeciesLicence', 'ELM'];

export function parseInstrumentsCsv(text: string, siteId: string): ParsedCsv<InstrumentInput> {
  return parseCsvText<InstrumentInput>('instruments', text, (r, errs) => {
    const type = pick<InstrumentType>(r.type, INSTRUMENT_TYPES);
    if (!type) errs.push(`type must be one of: ${INSTRUMENT_TYPES.join(', ')}.`);
    const start = parseDate(r.startDate);
    if (!start) errs.push('startDate must be DD/MM/YYYY or YYYY-MM-DD.');
    if (errs.length) return undefined;
    return {
      siteId,
      type: type as InstrumentType,
      reference: r.reference,
      authority: r.authority,
      startDate: start as string,
      rawTermsText: r.monitoringClause,
    };
  });
}
