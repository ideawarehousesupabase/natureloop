import React, { useMemo } from 'react';
import { GeoJSON, MapContainer, TileLayer, Rectangle, Tooltip, CircleMarker } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Feature, FeatureCollection } from 'geojson';
import type { HabitatCategory, HabitatParcel, SpeciesRecord } from '@/types/ecological';
import { safeParseCollection } from '@/utils/geo';
import { StatusBadge } from '@/components/ui/StatusBadge';

export const CATEGORY_COLOURS: Record<HabitatCategory, string> = {
  Grassland: '#A3B86C',
  Woodland: '#2F6B3F',
  Hedgerow: '#6B8E23',
  Watercourse: '#2B7BB9',
  Wetland: '#5FA8A0',
  'Other Habitat': '#B08D57',
};

interface SiteMapProps {
  siteName: string;
  boundaryGeoJSON?: string;
  parcels: HabitatParcel[];
  species?: SpeciesRecord[];
  /** Staff see exact sensitive locations; others see a 1 km square. */
  showSensitiveExact: boolean;
}

/** Parses an OS-style grid square ("SX1234") or lat/lng into a Leaflet bounds/point. */
function speciesPoint(r: SpeciesRecord): [number, number] | null {
  if (typeof r.latitude === 'number' && typeof r.longitude === 'number') return [r.latitude, r.longitude];
  return null;
}

function kmSquare(lat: number, lng: number): L.LatLngBoundsExpression {
  // Snap to a ~1 km cell so the exact position cannot be read off the map.
  const dLat = 1 / 111;
  const dLng = 1 / (111 * Math.cos((lat * Math.PI) / 180));
  const sLat = Math.floor(lat / dLat) * dLat;
  const sLng = Math.floor(lng / dLng) * dLng;
  return [
    [sLat, sLng],
    [sLat + dLat, sLng + dLng],
  ];
}

export const SiteMap: React.FC<SiteMapProps> = ({ siteName, boundaryGeoJSON, parcels, species = [], showSensitiveExact }) => {
  const boundary = useMemo(() => safeParseCollection(boundaryGeoJSON), [boundaryGeoJSON]);
  const parcelLayers = useMemo(
    () =>
      parcels
        .map((p) => ({ parcel: p, fc: safeParseCollection(p.geometryGeoJSON) }))
        .filter((x): x is { parcel: HabitatParcel; fc: FeatureCollection } => Boolean(x.fc)),
    [parcels]
  );

  const bounds = useMemo(() => {
    const layers: Feature[] = [...(boundary?.features ?? []), ...parcelLayers.flatMap((p) => p.fc.features)];
    if (!layers.length) return null;
    const b = L.geoJSON({ type: 'FeatureCollection', features: layers } as FeatureCollection).getBounds();
    return b.isValid() ? b : null;
  }, [boundary, parcelLayers]);

  const points = species.map((r) => ({ r, pt: speciesPoint(r) })).filter((x) => x.pt);

  if (!bounds) {
    return (
      <div className="rounded-md border border-dashed border-[#E2E8E3] bg-[#F7F9F6] p-6 text-center text-sm text-[#64748B]">
        No mapped boundary or parcel geometry yet for {siteName}. Upload a site boundary (GeoJSON or KML) to see it on the map.
        Parcels without geometry are listed in the habitat table.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="h-96 w-full overflow-hidden rounded-md border border-[#E2E8E3]">
        <MapContainer bounds={bounds} boundsOptions={{ padding: [20, 20] }} scrollWheelZoom={false} className="h-full w-full">
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {boundary && (
            <GeoJSON key={boundaryGeoJSON} data={boundary} style={{ color: '#173C2B', weight: 3, fillOpacity: 0.03, dashArray: '6 4' }} />
          )}
          {parcelLayers.map(({ parcel, fc }) => (
            <GeoJSON
              key={`${parcel.id}-${parcel.currentCondition}`}
              data={fc}
              style={{
                color: CATEGORY_COLOURS[parcel.habitatType],
                weight: parcel.module === 'area' ? 1.5 : 4,
                fillColor: CATEGORY_COLOURS[parcel.habitatType],
                fillOpacity: 0.45,
              }}
              onEachFeature={(_, layer) =>
                layer.bindTooltip(`${parcel.parcelCode} — ${parcel.currentCondition} (${parcel.currentUnits} units)`)
              }
            />
          ))}
          {points.map(({ r, pt }) =>
            r.isSensitive && !showSensitiveExact ? (
              <Rectangle key={r.recordId} bounds={kmSquare(pt![0], pt![1])} pathOptions={{ color: '#B91C1C', weight: 1, fillOpacity: 0.15 }}>
                <Tooltip>{r.speciesName} (sensitive — shown to 1 km)</Tooltip>
              </Rectangle>
            ) : (
              <CircleMarker key={r.recordId} center={pt!} radius={6} pathOptions={{ color: '#7C2D12', fillColor: '#F59E0B', fillOpacity: 0.9 }}>
                <Tooltip>
                  {r.speciesName} — {r.eventDate}
                </Tooltip>
              </CircleMarker>
            )
          )}
        </MapContainer>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
        <span className="font-semibold text-[#173C2B]">Legend:</span>
        {(Object.keys(CATEGORY_COLOURS) as HabitatCategory[]).map((c) => (
          <span key={c} className="flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: CATEGORY_COLOURS[c] }} />
            {c}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#173C2B]" /> Site boundary
        </span>
        {parcels.length > 0 && (
          <span className="flex items-center gap-1">
            Condition shown on hover <StatusBadge status="Good" className="py-0 text-[10px]" />
          </span>
        )}
      </div>
    </div>
  );
};
