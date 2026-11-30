import React, { useState } from 'react';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Banner, type BannerMessage } from '@/components/ui/feedback';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { CONFLICT_FACTORS, UK_REGIONS } from '@/engines/feasibility/habitatSuitabilityEngine';
import type { SiteInput } from '@/services/siteRepository';
import { CLIENT_TYPES, type ClientType, type SiteRecord, type SpatialRisk } from '@/types/ecological';
import { getTodayISO } from '@/utils/dateUtils';
import { parseGeometryText, readFileText } from '@/utils/geo';

type Tri = '' | 'yes' | 'no';
const toTri = (b: boolean | undefined): Tri => (b === undefined ? '' : b ? 'yes' : 'no');
const fromTri = (t: Tri): boolean | undefined => (t === '' ? undefined : t === 'yes');

export interface SiteFormValues {
  siteName: string;
  location: string;
  areaHectares: string;
  areaSource: 'boundary' | 'entered';
  boundaryGeoJSON?: string;
  clientOrganisation: string;
  clientType: ClientType;
  projectObjective: string;
  accessConstraints: string;
  regulatoryReferencesText: string;
  projectStartDate: string;
  targetSpecies: string;
  lpaName: string;
  region: string;
  gridReference: string;
  isDevelopment: Tri;
  deliversOffSiteUnits: Tri;
  elmParticipant: Tri;
  offSiteSpatialRisk: '' | SpatialRisk;
  nearestPopulationKm: string;
  conflictsAssessed: boolean;
  conflictFactors: string[];
  reason: string;
}

export function emptySiteForm(): SiteFormValues {
  return {
    siteName: '', location: '', areaHectares: '', areaSource: 'entered', clientOrganisation: '', clientType: 'Habitat Bank Operator',
    projectObjective: '', accessConstraints: '', regulatoryReferencesText: '', projectStartDate: getTodayISO(), targetSpecies: '',
    lpaName: '', region: '', gridReference: '', isDevelopment: '', deliversOffSiteUnits: '', elmParticipant: '', offSiteSpatialRisk: '',
    nearestPopulationKm: '', conflictsAssessed: false, conflictFactors: [], reason: '',
  };
}

export function siteToForm(s: SiteRecord): SiteFormValues {
  return {
    siteName: s.siteName, location: s.location, areaHectares: String(s.areaHectares), areaSource: s.areaSource ?? 'entered',
    boundaryGeoJSON: s.boundaryGeoJSON, clientOrganisation: s.clientOrganisation, clientType: s.clientType, projectObjective: s.projectObjective,
    accessConstraints: s.accessConstraints, regulatoryReferencesText: s.regulatoryReferences.join(', '), projectStartDate: s.projectStartDate,
    targetSpecies: s.targetSpecies ?? '', lpaName: s.lpaName ?? '', region: s.region ?? '', gridReference: s.gridReference ?? '',
    isDevelopment: toTri(s.isDevelopment), deliversOffSiteUnits: toTri(s.deliversOffSiteUnits), elmParticipant: toTri(s.elmParticipant),
    offSiteSpatialRisk: s.offSiteSpatialRisk ?? '', nearestPopulationKm: s.nearestPopulationKm === undefined ? '' : String(s.nearestPopulationKm),
    conflictsAssessed: s.conflictFactors !== undefined, conflictFactors: s.conflictFactors ?? [], reason: '',
  };
}

export function formToInput(f: SiteFormValues): SiteInput {
  const km = f.nearestPopulationKm.trim() === '' ? undefined : Number(f.nearestPopulationKm);
  return {
    siteName: f.siteName, location: f.location, areaHectares: Number(f.areaHectares), areaSource: f.areaSource, boundaryGeoJSON: f.boundaryGeoJSON,
    clientOrganisation: f.clientOrganisation, clientType: f.clientType, projectObjective: f.projectObjective, accessConstraints: f.accessConstraints,
    regulatoryReferencesText: f.regulatoryReferencesText, projectStartDate: f.projectStartDate, targetSpecies: f.targetSpecies,
    lpaName: f.lpaName, region: f.region || undefined, gridReference: f.gridReference, isDevelopment: fromTri(f.isDevelopment),
    deliversOffSiteUnits: fromTri(f.deliversOffSiteUnits), elmParticipant: fromTri(f.elmParticipant),
    offSiteSpatialRisk: f.offSiteSpatialRisk || undefined, nearestPopulationKm: Number.isFinite(km) ? km : undefined,
    conflictFactors: f.conflictsAssessed ? f.conflictFactors : undefined,
  };
}

interface SiteFormProps {
  initial: SiteFormValues;
  mode: 'create' | 'edit';
  onSubmit: (values: SiteFormValues) => Promise<{ success: boolean; message: string }>;
  onCancel: () => void;
}

const TriSelect: React.FC<{ id: string; label: string; value: Tri; onChange: (v: Tri) => void; help?: string }> = ({ id, label, value, onChange, help }) => (
  <div className="space-y-1.5">
    <Label htmlFor={id}>{label}</Label>
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value as Tri)}>
      <option value="">Not known yet</option>
      <option value="yes">Yes</option>
      <option value="no">No</option>
    </Select>
    {help && <p className="text-[11px] text-[#64748B]">{help}</p>}
  </div>
);

export const SiteForm: React.FC<SiteFormProps> = ({ initial, mode, onSubmit, onCancel }) => {
  const [f, setF] = useState<SiteFormValues>(initial);
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [boundaryInfo, setBoundaryInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof SiteFormValues>(k: K, v: SiteFormValues[K]) => setF((prev) => ({ ...prev, [k]: v }));

  const onBoundary = async (file: File | undefined) => {
    if (!file) return;
    try {
      const g = parseGeometryText(await readFileText(file), file.name);
      if (!g.areaHectares) throw new Error('The boundary must contain at least one polygon.');
      setF((prev) => ({ ...prev, boundaryGeoJSON: g.text, areaHectares: String(g.areaHectares), areaSource: 'boundary' }));
      setBoundaryInfo(`${file.name}: ${g.featureCount} feature(s), ${g.areaHectares} ha${g.simplified ? ' (simplified to ~1 m to save space)' : ''}.`);
      setMessage(null);
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Boundary could not be read.' });
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'edit' && !f.reason.trim()) {
      setMessage({ kind: 'error', text: 'Please give a reason for this change — it is saved in the audit trail.' });
      return;
    }
    setBusy(true);
    const res = await onSubmit(f);
    setBusy(false);
    if (!res.success) setMessage({ kind: 'error', text: res.message });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <Banner message={message} />

      <fieldset className="space-y-4">
        <legend className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Site</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sf-name">Site name *</Label>
            <Input id="sf-name" value={f.siteName} onChange={(e) => set('siteName', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sf-location">Location *</Label>
            <Input id="sf-location" value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="Parish / town, county" required />
          </div>
        </div>
        <div className="rounded-md border border-[#E2E8E3] bg-[#F7F9F6] p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#E2E8E3] bg-white px-3 py-1.5 text-xs font-medium hover:bg-[#E8F3E9]">
              <Upload className="h-3.5 w-3.5" /> Upload boundary (GeoJSON or KML)
              <input type="file" accept=".geojson,.json,.kml,application/geo+json,application/vnd.google-earth.kml+xml" className="sr-only" onChange={(e) => void onBoundary(e.target.files?.[0])} />
            </label>
            {f.boundaryGeoJSON && (
              <button type="button" className="text-xs text-red-700 underline cursor-pointer" onClick={() => { setF((p) => ({ ...p, boundaryGeoJSON: undefined, areaSource: 'entered' })); setBoundaryInfo(''); }}>
                Remove boundary
              </button>
            )}
          </div>
          <p className="text-xs text-[#64748B]">
            {boundaryInfo || (f.boundaryGeoJSON ? 'A boundary is attached; area is calculated from it.' : 'Export the red-line boundary from QGIS/ArcGIS. The area is then calculated from it.')}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="sf-area">Area (hectares) *</Label>
              <Input id="sf-area" type="number" min="0.001" step="0.001" value={f.areaHectares} disabled={f.areaSource === 'boundary'} onChange={(e) => set('areaHectares', e.target.value)} required />
              {f.areaSource === 'boundary' && <p className="text-[11px] text-[#64748B]">Calculated from the boundary.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sf-grid">OS grid reference</Label>
              <Input id="sf-grid" value={f.gridReference} onChange={(e) => set('gridReference', e.target.value)} placeholder="e.g. SX 1234 5678" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sf-start">Project start date</Label>
              <Input id="sf-start" type="date" value={f.projectStartDate} onChange={(e) => set('projectStartDate', e.target.value)} />
            </div>
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Client and objective</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sf-client">Client organisation *</Label>
            <Input id="sf-client" value={f.clientOrganisation} onChange={(e) => set('clientOrganisation', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sf-ctype">Client type *</Label>
            <Select id="sf-ctype" value={f.clientType} onChange={(e) => set('clientType', e.target.value as ClientType)}>
              {CLIENT_TYPES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sf-objective">Project objective *</Label>
          <Textarea id="sf-objective" value={f.projectObjective} onChange={(e) => set('projectObjective', e.target.value)} required />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sf-species">Target species (optional)</Label>
            <Input id="sf-species" value={f.targetSpecies} onChange={(e) => set('targetSpecies', e.target.value)} placeholder="e.g. Water vole, Barn owl, Black-veined white" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sf-refs">Instrument references (comma-separated)</Label>
            <Input id="sf-refs" value={f.regulatoryReferencesText} onChange={(e) => set('regulatoryReferencesText', e.target.value)} placeholder="e.g. S106/2026/001" />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sf-access">Access constraints</Label>
          <Input id="sf-access" value={f.accessConstraints} onChange={(e) => set('accessConstraints', e.target.value)} />
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Scoping facts used by the assessment engines</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="sf-lpa">Local planning authority</Label>
            <Input id="sf-lpa" value={f.lpaName} onChange={(e) => set('lpaName', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sf-region">Region</Label>
            <Select id="sf-region" value={f.region} onChange={(e) => set('region', e.target.value)}>
              <option value="">Not recorded</option>
              {UK_REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sf-pop">Nearest known population (km)</Label>
            <Input id="sf-pop" type="number" min="0" step="0.1" value={f.nearestPopulationKm} onChange={(e) => set('nearestPopulationKm', e.target.value)} placeholder="For the target species" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <TriSelect id="sf-dev" label="Development that must deliver BNG?" value={f.isDevelopment} onChange={(v) => set('isDevelopment', v)} />
          <TriSelect id="sf-offsite" label="Supplies off-site BNG units?" value={f.deliversOffSiteUnits} onChange={(v) => set('deliversOffSiteUnits', v)} />
          <TriSelect id="sf-elm" label="In an ELM / SFI agreement?" value={f.elmParticipant} onChange={(v) => set('elmParticipant', v)} />
        </div>
        {f.deliversOffSiteUnits === 'yes' && (
          <div className="max-w-md space-y-1.5">
            <Label htmlFor="sf-spatial">Location relative to the developments it serves</Label>
            <Select id="sf-spatial" value={f.offSiteSpatialRisk} onChange={(e) => set('offSiteSpatialRisk', e.target.value as SiteFormValues['offSiteSpatialRisk'])}>
              <option value="">Not known yet (no spatial risk applied)</option>
              <option value="same">Same LPA or National Character Area (×1.0)</option>
              <option value="neighbouring">Neighbouring LPA / NCA (×0.75)</option>
              <option value="beyond">Further away (×0.5)</option>
            </Select>
          </div>
        )}
        <div className="rounded-md border border-[#E2E8E3] p-3">
          <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
            <input type="checkbox" checked={f.conflictsAssessed} onChange={(e) => set('conflictsAssessed', e.target.checked)} />
            Conflict factors have been assessed
          </label>
          {f.conflictsAssessed && (
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {Object.entries(CONFLICT_FACTORS).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={f.conflictFactors.includes(key)}
                    onChange={(e) =>
                      set('conflictFactors', e.target.checked ? [...f.conflictFactors, key] : f.conflictFactors.filter((x) => x !== key))
                    }
                  />
                  {label}
                </label>
              ))}
              <p className="text-[11px] text-[#64748B] sm:col-span-2">Leave all unticked if none apply.</p>
            </div>
          )}
        </div>
      </fieldset>

      {mode === 'edit' && (
        <div className="space-y-1.5">
          <Label htmlFor="sf-reason">Reason for change * (saved in the audit trail)</Label>
          <Input id="sf-reason" value={f.reason} onChange={(e) => set('reason', e.target.value)} placeholder="e.g. Boundary revised after site visit" />
        </div>
      )}

      <div className="flex justify-end gap-2 border-t border-[#E2E8E3] pt-4">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : mode === 'create' ? 'Create site record' : 'Save new version'}
        </Button>
      </div>
    </form>
  );
};
