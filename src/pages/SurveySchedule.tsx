import React, { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, CalendarPlus, CheckCircle2, FileText, FileUp, Plus } from 'lucide-react';
import { CsvImportDialog } from '@/components/csv/CsvImportDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Banner, EmptyState, EngineResultPanel, NoSiteSelected, type BannerMessage } from '@/components/ui/feedback';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { parseInstrumentText, PARSER_ENGINE_VERSION } from '@/engines/scheduler/instrumentTermParser';
import { can } from '@/services/accessControl';
import { parseInstrumentsCsv } from '@/services/csvImportService';
import { downloadIcs } from '@/services/exportService';
import { INSTRUMENT_TYPE_LABELS, type ExtractedTerm, type Instrument, type InstrumentTerms, type InstrumentType } from '@/types/ecological';
import { addDaysISO, formatDateUK, getTodayISO } from '@/utils/dateUtils';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Renders the clause text with the parser's matches highlighted. */
const Highlighted: React.FC<{ text: string; terms: ExtractedTerm[] }> = ({ text, terms }) => {
  const parts: React.ReactNode[] = [];
  let pos = 0;
  [...terms]
    .sort((a, b) => a.startIndex - b.startIndex)
    .forEach((t, i) => {
      if (t.startIndex < pos) return;
      parts.push(text.slice(pos, t.startIndex));
      parts.push(
        <mark key={i} title={`${t.field}: ${t.value} (${t.confidence} confidence)`} className="rounded bg-amber-200 px-0.5">
          {text.slice(t.startIndex, t.startIndex + t.matchedText.length)}
        </mark>
      );
      pos = t.startIndex + t.matchedText.length;
    });
  parts.push(text.slice(pos));
  return <p className="whitespace-pre-wrap rounded-md border border-[#E2E8E3] bg-white p-3 text-xs leading-relaxed">{parts}</p>;
};

interface TermsForm {
  years: string;
  termYears: string;
  reportMode: 'within' | 'by' | 'none';
  withinDays: string;
  byDay: string;
  byMonth: string;
  seasonStart: string;
  seasonEnd: string;
}

function termsToForm(t: InstrumentTerms): TermsForm {
  return {
    years: t.surveyYears.join(', '),
    termYears: String(t.termYears),
    reportMode: t.reportWithinDays ? 'within' : t.reportByDayMonth ? 'by' : 'none',
    withinDays: String(t.reportWithinDays ?? 90),
    byDay: String(t.reportByDayMonth?.day ?? 31),
    byMonth: String(t.reportByDayMonth?.month ?? 3),
    seasonStart: t.seasonStartMonth ? String(t.seasonStartMonth) : '',
    seasonEnd: t.seasonEndMonth ? String(t.seasonEndMonth) : '',
  };
}

function formToTerms(f: TermsForm): InstrumentTerms {
  return {
    surveyYears: f.years.split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0),
    termYears: Number(f.termYears) || 30,
    reportWithinDays: f.reportMode === 'within' ? Number(f.withinDays) || undefined : undefined,
    reportByDayMonth: f.reportMode === 'by' ? { day: Number(f.byDay), month: Number(f.byMonth) } : undefined,
    seasonStartMonth: f.seasonStart ? Number(f.seasonStart) : undefined,
    seasonEndMonth: f.seasonEnd ? Number(f.seasonEnd) : undefined,
  };
}

export const SurveySchedule: React.FC = () => {
  const { user } = useAuth();
  const { selectedSite, instruments, surveySchedules, addInstrument, confirmInstrumentTerms, addManualObligation, updateObligation, importInstruments } = useSiteContext();
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [confirming, setConfirming] = useState<Instrument | null>(null);
  const [termsForm, setTermsForm] = useState<TermsForm | null>(null);
  const [filter, setFilter] = useState<'all' | 'next90' | 'overdue' | 'open'>('open');
  const [inst, setInst] = useState({ type: 'S106' as InstrumentType, reference: '', authority: '', startDate: getTodayISO(), rawTermsText: '' });
  const [manual, setManual] = useState({ surveyName: '', dueDate: '', monitoringYear: '1', assignedSurveyor: '' });

  const livePreview = useMemo(() => (inst.rawTermsText.trim() ? parseInstrumentText(inst.rawTermsText) : null), [inst.rawTermsText]);

  if (!selectedSite) return <NoSiteSelected canCreate={can(user, 'site.create')} />;
  const canManageInstruments = can(user, 'instrument.manage', selectedSite);
  const canManageSchedule = can(user, 'schedule.manage', selectedSite);
  const siteInstruments = instruments.filter((i) => i.siteId === selectedSite.siteId);
  const items = surveySchedules.filter((s) => s.siteId === selectedSite.siteId);
  const today = getTodayISO();
  const in90 = addDaysISO(90);
  const visible = items.filter((s) =>
    filter === 'all' ? true : filter === 'overdue' ? s.status === 'Overdue' : filter === 'next90' ? s.status !== 'Completed' && s.dueDate <= in90 : s.status !== 'Completed'
  );
  const overdue = items.filter((s) => s.status === 'Overdue');
  const dueSoon = items.filter((s) => s.status === 'Due Soon');
  const report = (res: { success: boolean; message: string }) => setMessage({ kind: res.success ? 'success' : 'error', text: res.message });

  const openConfirm = (i: Instrument) => {
    const suggestion = i.confirmedTerms ?? parseInstrumentText(i.rawTermsText).output.suggested;
    setTermsForm(termsToForm(suggestion));
    setConfirming(i);
  };

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />

      {(overdue.length > 0 || dueSoon.length > 0) && (
        <div className={`flex items-start gap-2 rounded-md border px-4 py-3 text-sm ${overdue.length ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`} role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {overdue.length > 0 && <><strong>{overdue.length} overdue</strong> obligation(s) — missed survey windows can trigger LPA enforcement. </>}
            {dueSoon.length > 0 && <><strong>{dueSoon.length}</strong> due in the next 30 days.</>}
          </span>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Core Innovation E – Monitoring Instruments</CardTitle>
            <CardDescription>
              Paste the monitoring clause from the Section 106 agreement, conservation covenant, HMMP or licence. The rule-based reader
              suggests the terms; you confirm them; the scheduler builds the dated obligations.
            </CardDescription>
          </div>
          {canManageInstruments && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setCsvOpen(true)}><FileUp className="h-4 w-4" /> Import CSV</Button>
              <Button onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" /> Add instrument</Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {siteInstruments.length === 0 ? (
            <EmptyState icon={FileText} title="No instruments recorded" description="Add the legal instrument that sets this site's monitoring obligations." />
          ) : (
            siteInstruments.map((i) => (
              <div key={i.instrumentId} className="rounded-md border border-[#E2E8E3] p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="text-sm font-semibold text-[#173C2B]">{INSTRUMENT_TYPE_LABELS[i.type]} {i.reference}</div>
                    <div className="text-xs text-[#64748B]">{i.authority || 'Authority not recorded'} · starts {formatDateUK(i.startDate)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {i.confirmedTerms ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-800"><CheckCircle2 className="h-3.5 w-3.5" /> Confirmed by {i.termsConfirmedBy}</span>
                    ) : (
                      <StatusBadge status="Pending Review" />
                    )}
                    {canManageInstruments && (
                      <Button size="sm" variant={i.confirmedTerms ? 'outline' : 'default'} onClick={() => openConfirm(i)}>
                        {i.confirmedTerms ? 'Edit terms' : 'Check & confirm terms'}
                      </Button>
                    )}
                  </div>
                </div>
                {i.confirmedTerms && (
                  <p className="mt-2 text-xs">
                    Survey years <strong>{i.confirmedTerms.surveyYears.join(', ')}</strong> over {i.confirmedTerms.termYears} years
                    {i.confirmedTerms.reportWithinDays && <> · report {i.confirmedTerms.reportWithinDays} days after each survey</>}
                    {i.confirmedTerms.reportByDayMonth && <> · report by {i.confirmedTerms.reportByDayMonth.day} {MONTHS[i.confirmedTerms.reportByDayMonth.month - 1]}</>}
                    {i.confirmedTerms.seasonStartMonth && <> · season {MONTHS[i.confirmedTerms.seasonStartMonth - 1]}–{MONTHS[(i.confirmedTerms.seasonEndMonth ?? 9) - 1]}</>}
                  </p>
                )}
                {i.rawTermsText && (
                  <details className="mt-2 text-xs">
                    <summary className="cursor-pointer text-[#245C42]">Clause text ({i.extractedTerms.length} term(s) recognised)</summary>
                    <div className="mt-2"><Highlighted text={i.rawTermsText} terms={i.extractedTerms} /></div>
                  </details>
                )}
                {selectedSite.currentPhase === 'Phase A – Feasibility' && i.confirmedTerms && (
                  <p className="mt-2 text-xs text-[#64748B]">The schedule is generated when the site moves to Phase B.</p>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5 text-[#245C42]" /> Obligation schedule</CardTitle>
            <CardDescription>Statuses are worked out live from today&apos;s date ({formatDateUK(today)}).</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select aria-label="Filter obligations" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="w-48">
              <option value="open">Open obligations</option>
              <option value="next90">Due in the next 90 days</option>
              <option value="overdue">Overdue only</option>
              <option value="all">All, including completed</option>
            </Select>
            {items.length > 0 && <Button variant="outline" onClick={() => downloadIcs(items.filter((i) => i.status !== 'Completed'), selectedSite.siteName)}><CalendarPlus className="h-4 w-4" /> Export .ics</Button>}
            {canManageSchedule && <Button variant="outline" onClick={() => setManualOpen(true)}><Plus className="h-4 w-4" /> Add manual</Button>}
          </div>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="No obligations scheduled"
              description={selectedSite.currentPhase === 'Phase A – Feasibility' ? 'Obligations are generated when the site moves to Phase B with confirmed instrument terms.' : 'Confirm an instrument’s monitoring terms to generate the 30-year schedule.'}
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Obligation</TableHead>
                  <TableHead>Instrument</TableHead>
                  <TableHead>Window</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead>Assigned</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((s) => (
                  <TableRow key={s.scheduleId}>
                    <TableCell className="text-xs">
                      <div className="font-medium">{s.surveyName}</div>
                      <div className="text-[#64748B]">{s.monitoringPeriod} · {s.surveyFrequency}</div>
                    </TableCell>
                    <TableCell className="text-xs">{s.regulatoryInstrument}</TableCell>
                    <TableCell className="text-xs">{s.windowStart ? `${formatDateUK(s.windowStart)} – ${formatDateUK(s.windowEnd)}` : '—'}</TableCell>
                    <TableCell className="text-xs font-medium">{formatDateUK(s.dueDate)}</TableCell>
                    <TableCell className="text-xs">
                      {canManageSchedule && s.status !== 'Completed' ? (
                        <Input aria-label={`Assigned to ${s.surveyName}`} className="h-8 w-32 text-xs" defaultValue={s.assignedSurveyor} onBlur={async (e) => { if (e.target.value !== s.assignedSurveyor) report(await updateObligation(s.scheduleId, { assignedSurveyor: e.target.value })); }} />
                      ) : (
                        s.assignedSurveyor
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={s.status} />
                      {s.completedDate && <div className="text-[11px] text-[#64748B]">{formatDateUK(s.completedDate)}</div>}
                    </TableCell>
                    <TableCell className="text-right">
                      {canManageSchedule && s.status !== 'Completed' && s.obligationType === 'report' && (
                        <Button size="sm" variant="outline" onClick={async () => report(await updateObligation(s.scheduleId, { completedDate: today }))}>Mark submitted</Button>
                      )}
                      {s.status !== 'Completed' && s.obligationType === 'survey' && <span className="text-[11px] text-[#64748B]">Completed by recording the survey</span>}
                    </TableCell>
                  </TableRow>
                ))}
                {visible.length === 0 && (
                  <TableRow><TableCell colSpan={7} className="text-center text-sm text-[#64748B]">Nothing matches this filter.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title="Add monitoring instrument" maxWidthClass="max-w-3xl">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await addInstrument({ siteId: selectedSite.siteId, ...inst });
            report(res);
            if (res.success && res.data) {
              setAddOpen(false);
              setInst({ type: 'S106', reference: '', authority: '', startDate: getTodayISO(), rawTermsText: '' });
              openConfirm(res.data);
            }
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="in-type">Type *</Label>
              <Select id="in-type" value={inst.type} onChange={(e) => setInst((i) => ({ ...i, type: e.target.value as InstrumentType }))}>
                {(Object.keys(INSTRUMENT_TYPE_LABELS) as InstrumentType[]).map((t) => <option key={t} value={t}>{INSTRUMENT_TYPE_LABELS[t]}</option>)}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="in-ref">Reference *</Label>
              <Input id="in-ref" required value={inst.reference} onChange={(e) => setInst((i) => ({ ...i, reference: e.target.value }))} placeholder="e.g. S106/2026/001" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="in-auth">Authority / responsible body</Label>
              <Input id="in-auth" value={inst.authority} onChange={(e) => setInst((i) => ({ ...i, authority: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="in-start">Start date (obligation commencement) *</Label>
              <Input id="in-start" type="date" required value={inst.startDate} onChange={(e) => setInst((i) => ({ ...i, startDate: e.target.value }))} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="in-text">Monitoring clause text</Label>
            <Textarea id="in-text" rows={5} value={inst.rawTermsText} onChange={(e) => setInst((i) => ({ ...i, rawTermsText: e.target.value }))} placeholder="Paste the clause, e.g. “Monitoring surveys shall be undertaken in years 1, 2, 3, 5, 10, 15, 20, 25 and 30, with a report submitted to the Council within 3 months of each survey.”" />
          </div>
          {livePreview && (
            <>
              <Highlighted text={inst.rawTermsText} terms={livePreview.output.terms} />
              <EngineResultPanel compact result={{ engineName: 'Instrument Term Reader', engineVersion: PARSER_ENGINE_VERSION, band: livePreview.band, confidence: livePreview.confidence, reasons: livePreview.reasons, warnings: livePreview.warnings }} />
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit">Save and check terms</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={Boolean(confirming)} onClose={() => setConfirming(null)} title={`Confirm terms — ${confirming?.reference ?? ''}`} description="Nothing is scheduled until you confirm. Check each value against the source text." maxWidthClass="max-w-3xl">
        {confirming && termsForm && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await confirmInstrumentTerms(confirming.instrumentId, formToTerms(termsForm));
              report(res);
              if (res.success) setConfirming(null);
            }}
          >
            {confirming.rawTermsText ? <Highlighted text={confirming.rawTermsText} terms={confirming.extractedTerms} /> : <p className="text-sm text-[#64748B]">No clause text — enter the terms manually.</p>}
            {confirming.parserWarnings.length > 0 && (
              <ul className="list-disc rounded border border-amber-200 bg-amber-50 p-2 pl-6 text-xs text-amber-900">{confirming.parserWarnings.map((w) => <li key={w}>{w}</li>)}</ul>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="t-years">Monitoring years *</Label>
                <Input id="t-years" value={termsForm.years} onChange={(e) => setTermsForm((f) => f && { ...f, years: e.target.value })} placeholder="1, 2, 3, 5, 10, 15, 20, 25, 30" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="t-term">Term (years) *</Label>
                <Input id="t-term" type="number" min="1" value={termsForm.termYears} onChange={(e) => setTermsForm((f) => f && { ...f, termYears: e.target.value })} />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label htmlFor="t-mode">Report deadline</Label>
                <Select id="t-mode" value={termsForm.reportMode} onChange={(e) => setTermsForm((f) => f && { ...f, reportMode: e.target.value as TermsForm['reportMode'] })}>
                  <option value="within">Days after each survey</option>
                  <option value="by">Fixed date each year</option>
                  <option value="none">Not specified (90 days assumed)</option>
                </Select>
              </div>
              {termsForm.reportMode === 'within' && (
                <div className="space-y-1.5">
                  <Label htmlFor="t-within">Days</Label>
                  <Input id="t-within" type="number" min="1" value={termsForm.withinDays} onChange={(e) => setTermsForm((f) => f && { ...f, withinDays: e.target.value })} />
                </div>
              )}
              {termsForm.reportMode === 'by' && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="t-day">Day</Label>
                    <Input id="t-day" type="number" min="1" max="31" value={termsForm.byDay} onChange={(e) => setTermsForm((f) => f && { ...f, byDay: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="t-month">Month</Label>
                    <Select id="t-month" value={termsForm.byMonth} onChange={(e) => setTermsForm((f) => f && { ...f, byMonth: e.target.value })}>
                      {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                    </Select>
                  </div>
                </>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="t-ss">Survey season starts</Label>
                <Select id="t-ss" value={termsForm.seasonStart} onChange={(e) => setTermsForm((f) => f && { ...f, seasonStart: e.target.value })}>
                  <option value="">Default (April)</option>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="t-se">Survey season ends</Label>
                <Select id="t-se" value={termsForm.seasonEnd} onChange={(e) => setTermsForm((f) => f && { ...f, seasonEnd: e.target.value })}>
                  <option value="">Default (September)</option>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </Select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setConfirming(null)}>Cancel</Button>
              <Button type="submit">Confirm terms</Button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog open={manualOpen} onClose={() => setManualOpen(false)} title="Add a manual obligation" maxWidthClass="max-w-md">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const y = Number(manual.monitoringYear) || 1;
            const res = await addManualObligation({
              surveyName: manual.surveyName,
              siteId: selectedSite.siteId,
              obligationType: 'survey',
              regulatoryInstrument: 'Manual entry',
              monitoringPeriod: y <= 5 ? 'Establishment Phase (Years 1–5)' : 'Maintenance Phase (Years 6–30)',
              monitoringYear: y,
              surveyFrequency: 'One-off',
              dueDate: manual.dueDate,
              assignedSurveyor: manual.assignedSurveyor || 'Unassigned',
              instrumentTermsSummary: 'Added manually.',
            });
            report(res);
            if (res.success) {
              setManualOpen(false);
              setManual({ surveyName: '', dueDate: '', monitoringYear: '1', assignedSurveyor: '' });
            }
          }}
        >
          <div className="space-y-1.5"><Label htmlFor="mo-name">Name *</Label><Input id="mo-name" required value={manual.surveyName} onChange={(e) => setManual((m) => ({ ...m, surveyName: e.target.value }))} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="mo-due">Due *</Label><Input id="mo-due" type="date" required value={manual.dueDate} onChange={(e) => setManual((m) => ({ ...m, dueDate: e.target.value }))} /></div>
            <div className="space-y-1.5"><Label htmlFor="mo-year">Monitoring year</Label><Input id="mo-year" type="number" min="1" value={manual.monitoringYear} onChange={(e) => setManual((m) => ({ ...m, monitoringYear: e.target.value }))} /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="mo-who">Assigned to</Label><Input id="mo-who" value={manual.assignedSurveyor} onChange={(e) => setManual((m) => ({ ...m, assignedSurveyor: e.target.value }))} /></div>
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setManualOpen(false)}>Cancel</Button><Button type="submit">Add</Button></div>
        </form>
      </Dialog>

      <CsvImportDialog
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        template="instruments"
        parse={(text) => parseInstrumentsCsv(text, selectedSite.siteId)}
        onCommit={async (rows, meta) => {
          const res = await importInstruments(selectedSite.siteId, rows, meta);
          report(res);
          return res;
        }}
      />
    </div>
  );
};
