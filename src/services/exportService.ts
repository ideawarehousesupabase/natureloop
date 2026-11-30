import Papa from 'papaparse';
import { findHabitat } from '@/config/habitatLookup';
import { MODULE_LABELS, MODULES, NET_GAIN_TARGET, type MetricOutput } from '@/engines/metric/biodiversityMetricEngine';
import { toIcs } from '@/engines/scheduler/obligationScheduler';
import type { DataStore, StoredDoc } from '@/storage/DataStore';
import type { GeneratedReport, HabitatParcel, SiteRecord, SpeciesRecord, SurveyScheduleItem } from '@/types/ecological';
import { INTERVENTION_LABELS } from '@/types/ecological';
import { safeParseCollection } from '@/utils/geo';
import type { MetricRunDoc } from './siteRepository';

const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();

export function downloadBlob(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(fileName: string, text: string, mime = 'text/plain'): void {
  downloadBlob(fileName, new Blob([text], { type: `${mime};charset=utf-8` }));
}

export function downloadReportHtml(report: GeneratedReport): void {
  downloadText(`${slug(report.title)}.html`, report.htmlContent, 'text/html');
}

/** Opens the report in a new window and starts the browser's Print / Save as PDF dialog. */
export function printReport(report: GeneratedReport): void {
  const w = window.open('', '_blank');
  if (!w) {
    downloadReportHtml(report);
    return;
  }
  w.document.open();
  w.document.write(report.htmlContent);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

// ---------------------------------------------------------------------------
// Defra Statutory Biodiversity Metric–aligned workbook
// ---------------------------------------------------------------------------

export async function exportDefraXlsx(site: SiteRecord, run: MetricRunDoc, parcels: HabitatParcel[]): Promise<void> {
  const { default: ExcelJS } = await import('exceljs');
  const measures = new Map(parcels.map((p) => [p.id, p.measurementValue]));
  const measurementOf = (parcelId: string) => measures.get(parcelId) ?? '';
  const wb = new ExcelJS.Workbook();
  wb.creator = 'NatureLoop';
  wb.created = new Date();
  const o: MetricOutput = run.result.output;
  const header = (ws: import('exceljs').Worksheet) => {
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF245C42' } };
    ws.columns.forEach((c) => (c.width = Math.max(12, Math.min(48, (c.header?.toString().length ?? 10) + 4))));
  };

  const start = wb.addWorksheet('Start');
  start.columns = [{ header: 'Field', key: 'k' }, { header: 'Value', key: 'v' }];
  [
    ['Project name', site.siteName],
    ['Site reference', site.siteId],
    ['Site record version', site.currentVersion],
    ['Planning authority', site.lpaName ?? ''],
    ['Grid reference', site.gridReference ?? ''],
    ['Site area (ha)', site.areaHectares],
    ['Metric engine', `${run.result.engineId} ${run.result.engineVersion}`],
    ['Metric config', `${o.configVersion}${o.configVerified ? '' : ' (NOT yet verified against the official Defra tool)'}`],
    ['Inputs fingerprint', run.result.inputsFingerprint],
    ['Calculated', run.result.computedAt],
  ].forEach(([k, v]) => start.addRow({ k, v }));
  header(start);

  const parcelSheet = (name: string, module: 'area' | 'hedgerow' | 'watercourse', filter: (p: MetricOutput['parcels'][number]) => boolean, post: boolean) => {
    const ws = wb.addWorksheet(name);
    const unit = module === 'area' ? 'Area (ha)' : 'Length (km)';
    ws.columns = post
      ? [
          { header: 'Ref', key: 'ref' }, { header: 'Baseline habitat', key: 'base' }, { header: 'Proposed habitat', key: 'hab' },
          { header: unit, key: 'm' }, { header: 'Distinctiveness', key: 'd' }, { header: 'Target condition score', key: 'c' },
          { header: 'Strategic significance multiplier', key: 'ss' }, { header: 'Difficulty multiplier', key: 'diff' },
          { header: 'Years to target condition', key: 'y' }, { header: 'Temporal multiplier', key: 't' },
          { header: 'Spatial risk multiplier', key: 'sp' }, { header: 'Baseline units', key: 'bu' }, { header: 'Post-intervention units', key: 'pu' },
        ]
      : [
          { header: 'Ref', key: 'ref' }, { header: 'Broad habitat', key: 'broad' }, { header: 'Habitat type', key: 'hab' }, { header: unit, key: 'm' },
          { header: 'Distinctiveness', key: 'd' }, { header: 'Distinctiveness score', key: 'ds' }, { header: 'Condition score', key: 'c' },
          { header: 'Strategic significance multiplier', key: 'ss' }, { header: 'Total units', key: 'bu' }, { header: 'Retained / lost / enhanced / created', key: 'int' },
        ];
    for (const p of o.parcels.filter((x) => x.module === module && filter(x))) {
      const habitat = findHabitat(p.habitatCode);
      ws.addRow(
        post
          ? {
              ref: p.label, base: p.habitatName, hab: p.targetHabitatName ?? p.habitatName, m: measurementOf(p.parcelId),
              d: p.targetDistinctiveness ?? p.distinctiveness, c: '', ss: p.strategicMultiplier, diff: p.difficultyMultiplier ?? '',
              y: p.yearsToTarget ?? '', t: p.temporalMultiplier ?? '', sp: p.spatialMultiplier ?? '', bu: p.baselineUnits, pu: p.postUnits,
            }
          : {
              ref: p.label, broad: habitat?.broadHabitat ?? '', hab: p.habitatName, m: measurementOf(p.parcelId), d: p.distinctiveness,
              ds: p.distinctivenessScore, c: p.conditionScore, ss: p.strategicMultiplier, bu: p.baselineUnits, int: INTERVENTION_LABELS[p.intervention],
            }
      );
    }
    header(ws);
  };

  parcelSheet('A-1 Site Habitat Baseline', 'area', () => true, false);
  parcelSheet('A-2 Habitat Creation', 'area', (p) => p.intervention === 'create', true);
  parcelSheet('A-3 Habitat Enhancement', 'area', (p) => p.intervention === 'enhance', true);
  parcelSheet('B-1 Hedge Baseline', 'hedgerow', () => true, false);
  parcelSheet('B-2/B-3 Hedge Post-intervention', 'hedgerow', (p) => p.intervention === 'create' || p.intervention === 'enhance', true);
  parcelSheet('C-1 Watercourse Baseline', 'watercourse', () => true, false);
  parcelSheet('C-2/C-3 Watercourse Post-intervention', 'watercourse', (p) => p.intervention === 'create' || p.intervention === 'enhance', true);

  const headline = wb.addWorksheet('Headline Results');
  headline.columns = [
    { header: 'Unit type', key: 'm' }, { header: 'Baseline units', key: 'b' }, { header: 'Post-intervention units', key: 'p' },
    { header: 'Total net unit change', key: 'c' }, { header: 'Total net % change', key: 'pc' }, { header: `Meets ${NET_GAIN_TARGET}% target`, key: 'ok' },
  ];
  for (const m of MODULES) {
    const t = o.totals[m];
    if (t.meetsTarget === null) continue;
    headline.addRow({ m: MODULE_LABELS[m], b: t.baseline, p: t.post, c: t.change, pc: t.percent === null ? 'n/a' : t.percent / 100, ok: t.meetsTarget ? 'Yes' : 'No' });
  }
  headline.getColumn('pc').numFmt = '0.00%';
  header(headline);

  const trading = wb.addWorksheet('Trading Summary');
  trading.columns = [{ header: 'Parcel', key: 'l' }, { header: 'Lost distinctiveness', key: 'd' }, { header: 'Lost units', key: 'u' }, { header: 'Rule', key: 'r' }, { header: 'Satisfied', key: 's' }, { header: 'Explanation', key: 'e' }];
  o.tradingRules.forEach((t) => trading.addRow({ l: t.label, d: t.lostDistinctiveness, u: t.lostUnits, r: t.rule, s: t.satisfied ? 'Yes' : 'No', e: t.explanation }));
  header(trading);

  const buffer = await wb.xlsx.writeBuffer();
  downloadBlob(`${site.siteId}-defra-metric-aligned.xlsx`, new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

// ---------------------------------------------------------------------------
// CSV / GeoJSON / ICS
// ---------------------------------------------------------------------------

export function elmCsv(parcels: HabitatParcel[]): string {
  return Papa.unparse(
    parcels.map((p) => ({
      parcel: p.parcelCode,
      ukhab_code: p.ukHabCode,
      habitat: p.ukHabName,
      broad_habitat: findHabitat(p.ukHabCode)?.broadHabitat ?? '',
      action: INTERVENTION_LABELS[p.intervention],
      measure: p.measurementValue,
      unit: p.unit,
      year0_condition: p.baselineCondition,
      current_condition: p.currentCondition,
      target_habitat: p.targetUkHabCode ?? '',
      target_condition: p.targetCondition ?? '',
    }))
  );
}

/** Species records in Darwin Core-style columns for national recording schemes / Natural England. */
export function speciesCsv(site: SiteRecord, records: SpeciesRecord[]): string {
  return Papa.unparse(
    records.map((r) => ({
      occurrenceID: r.recordId,
      scientificName: r.scientificName,
      vernacularName: r.speciesName,
      eventDate: r.eventDate,
      occurrenceStatus: r.occurrenceStatus,
      individualCount: r.individualCount ?? '',
      decimalLatitude: r.isSensitive ? '' : r.latitude ?? '',
      decimalLongitude: r.isSensitive ? '' : r.longitude ?? '',
      gridReference: r.isSensitive ? (r.gridReference ?? '').replace(/\s+/g, '').slice(0, 6) : r.gridReference ?? '',
      coordinateUncertaintyInMeters: r.isSensitive ? 1000 : '',
      informationWithheld: r.isSensitive ? 'Location generalised to 1 km (sensitive species)' : '',
      recordedBy: r.recordedBy,
      locality: `${site.siteName}, ${site.location}`,
      occurrenceRemarks: r.notes ?? '',
    }))
  );
}

export function siteGeoJson(site: SiteRecord, parcels: HabitatParcel[]): string {
  const features: unknown[] = [];
  const boundary = safeParseCollection(site.boundaryGeoJSON);
  boundary?.features.forEach((f) => features.push({ ...f, properties: { ...(f.properties ?? {}), layer: 'boundary', siteId: site.siteId, siteName: site.siteName } }));
  for (const p of parcels) {
    const fc = safeParseCollection(p.geometryGeoJSON);
    fc?.features.forEach((f) =>
      features.push({
        ...f,
        properties: {
          layer: 'parcel', parcelId: p.id, parcelCode: p.parcelCode, ukHabCode: p.ukHabCode, habitat: p.ukHabName, module: p.module,
          measurement: p.measurementValue, unit: p.unit, baselineCondition: p.baselineCondition, currentCondition: p.currentCondition,
          baselineUnits: p.baselineUnits, currentUnits: p.currentUnits, intervention: p.intervention,
        },
      })
    );
  }
  return JSON.stringify({ type: 'FeatureCollection', name: site.siteId, features }, null, 2);
}

export function downloadIcs(items: SurveyScheduleItem[], siteName: string): void {
  downloadText(`${slug(siteName)}-obligations.ics`, toIcs(items, siteName), 'text/calendar');
}

// ---------------------------------------------------------------------------
// Full site record export (data ownership / escrow)
// ---------------------------------------------------------------------------

const SITE_COLLECTIONS = [
  'parcels', 'speciesRecords', 'baselineSurveys', 'year0Baselines', 'feasibility', 'regulatory', 'monitoringSurveys',
  'metricRuns', 'instruments', 'schedules', 'dataLoop', 'reports', 'auditLog', 'csvImports',
] as const;

export async function exportFullSiteRecord(store: DataStore, site: SiteRecord): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file('README.txt', [
    `NatureLoop full site record export — ${site.siteName} (${site.siteId})`,
    `Exported ${new Date().toISOString()} at record version ${site.currentVersion}.`,
    '',
    'site.json            the persistent site record with every version snapshot',
    'collections/*.json   every record linked to this site (surveys, metric runs, audit trail …)',
    'site.geojson         boundary and parcel geometry (open OGC GeoJSON)',
    'parcels.csv          habitat parcels; species.csv Darwin Core-style species records',
    'reports/*.html       generated compliance reports',
  ].join('\n'));
  zip.file('site.json', JSON.stringify(site, null, 2));
  const all: Record<string, StoredDoc[]> = {};
  for (const c of SITE_COLLECTIONS) {
    const docs = (await store.list<StoredDoc & { siteId?: string }>(c)).filter((d) => d.siteId === site.siteId);
    all[c] = docs;
    zip.file(`collections/${c}.json`, JSON.stringify(docs, null, 2));
  }
  const parcels = all.parcels as unknown as HabitatParcel[];
  zip.file('site.geojson', siteGeoJson(site, parcels));
  zip.file('parcels.csv', elmCsv(parcels));
  zip.file('species.csv', speciesCsv(site, all.speciesRecords as unknown as SpeciesRecord[]));
  for (const r of all.reports as unknown as GeneratedReport[]) zip.file(`reports/${r.reportId}.html`, r.htmlContent);
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(`${site.siteId}-full-record.zip`, blob);
}
