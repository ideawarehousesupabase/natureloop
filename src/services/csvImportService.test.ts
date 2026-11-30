import { describe, expect, it } from 'vitest';
import {
  parseDate,
  parseInstrumentsCsv,
  parseMonitoringCsv,
  parseParcelsCsv,
  parseSitesCsv,
  parseSpeciesCsv,
  templateCsv,
} from './csvImportService';

describe('csvImportService', () => {
  it('every downloadable template parses into one valid row', () => {
    expect(parseSitesCsv(templateCsv('sites')).valid).toHaveLength(1);
    expect(parseParcelsCsv(templateCsv('habitat_parcels')).valid).toHaveLength(1);
    expect(parseMonitoringCsv(templateCsv('monitoring_survey')).valid).toHaveLength(1);
    expect(parseSpeciesCsv(templateCsv('species_records')).valid).toHaveLength(1);
    expect(parseInstrumentsCsv(templateCsv('instruments'), 's1').valid).toHaveLength(1);
  });

  it('accepts UK and ISO dates and rejects impossible ones', () => {
    expect(parseDate('28/11/2026')).toBe('2026-11-28');
    expect(parseDate('2026-11-28')).toBe('2026-11-28');
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('11/28/2026')).toBeNull();
  });

  it('reports row-level errors and keeps valid rows (acceptance step 2)', () => {
    const csv = [
      'habitatType,ukHabCode,measurementValue,condition',
      'Grassland,g3c,2,Moderate',
      'Grassland,zz99,2,Moderate',
      'Hedgerow,h2a-native,0.4,Good',
    ].join('\n');
    const r = parseParcelsCsv(csv);
    expect(r.valid).toHaveLength(2);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ row: 3 });
    expect(r.valid[1].unit).toBe('km');
  });

  it('rejects unknown and missing columns at file level', () => {
    const r = parseParcelsCsv('habitatType,colour\nGrassland,green');
    expect(r.fileErrors.join(' ')).toMatch(/Unknown column/);
    expect(r.fileErrors.join(' ')).toMatch(/Missing required/);
  });

  it('matches column names case-insensitively and trims whitespace', () => {
    const r = parseParcelsCsv('HABITATTYPE, UKHabCode ,measurementvalue,Condition\n Grassland , G3C ,1.5, moderate ');
    expect(r.valid).toHaveLength(1);
    expect(r.valid[0].ukHabClassification).toBe('g3c – Other neutral grassland');
  });

  it('requires a target habitat for creation rows', () => {
    const r = parseParcelsCsv('habitatType,ukHabCode,measurementValue,condition,intervention\nGrassland,c1c,1,N/A,create');
    expect(r.valid).toHaveLength(0);
    expect(r.errors[0].message).toMatch(/targetUkHabCode/);
  });

  it('keeps species coordinates within Great Britain', () => {
    const r = parseSpeciesCsv('speciesName,eventDate,recordedBy,latitude,longitude\nBarn owl,01/06/2026,A,40.1,-3');
    expect(r.valid).toHaveLength(0);
  });
});
