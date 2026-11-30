import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CheckCircle2, History, Leaf, MapPin, TrendingUp } from 'lucide-react';
import { PhaseDistributionChart } from '@/components/charts/PhaseDistributionChart';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { NET_GAIN_TARGET } from '@/engines/metric/biodiversityMetricEngine';
import { can } from '@/services/accessControl';
import { addDaysISO, formatDateTimeUK, formatDateUK, getTodayISO } from '@/utils/dateUtils';

const Kpi: React.FC<{ label: string; value: React.ReactNode; sub?: string; icon: React.ComponentType<{ className?: string }>; tone?: 'ok' | 'warn' | 'bad' }> = ({ label, value, sub, icon: Icon, tone }) => (
  <Card>
    <CardContent className="flex items-start gap-3 p-5">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${tone === 'bad' ? 'bg-red-50 text-red-700' : tone === 'warn' ? 'bg-amber-50 text-amber-700' : 'bg-[#E8F3E9] text-[#245C42]'}`}>
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <div className="text-xs font-semibold uppercase text-[#64748B]">{label}</div>
        <div className="text-2xl font-bold text-[#173C2B]">{value}</div>
        {sub && <div className="text-xs text-[#64748B]">{sub}</div>}
      </div>
    </CardContent>
  </Card>
);

export const Dashboard: React.FC = () => {
  const { user } = useAuth();
  const { sites, baselineSurveys, monitoringSurveys, metricRuns, surveySchedules, auditTrail, feasibilityAssessments, setSelectedSiteId } = useSiteContext();

  if (sites.length === 0) {
    return (
      <EmptyState
        icon={MapPin}
        title={`Welcome, ${user?.fullName ?? ''}`}
        description={
          can(user, 'site.create')
            ? 'There are no sites yet. Create the first persistent site record to start the feasibility-to-monitoring workflow.'
            : 'You have not been added to any site yet. Ask a NatureLoop Ecologist to give you access.'
        }
        action={can(user, 'site.create') ? <Link to="/sites"><Button>Create a site</Button></Link> : undefined}
      />
    );
  }

  const today = getTodayISO();
  const in30 = addDaysISO(30);
  const in90 = addDaysISO(90);
  const phaseB = sites.filter((s) => s.currentPhase === 'Phase B – Monitoring and Compliance');
  const open = surveySchedules.filter((s) => s.status !== 'Completed');
  const overdue = open.filter((s) => s.status === 'Overdue');
  const due30 = open.filter((s) => s.dueDate >= today && s.dueDate <= in30);
  const due90 = open.filter((s) => s.dueDate >= today && s.dueDate <= in90);

  // Net gain per site: Phase B uses the latest observed units vs Year 0; Phase A uses the planned post-intervention units.
  const gain = sites.map((s) => {
    const base = baselineSurveys.find((b) => b.siteId === s.siteId);
    const run = metricRuns.find((m) => m.siteId === s.siteId && m.kind === 'baseline');
    const latest = [...monitoringSurveys].filter((m) => m.siteId === s.siteId).pop();
    if (!base || !run) return { site: s, base: 0, current: 0, pct: null as number | null, basis: 'No baseline' };
    const current = latest ? latest.areaUnits : run.result.output.totals.area.post;
    const pct = base.areaUnits > 0 ? Math.round(((current - base.areaUnits) / base.areaUnits) * 1000) / 10 : null;
    return { site: s, base: base.areaUnits, current, pct, basis: latest ? `Observed Year ${latest.monitoringYear}` : 'Planned' };
  });
  const measured = gain.filter((g) => g.pct !== null);
  const meeting = measured.filter((g) => (g.pct as number) >= NET_GAIN_TARGET);
  const totalBase = Math.round(gain.reduce((s, g) => s + g.base, 0) * 100) / 100;
  const totalCurrent = Math.round(gain.reduce((s, g) => s + g.current, 0) * 100) / 100;
  const reviewed = feasibilityAssessments.filter((f) => f.status === 'Completed').length;
  const conversion = reviewed ? Math.round((phaseB.length / reviewed) * 100) : null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={MapPin} label="Sites" value={sites.length} sub={`${sites.length - phaseB.length} in Phase A · ${phaseB.length} in Phase B`} />
        <Kpi icon={TrendingUp} label={`Meeting ${NET_GAIN_TARGET}% net gain`} value={`${meeting.length} / ${measured.length}`} sub="Area units, observed or planned" tone={measured.length && meeting.length < measured.length ? 'warn' : 'ok'} />
        <Kpi icon={Leaf} label="Area units (all sites)" value={`${totalBase} → ${totalCurrent}`} sub="Baseline → latest observed or planned" />
        <Kpi icon={AlertTriangle} label="Overdue obligations" value={overdue.length} sub={`${due30.length} due in 30 days · ${due90.length} in 90 days`} tone={overdue.length ? 'bad' : due30.length ? 'warn' : 'ok'} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Net gain by site</CardTitle>
            <CardDescription>Area habitat units. Click a site to select it.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {gain.map((g) => {
              const width = g.pct === null ? 0 : Math.max(2, Math.min(100, ((g.pct + 20) / 80) * 100));
              return (
                <button key={g.site.siteId} type="button" onClick={() => setSelectedSiteId(g.site.siteId)} className="block w-full rounded-md border border-[#E2E8E3] p-3 text-left hover:bg-[#F7F9F6] cursor-pointer">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span><strong className="text-[#245C42]">{g.site.siteId}</strong> {g.site.siteName}</span>
                    <span className="flex items-center gap-2 text-xs">
                      <StatusBadge status={g.site.currentPhase} />
                      <span className={g.pct !== null && g.pct >= NET_GAIN_TARGET ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-800'}>
                        {g.pct === null ? g.basis : `${g.pct >= 0 ? '+' : ''}${g.pct}%`}
                      </span>
                    </span>
                  </div>
                  {g.pct !== null && (
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8E3]">
                      <div className={`h-full ${g.pct >= NET_GAIN_TARGET ? 'bg-[#245C42]' : 'bg-amber-500'}`} style={{ width: `${width}%` }} />
                    </div>
                  )}
                  <div className="mt-1 text-[11px] text-[#64748B]">{g.base} → {g.current} units ({g.basis})</div>
                </button>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Portfolio by phase</CardTitle>
            <CardDescription>
              Feasibility → monitoring conversion: {conversion === null ? 'no reviewed feasibility yet' : `${conversion}%`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PhaseDistributionChart sites={sites} />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5 text-[#245C42]" /> Next 90 days</CardTitle>
            <Link to="/survey-schedule" className="text-xs font-semibold text-[#245C42] hover:underline">Full schedule</Link>
          </CardHeader>
          <CardContent>
            {[...overdue, ...due90].length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-[#64748B]"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Nothing overdue or due in the next 90 days.</p>
            ) : (
              <ul className="space-y-1.5">
                {[...overdue, ...due90.filter((d) => !overdue.includes(d))].slice(0, 10).map((s) => (
                  <li key={s.scheduleId} className="flex items-center justify-between gap-2 rounded bg-[#F7F9F6] px-3 py-2 text-xs">
                    <span><strong>{s.siteId}</strong> {s.surveyName}</span>
                    <span className="flex items-center gap-2">{formatDateUK(s.dueDate)} <StatusBadge status={s.status} /></span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2"><History className="h-5 w-5 text-[#245C42]" /> Recent activity</CardTitle>
            <Link to="/audit-trail" className="text-xs font-semibold text-[#245C42] hover:underline">Audit trail</Link>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1.5">
              {auditTrail.slice(0, 8).map((a) => (
                <li key={a.eventId} className="rounded bg-[#F7F9F6] px-3 py-2 text-xs">
                  <div className="flex justify-between gap-2"><strong>{a.activityDescription}</strong><span className="text-[#64748B]">{formatDateTimeUK(a.timestamp)}</span></div>
                  <div className="text-[#64748B]">{a.siteId} · {a.performedBy}</div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
