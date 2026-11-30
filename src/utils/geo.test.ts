import { describe, expect, it } from 'vitest';
import { parseGeometryText, safeParseCollection } from './geo';

// ~100 m × ~100 m square near Exeter ≈ 1 ha
const square = {
  type: 'Feature',
  properties: {},
  geometry: {
    type: 'Polygon',
    coordinates: [[[-3.5339, 50.7184], [-3.53248, 50.7184], [-3.53248, 50.7193], [-3.5339, 50.7193], [-3.5339, 50.7184]]],
  },
};

describe('geo', () => {
  it('measures a GeoJSON polygon in hectares', () => {
    const g = parseGeometryText(JSON.stringify(square), 'boundary.geojson');
    expect(g.areaHectares).toBeGreaterThan(0.9);
    expect(g.areaHectares).toBeLessThan(1.1);
    expect(g.featureCount).toBe(1);
  });

  it('measures a line in km', () => {
    const line = { type: 'LineString', coordinates: [[-3.5339, 50.7184], [-3.5339, 50.7274]] };
    const g = parseGeometryText(JSON.stringify(line));
    expect(g.lengthKm).toBeGreaterThan(0.95);
    expect(g.lengthKm).toBeLessThan(1.05);
  });

  it('reads KML polygons', () => {
    const coords = square.geometry.coordinates[0].map(([x, y]) => `${x},${y},0`).join(' ');
    const kml = `<?xml version="1.0"?><kml><Document><Placemark><name>Site</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`;
    expect(parseGeometryText(kml, 'site.kml').areaHectares).toBeGreaterThan(0.9);
  });

  it('rejects files that are not geometry', () => {
    expect(() => parseGeometryText('not json')).toThrow(/not valid/);
    expect(() => parseGeometryText(JSON.stringify({ type: 'Point', coordinates: [0, 0] }))).toThrow(/no polygons or lines/);
  });

  it('safeParseCollection returns null for bad input', () => {
    expect(safeParseCollection('{')).toBeNull();
    expect(safeParseCollection(undefined)).toBeNull();
  });
});
