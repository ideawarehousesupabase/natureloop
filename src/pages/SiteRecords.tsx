import React, { useMemo, useState } from 'react';
import { Archive, Bird, Edit3, FileUp, History, MapPin, Plus, Search } from 'lucide-react';
import { CsvImportDialog } from '@/components/csv/CsvImportDialog';
import { SiteMap } from '@/components/maps/SiteMap';
import { emptySiteForm, formToInput, SiteForm, siteToForm, type SiteFormValues } from '@/components/sites/SiteForm';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Banner, EmptyState, type BannerMessage } from '@/components/ui/feedback';
import { Input, Label, Select } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { can, isStaff } from '@/services/accessControl';
import { parseSitesCsv, parseSpeciesCsv } from '@/services/csvImportService';
import { downloadText, exportFullSiteRecord, siteGeoJson } from '@/services/exportService';
import type { SiteUpdate } from '@/services/siteRepository';
import type { SiteVersionSnapshot } from '@/types/ecological';
import { formatDateTimeUK, formatDateUK, getTodayISO } from '@/utils/dateUtils';

export const SiteRecords: React.FC = () => {
  const { user } = useAuth();
  const {
    store, sites, selectedSiteId, setSelectedSiteId, selectedSite, habitats, speciesRecords, createSite, updateSite,
    importSites, importSpecies, addSpeciesRecords,
  } = useSiteContext();

  const canCreate = can(user, 'site.create');
  const canEdit = can(user, 'site.edit', selectedSite);
  const canAddSpecies = can(user, 'baseline.record', selectedSite);
  const staff = user ? isStaff(user.role) : false;

  const [searchQuery, setSearchQuery] = useState('');
  const [phaseFilter, setPhaseFilter] = useState('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [sitesCsvOpen, setSitesCsvOpen] = useState(false);
  const [speciesCsvOpen, setSpeciesCsvOpen] = useState(false);
  const [speciesOpen, setSpeciesOpen] = useState(false);
  const [versionModal, setVersionModal] = useState<SiteVersionSnapshot | null>(null);
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [species, setSpecies] = useState({ speciesName: '', scientificName: '', eventDate: getTodayISO(), count: '', lat: '', lng: '', grid: '', sensitive: false, notes: '' });

  const filteredSites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sites.filter((s) => {
      const matchesPhase = phaseFilter === 'ALL' || s.currentPhase === phaseFilter;
      const matchesQuery =
        !q || [s.siteId, s.siteName, s.location, s.regulatoryInstrument, s.clientOrganisation].some((v) => v.toLowerCase().includes(q));
      return matchesPhase && matchesQuery;
    });
  }, [sites, phaseFilter, searchQuery]);

  const report = (res: { success: boolean; message: string }) => setMessage({ kind: res.success ? 'success' : 'error', text: res.message });

  const handleCreate = async (values: SiteFormValues) => {
    const res = await createSite(formToInput(values));
    if (res.success) {
      setCreateOpen(false);
      if (res.data) setSelectedSiteId(res.data.siteId);
      report(res);
    }
    return res;
  };

  const handleEdit = async (values: SiteFormValues) => {
    if (!selectedSite) return { success: false, message: 'No site selected.' };
    const input = formToInput(values);
    const updates: SiteUpdate = {
      ...input,
      regulatoryReferences: (values.regulatoryReferencesText ?? '').split(',').map((r) => r.trim()).filter(Boolean),
      targetSpecies: input.targetSpecies?.trim() || undefined,
      lpaName: input.lpaName?.trim() || undefined,
      gridReference: input.gridReference?.trim() || undefined,
    };
    delete (updates as Record<string, unknown>).regulatoryReferencesText;
    delete (updates as Record<string, unknown>).existingHabitatTypes;
    const res = await updateSite(selectedSite.siteId, updates, values.reason);
    if (res.success) {
      setEditOpen(false);
      report(res);
    }
    return res;
  };

  const siteHabitats = selectedSite ? habitats.filter((h) => h.siteId === selectedSite.siteId) : [];
  const siteSpecies = selectedSite ? speciesRecords.filter((r) => r.siteId === selectedSite.siteId) : [];
  const totalAreaHa = siteHabitats.filter((h) => h.unit === 'hectares').reduce((sum, h) => sum + h.measurementValue, 0);
  const totalLinearKm = siteHabitats.filter((h) => h.unit === 'km').reduce((sum, h) => sum + h.measurementValue, 0);

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Core Innovation A – Persistent GIS-Based Site Records</CardTitle>
            <CardDescription>
              Every baseline survey, feasibility study, monitoring record and report links to one persistent Site ID across the full
              30-year lifecycle.
            </CardDescription>
          </div>
          {canCreate && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setSitesCsvOpen(true)}>
                <FileUp className="h-4 w-4" /> Import CSV
              </Button>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" /> Create Site
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {sites.length === 0 ? (
            <EmptyState
              icon={MapPin}
              title="No sites yet"
              description={
                canCreate
                  ? 'Create your first site record, or import several at once from a CSV file.'
                  : 'You have not been given access to any site yet. Ask a NatureLoop Ecologist to add you.'
              }
              action={canCreate ? <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> Create Site</Button> : undefined}
            />
          ) : (
            <>
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#64748B]" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by Site ID, name, location, client or instrument..."
                    className="pl-9"
                    aria-label="Search sites"
                  />
                </div>
                <div className="w-full sm:w-64">
                  <Select value={phaseFilter} onChange={(e) => setPhaseFilter(e.target.value)} aria-label="Filter by phase">
                    <option value="ALL">All Project Phases</option>
                    <option value="Phase A – Feasibility">Phase A – Feasibility</option>
                    <option value="Phase B – Monitoring and Compliance">Phase B – Monitoring and Compliance</option>
                  </Select>
                </div>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Site ID</TableHead>
                    <TableHead>Site Name</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Area</TableHead>
                    <TableHead>Client</TableHead>
                    <TableHead>Current Phase</TableHead>
                    <TableHead>Latest Update</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredSites.map((site) => {
                    const isSelected = site.siteId === selectedSiteId;
                    return (
                      <TableRow key={site.siteId} className={isSelected ? 'bg-[#E8F3E9]/60' : undefined}>
                        <TableCell className="font-semibold text-[#245C42]">{site.siteId}</TableCell>
                        <TableCell className="font-medium">{site.siteName}</TableCell>
                        <TableCell>{site.location}</TableCell>
                        <TableCell>{site.areaHectares} ha</TableCell>
                        <TableCell className="text-xs">
                          {site.clientOrganisation}
                          <div className="text-[#64748B]">{site.clientType}</div>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={site.currentPhase} />
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B]">{formatDateUK(site.latestUpdate)}</TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant={isSelected ? 'default' : 'outline'} onClick={() => setSelectedSiteId(site.siteId)}>
                            {isSelected ? 'Selected' : 'View Site'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {filteredSites.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center text-sm text-[#64748B]">
                        No sites match your search.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </>
          )}
        </CardContent>
      </Card>

      {selectedSite && (
        <Card>
          <CardHeader className="flex flex-col gap-3 border-b border-[#E2E8E3] sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-[#245C42] px-2.5 py-0.5 text-xs font-semibold text-white">{selectedSite.siteId}</span>
                <CardTitle className="text-xl">{selectedSite.siteName}</CardTitle>
                <StatusBadge status={selectedSite.currentPhase} />
                <span className="rounded bg-[#E8F3E9] px-2 py-0.5 text-xs font-medium text-[#173C2B]">Record {selectedSite.currentVersion}</span>
              </div>
              <CardDescription className="mt-1">
                {selectedSite.location} &bull; {selectedSite.areaHectares} ha ({selectedSite.areaSource === 'boundary' ? 'from mapped boundary' : 'entered'}) &bull;
                Start {formatDateUK(selectedSite.projectStartDate)}
                {selectedSite.gridReference && <> &bull; {selectedSite.gridReference}</>}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => downloadText(`${selectedSite.siteId}.geojson`, siteGeoJson(selectedSite, siteHabitats), 'application/geo+json')}>
                <MapPin className="h-4 w-4" /> GeoJSON
              </Button>
              <Button variant="outline" size="sm" onClick={() => void exportFullSiteRecord(store, selectedSite)}>
                <Archive className="h-4 w-4" /> Export full site record
              </Button>
              {canEdit && (
                <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                  <Edit3 className="h-4 w-4" /> Edit Site Details
                </Button>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-6 pt-5">
            <div className="grid grid-cols-1 gap-4 text-sm md:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1 rounded-md border border-[#E2E8E3] bg-[#F7F9F6] p-3.5">
                <div className="text-xs font-semibold uppercase text-[#64748B]">Client &amp; Governance</div>
                <div className="font-medium text-[#173C2B]">{selectedSite.clientOrganisation}</div>
                <div className="text-xs text-[#64748B]">Client type: {selectedSite.clientType}</div>
                <div className="text-xs text-[#64748B]">LPA: {selectedSite.lpaName ?? 'Not recorded'}</div>
                <div className="text-xs text-[#64748B]">Monitoring term: {selectedSite.monitoringTermYears} years</div>
              </div>
              <div className="space-y-1 rounded-md border border-[#E2E8E3] bg-[#F7F9F6] p-3.5">
                <div className="text-xs font-semibold uppercase text-[#64748B]">Regulatory Instruments</div>
                <div className="font-medium text-[#173C2B]">{selectedSite.regulatoryInstrument}</div>
                <div className="text-xs text-[#64748B]">Refs: {selectedSite.regulatoryReferences.join(', ') || 'None yet'}</div>
                {selectedSite.targetSpecies && <div className="text-xs font-medium text-[#245C42]">Target species: {selectedSite.targetSpecies}</div>}
              </div>
              <div className="space-y-1.5 rounded-md border border-[#E2E8E3] bg-[#F7F9F6] p-3.5">
                <div className="text-xs font-semibold uppercase text-[#64748B]">Lifecycle Gates</div>
                {(
                  [
                    ['Baseline survey', selectedSite.baselineSurveyStatus],
                    ['Feasibility', selectedSite.feasibilityStatus],
                    ['Regulatory pathway', selectedSite.regulatoryPathwayReviewed ? 'Reviewed' : 'Pending'],
                    ['Monitoring', selectedSite.monitoringStatus],
                  ] as const
                ).map(([label, status]) => (
                  <div key={label} className="flex items-center justify-between text-xs">
                    <span>{label}:</span>
                    <StatusBadge status={status} />
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
              <div className="rounded-md border border-[#E2E8E3] p-4">
                <div className="text-xs font-semibold uppercase text-[#64748B]">Project Objective</div>
                <p className="mt-1">{selectedSite.projectObjective}</p>
              </div>
              <div className="rounded-md border border-[#E2E8E3] p-4">
                <div className="text-xs font-semibold uppercase text-[#64748B]">Access Constraints</div>
                <p className="mt-1">{selectedSite.accessConstraints}</p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[#245C42]" />
                <h4 className="text-sm font-semibold text-[#173C2B]">Site Map</h4>
              </div>
              <SiteMap siteName={selectedSite.siteName} boundaryGeoJSON={selectedSite.boundaryGeoJSON} parcels={siteHabitats} species={siteSpecies} showSensitiveExact={staff} />
            </div>

            <div className="rounded-md border border-[#E2E8E3] p-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-[#173C2B]">Habitat Parcels</h4>
                <div className="text-xs text-[#64748B]">
                  Area: <strong>{Math.round(totalAreaHa * 100) / 100} ha</strong>
                  {totalLinearKm > 0 && <> &bull; Linear: <strong>{Math.round(totalLinearKm * 100) / 100} km</strong></>}
                </div>
              </div>
              {siteHabitats.length ? (
                <Table className="mt-2">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Parcel</TableHead>
                      <TableHead>Measure</TableHead>
                      <TableHead>Distinctiveness</TableHead>
                      <TableHead>Year 0</TableHead>
                      <TableHead>Current</TableHead>
                      <TableHead className="text-right">Baseline units</TableHead>
                      <TableHead className="text-right">Current units</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {siteHabitats.map((h) => (
                      <TableRow key={h.id}>
                        <TableCell className="text-xs font-medium">{h.parcelCode}</TableCell>
                        <TableCell className="text-xs">{h.measurementValue} {h.unit}</TableCell>
                        <TableCell className="text-xs">{h.distinctiveness}</TableCell>
                        <TableCell><StatusBadge status={h.baselineCondition} /></TableCell>
                        <TableCell><StatusBadge status={h.currentCondition} /></TableCell>
                        <TableCell className="text-right text-xs">{h.baselineUnits}</TableCell>
                        <TableCell className="text-right text-xs font-semibold">{h.currentUnits}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="mt-2 text-xs text-[#64748B]">No parcels yet — record the baseline survey to create them.</p>
              )}
            </div>

            <div className="rounded-md border border-[#E2E8E3] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-2 text-sm font-semibold text-[#173C2B]">
                  <Bird className="h-4 w-4 text-[#245C42]" /> Species Records
                </h4>
                {canAddSpecies && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setSpeciesCsvOpen(true)}>
                      <FileUp className="h-3.5 w-3.5" /> Import CSV
                    </Button>
                    <Button size="sm" onClick={() => setSpeciesOpen(true)}>
                      <Plus className="h-3.5 w-3.5" /> Add record
                    </Button>
                  </div>
                )}
              </div>
              {siteSpecies.length ? (
                <Table className="mt-2">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Species</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Count</TableHead>
                      <TableHead>Location</TableHead>
                      <TableHead>Recorder</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {siteSpecies.map((r) => (
                      <TableRow key={r.recordId}>
                        <TableCell className="text-xs">
                          <span className="font-medium">{r.speciesName}</span> <i className="text-[#64748B]">{r.scientificName}</i>
                          {r.isSensitive && <span className="ml-1 rounded bg-red-50 px-1.5 text-[10px] text-red-800">sensitive</span>}
                        </TableCell>
                        <TableCell className="text-xs">{formatDateUK(r.eventDate)}</TableCell>
                        <TableCell className="text-xs">{r.occurrenceStatus}</TableCell>
                        <TableCell className="text-xs">{r.individualCount ?? '—'}</TableCell>
                        <TableCell className="text-xs">
                          {r.isSensitive && !staff ? `${r.gridReference ?? 'Withheld'} (1 km)` : r.gridReference ?? (r.latitude ? `${r.latitude}, ${r.longitude}` : '—')}
                        </TableCell>
                        <TableCell className="text-xs">{r.recordedBy}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="mt-2 text-xs text-[#64748B]">No species records yet.</p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#245C42]" />
                <h4 className="text-sm font-semibold text-[#173C2B]">Site Record Version History</h4>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Version</TableHead>
                    <TableHead>Recorded At</TableHead>
                    <TableHead>Author</TableHead>
                    <TableHead>Phase</TableHead>
                    <TableHead>Change Summary</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...selectedSite.versions].reverse().map((v) => (
                    <TableRow key={`${selectedSite.siteId}-${v.versionNumber}`}>
                      <TableCell className="font-semibold text-[#245C42]">{v.versionNumber}</TableCell>
                      <TableCell className="text-xs text-[#64748B]">{formatDateTimeUK(v.recordedAt)}</TableCell>
                      <TableCell className="text-xs">{v.recordedBy} ({v.recordedRole})</TableCell>
                      <TableCell><StatusBadge status={v.phase} /></TableCell>
                      <TableCell className="text-xs">
                        {v.changeSummary}
                        {v.reason && <div className="text-[#64748B]">Reason: {v.reason}</div>}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => setVersionModal(v)}>
                          View
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Persistent Site Record" description="New sites start in Phase A – Feasibility with a unique Site ID." maxWidthClass="max-w-3xl">
        <SiteForm initial={emptySiteForm()} mode="create" onSubmit={handleCreate} onCancel={() => setCreateOpen(false)} />
      </Dialog>

      {selectedSite && (
        <Dialog open={editOpen} onClose={() => setEditOpen(false)} title={`Edit ${selectedSite.siteId}`} description="Saving creates a new version; the previous one is preserved." maxWidthClass="max-w-3xl">
          <SiteForm key={selectedSite.currentVersion} initial={siteToForm(selectedSite)} mode="edit" onSubmit={handleEdit} onCancel={() => setEditOpen(false)} />
        </Dialog>
      )}

      <CsvImportDialog
        open={sitesCsvOpen}
        onClose={() => setSitesCsvOpen(false)}
        template="sites"
        parse={parseSitesCsv}
        onCommit={async (rows, meta) => {
          const res = await importSites(rows, meta);
          report(res);
          return res;
        }}
      />

      {selectedSite && (
        <CsvImportDialog
          open={speciesCsvOpen}
          onClose={() => setSpeciesCsvOpen(false)}
          template="species_records"
          parse={parseSpeciesCsv}
          onCommit={async (rows, meta) => {
            const res = await importSpecies(selectedSite.siteId, rows, meta);
            report(res);
            return res;
          }}
        />
      )}

      <Dialog open={speciesOpen} onClose={() => setSpeciesOpen(false)} title="Add species record" maxWidthClass="max-w-xl">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!selectedSite) return;
            const lat = species.lat ? Number(species.lat) : undefined;
            const lng = species.lng ? Number(species.lng) : undefined;
            const res = await addSpeciesRecords(selectedSite.siteId, [
              {
                speciesName: species.speciesName.trim(),
                scientificName: species.scientificName.trim(),
                eventDate: species.eventDate,
                occurrenceStatus: 'present',
                individualCount: species.count ? Number(species.count) : undefined,
                recordedBy: user?.fullName ?? '',
                gridReference: species.grid.trim() || undefined,
                latitude: Number.isFinite(lat) ? lat : undefined,
                longitude: Number.isFinite(lng) ? lng : undefined,
                isSensitive: species.sensitive,
                notes: species.notes.trim() || undefined,
              },
            ]);
            report(res);
            if (res.success) {
              setSpeciesOpen(false);
              setSpecies({ speciesName: '', scientificName: '', eventDate: getTodayISO(), count: '', lat: '', lng: '', grid: '', sensitive: false, notes: '' });
            }
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="sp-name">Common name *</Label>
              <Input id="sp-name" required value={species.speciesName} onChange={(e) => setSpecies((s) => ({ ...s, speciesName: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-sci">Scientific name</Label>
              <Input id="sp-sci" value={species.scientificName} onChange={(e) => setSpecies((s) => ({ ...s, scientificName: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-date">Date *</Label>
              <Input id="sp-date" type="date" required max={getTodayISO()} value={species.eventDate} onChange={(e) => setSpecies((s) => ({ ...s, eventDate: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-count">Count</Label>
              <Input id="sp-count" type="number" min="0" value={species.count} onChange={(e) => setSpecies((s) => ({ ...s, count: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-lat">Latitude</Label>
              <Input id="sp-lat" type="number" step="0.00001" value={species.lat} onChange={(e) => setSpecies((s) => ({ ...s, lat: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sp-lng">Longitude</Label>
              <Input id="sp-lng" type="number" step="0.00001" value={species.lng} onChange={(e) => setSpecies((s) => ({ ...s, lng: e.target.value }))} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sp-grid">OS grid reference</Label>
            <Input id="sp-grid" value={species.grid} onChange={(e) => setSpecies((s) => ({ ...s, grid: e.target.value }))} />
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={species.sensitive} onChange={(e) => setSpecies((s) => ({ ...s, sensitive: e.target.checked }))} />
            Sensitive species (e.g. badger sett, bat roost) — hide exact location from clients and LPA
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="sp-notes">Notes</Label>
            <Input id="sp-notes" value={species.notes} onChange={(e) => setSpecies((s) => ({ ...s, notes: e.target.value }))} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSpeciesOpen(false)}>Cancel</Button>
            <Button type="submit">Save record</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={Boolean(versionModal)} onClose={() => setVersionModal(null)} title={`Version ${versionModal?.versionNumber ?? ''}`} description="Read-only historical snapshot.">
        {versionModal && (
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            {(
              [
                ['Recorded', formatDateTimeUK(versionModal.recordedAt)],
                ['By', `${versionModal.recordedBy} (${versionModal.recordedRole})`],
                ['Phase', versionModal.phase],
                ['Area', `${versionModal.areaHectares} ha`],
                ['Instrument', versionModal.regulatoryInstrument],
                ['Reason', versionModal.reason ?? '—'],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs font-semibold uppercase text-[#64748B]">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase text-[#64748B]">Change summary</dt>
              <dd>{versionModal.changeSummary}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase text-[#64748B]">Habitats at this version</dt>
              <dd className="text-xs">{versionModal.habitatSummary}</dd>
            </div>
          </dl>
        )}
      </Dialog>
    </div>
  );
};
