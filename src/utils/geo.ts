import turfArea from '@turf/area';
import turfLength from '@turf/length';
import turfSimplify from '@turf/simplify';
import type { Feature, FeatureCollection, Geometry } from 'geojson';

/** Max stored size for one geometry, to protect the ~5 MB localStorage budget. */
export const MAX_GEOMETRY_BYTES = 200 * 1024;
/** ~1 m simplification tolerance in degrees. */
const SIMPLIFY_TOLERANCE = 0.00001;

export interface ParsedGeometry {
  collection: FeatureCollection;
  text: string;
  areaHectares: number;
  lengthKm: number;
  featureCount: number;
  simplified: boolean;
}

function toCollection(input: unknown): FeatureCollection {
  const obj = input as { type?: string };
  if (obj?.type === 'FeatureCollection') return input as FeatureCollection;
  if (obj?.type === 'Feature') return { type: 'FeatureCollection', features: [input as Feature] };
  if (obj?.type && ['Polygon', 'MultiPolygon', 'LineString', 'MultiLineString', 'Point'].includes(obj.type)) {
    return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: input as Geometry }] };
  }
  throw new Error('This file is not valid GeoJSON (expected a FeatureCollection, Feature or geometry).');
}

function parseKml(text: string): FeatureCollection {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('This KML file could not be read.');
  const features: Feature[] = [];
  const coordsOf = (el: Element | null) =>
    (el?.textContent ?? '')
      .trim()
      .split(/\s+/)
      .map((c) => c.split(',').map(Number))
      .filter((c) => c.length >= 2 && c.every((n) => Number.isFinite(n)))
      .map(([lng, lat]) => [lng, lat]);
  doc.querySelectorAll('Placemark').forEach((pm) => {
    const name = pm.querySelector('name')?.textContent ?? '';
    pm.querySelectorAll('Polygon').forEach((poly) => {
      const outer = coordsOf(poly.querySelector('outerBoundaryIs coordinates'));
      if (outer.length >= 4) features.push({ type: 'Feature', properties: { name }, geometry: { type: 'Polygon', coordinates: [outer] } });
    });
    pm.querySelectorAll('LineString').forEach((ls) => {
      const line = coordsOf(ls.querySelector('coordinates'));
      if (line.length >= 2) features.push({ type: 'Feature', properties: { name }, geometry: { type: 'LineString', coordinates: line } });
    });
  });
  if (!features.length) throw new Error('No polygons or lines were found in this KML file.');
  return { type: 'FeatureCollection', features };
}

/** Reads GeoJSON or KML text, simplifies it, and measures area (ha) and length (km). */
export function parseGeometryText(text: string, fileName = ''): ParsedGeometry {
  let collection: FeatureCollection;
  if (/\.kml$/i.test(fileName) || text.trim().startsWith('<')) {
    collection = parseKml(text);
  } else {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('This file is not valid JSON/GeoJSON.');
    }
    collection = toCollection(json);
  }
  const usable = collection.features.filter((f) => f.geometry && f.geometry.type !== 'Point');
  if (!usable.length) throw new Error('The file has no polygons or lines.');
  collection = { type: 'FeatureCollection', features: usable };

  const original = JSON.stringify(collection);
  let simplified = false;
  let out = collection;
  if (original.length > 20_000) {
    out = turfSimplify(collection, { tolerance: SIMPLIFY_TOLERANCE, highQuality: false, mutate: false });
    simplified = true;
  }
  const outText = JSON.stringify(out);
  if (outText.length > MAX_GEOMETRY_BYTES) {
    throw new Error(
      `This geometry is too detailed to store in the browser (${Math.round(outText.length / 1024)} KB after simplification; limit ${MAX_GEOMETRY_BYTES / 1024} KB). Simplify it in QGIS/ArcGIS first.`
    );
  }
  const polygons = { ...out, features: out.features.filter((f) => /Polygon/.test(f.geometry.type)) };
  const lines = { ...out, features: out.features.filter((f) => /LineString/.test(f.geometry.type)) };
  return {
    collection: out,
    text: outText,
    areaHectares: polygons.features.length ? Math.round((turfArea(polygons) / 10_000) * 1000) / 1000 : 0,
    lengthKm: lines.features.length ? Math.round(turfLength(lines, { units: 'kilometers' }) * 1000) / 1000 : 0,
    featureCount: out.features.length,
    simplified,
  };
}

export function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsText(file);
  });
}

export function safeParseCollection(text: string | undefined): FeatureCollection | null {
  if (!text) return null;
  try {
    return toCollection(JSON.parse(text));
  } catch {
    return null;
  }
}
