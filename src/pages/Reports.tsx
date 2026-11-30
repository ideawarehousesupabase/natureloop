import React, { useState } from 'react';
import { Archive, Download, FileBarChart2, FileSpreadsheet, Eye, MapPin, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Banner, EmptyState, NoSiteSelected, type BannerMessage } from '@/components/ui/feedback';
import { Input, Label, Select } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { can } from '@/services/accessControl';
import { downloadReportHtml, downloadText, elmCsv, exportDefraXlsx, exportFullSiteRecord, printReport, siteGeoJson, speciesCsv } from '@/services/exportService';
import type { GeneratedReport, ReportType } from '@/types/ecological';
import { formatDateTimeUK } from '@/utils/dateUtils';

const REPORT_TYPES: { type: ReportType; help: string }[] = [
  { type: 'LPA Annual Monitoring Report', help: 'Observed vs Year 0 vs target, trajectory and obligations — for the planning authority.' },
  { type: 'Defra Biodiversity Metric-Aligned Report', help: 'Headline units, parcel-level metric detail and trading rules.' },
  { type: 'Feasibility Report', help: 'Engine assessment, reasons, metric and regulatory roadmap.' },
  { type: 'ELM-Aligned Report', help: 'Parcel actions and condition change for ELM / SFI evidence.' },
  { type: 'Natural England-Aligned Report', help: 'Species records (sensitive locations generalised) and licensing.' },
];

export const Reports: React.FC = () => {
  const { user } = useAuth();
  const { store, selectedSite, reports, monitoringSurveys, metricRuns, habitats, speciesRecords, generateReport } = useSiteContext();
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [type, setType] = useState<ReportType>('LPA Annual Monitoring Report');
  const [period, setPeriod] = useState(String(new Date().getFullYear()));
  const [surveyId, setSurveyId] = useState('');
  const [viewing, setViewing] = useState<GeneratedReport | null>(null);
  const [busy, setBusy] = useState(false);

  if (!selectedSite) return <NoSiteSelected canCreate={can(user, 'site.create')} />;
  const canGenerate = can(user, 'report.generate', selectedSite);
  const siteReports = reports.filter((r) => r.siteId === selectedSite.siteId);
  const surveys = monitoringSurveys.filter((m) => m.siteId === selectedSite.siteId);
  const baselineRun = metricRuns.find((m) => m.siteId === selectedSite.siteId && m.kind === 'baseline');
  const parcels = habitats.filter((h) => h.siteId === selectedSite.siteId);
  const species = speciesRecords.filter((s) => s.siteId === selectedSite.siteId);

  const generate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await generateReport(selectedSite.siteId, type, period, surveyId || undefined);
    setBusy(false);
    setMessage({ kind: res.success ? 'success' : 'error', text: res.message });
    if (res.success && res.data) setViewing(res.data);
  };

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />

      <Card>
        <CardHeader>
          <CardTitle>Core Innovation D – Multi-Standard Compliance Reports</CardTitle>
          <CardDescription>Every report and export is generated from the same site record, so the numbers always agree.</CardDescription>
        </CardHeader>
        <CardContent>
          {canGenerate ? (
            <form className="grid grid-cols-1 gap-3 md:grid-cols-4 md:items-end" onSubmit={generate}>
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="rp-type">Report type</Label>
                <Select id="rp-type" value={type} onChange={(e) => setType(e.target.value as ReportType)}>
                  {REPORT_TYPES.map((r) => <option key={r.type} value={r.type}>{r.type}</option>)}
                </Select>
                <p className="text-[11px] text-[#64748B]">{REPORT_TYPES.find((r) => r.type === type)?.help}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rp-period">Reporting period</Label>
                <Input id="rp-period" value={period} onChange={(e) => setPeriod(e.target.value)} />
              </div>
              {type === 'LPA Annual Monitoring Report' && (
                <div className="space-y-1.5">
                  <Label htmlFor="rp-survey">Monitoring survey</Label>
                  <Select id="rp-survey" value={surveyId} onChange={(e) => setSurveyId(e.target.value)}>
                    <option value="">Latest</option>
                    {surveys.map((s) => <option key={s.surveyId} value={s.surveyId}>Year {s.monitoringYear} ({s.surveyDate})</option>)}
                  </Select>
                </div>
              )}
              <div className="md:col-span-4">
                <Button type="submit" disabled={busy}>
                  <FileBarChart2 className="h-4 w-4" /> {busy ? 'Generating…' : 'Generate report'}
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-[#64748B]">Your role can view reports but not generate them.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Data exports</CardTitle>
          <CardDescription>Open formats for authorities, other tools and your own records.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!baselineRun}
            title={baselineRun ? undefined : 'Record the baseline survey first'}
            onClick={async () => {
              if (!baselineRun) return;
              try {
                await exportDefraXlsx(selectedSite, baselineRun, parcels);
              } catch (e) {
                setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Export failed.' });
              }
            }}
          >
            <FileSpreadsheet className="h-4 w-4" /> Defra metric-aligned XLSX
          </Button>
          <Button variant="outline" disabled={!parcels.length} onClick={() => downloadText(`${selectedSite.siteId}-elm-parcels.csv`, elmCsv(parcels), 'text/csv')}>
            <FileSpreadsheet className="h-4 w-4" /> ELM-aligned parcels CSV
          </Button>
          <Button variant="outline" disabled={!species.length} onClick={() => downloadText(`${selectedSite.siteId}-species-darwin-core.csv`, speciesCsv(selectedSite, species), 'text/csv')}>
            <FileSpreadsheet className="h-4 w-4" /> Natural England species CSV
          </Button>
          <Button variant="outline" onClick={() => downloadText(`${selectedSite.siteId}.geojson`, siteGeoJson(selectedSite, parcels), 'application/geo+json')}>
            <MapPin className="h-4 w-4" /> GeoJSON
          </Button>
          <Button variant="outline" onClick={() => void exportFullSiteRecord(store, selectedSite)}>
            <Archive className="h-4 w-4" /> Full site record (ZIP)
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Generated reports</CardTitle>
        </CardHeader>
        <CardContent>
          {siteReports.length === 0 ? (
            <EmptyState icon={FileBarChart2} title="No reports yet" description="Generated reports are kept here with the site record version they were made from." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Report</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead>Record version</TableHead>
                  <TableHead>Generated</TableHead>
                  <TableHead>Summary</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {siteReports.map((r) => (
                  <TableRow key={r.reportId}>
                    <TableCell className="text-xs"><div className="font-medium">{r.reportType}</div><div className="text-[#64748B]">{r.reportId}</div></TableCell>
                    <TableCell className="text-xs">{r.reportingPeriod}</TableCell>
                    <TableCell className="text-xs">{r.siteVersion}</TableCell>
                    <TableCell className="text-xs">{formatDateTimeUK(r.generatedAt)}<div className="text-[#64748B]">{r.generatedBy}</div></TableCell>
                    <TableCell className="max-w-xs text-xs">{r.summaryText}</TableCell>
                    <TableCell className="space-x-1 whitespace-nowrap text-right">
                      <Button size="sm" variant="outline" onClick={() => setViewing(r)} aria-label="View report"><Eye className="h-3.5 w-3.5" /></Button>
                      <Button size="sm" variant="outline" onClick={() => printReport(r)} aria-label="Print or save as PDF"><Printer className="h-3.5 w-3.5" /></Button>
                      <Button size="sm" variant="outline" onClick={() => downloadReportHtml(r)} aria-label="Download HTML"><Download className="h-3.5 w-3.5" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing?.title ?? ''} maxWidthClass="max-w-5xl">
        {viewing && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <Button size="sm" onClick={() => printReport(viewing)}><Printer className="h-4 w-4" /> Print / save as PDF</Button>
              <Button size="sm" variant="outline" onClick={() => downloadReportHtml(viewing)}><Download className="h-4 w-4" /> Download HTML</Button>
            </div>
            <iframe title={viewing.title} srcDoc={viewing.htmlContent} sandbox="allow-modals" className="h-[70vh] w-full rounded-md border border-[#E2E8E3] bg-white" />
          </div>
        )}
      </Dialog>
    </div>
  );
};
