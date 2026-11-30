import type { InstrumentTerms, ScheduleStatus, SurveyScheduleItem } from '@/types/ecological';

export const SCHEDULER_ENGINE_ID = 'obligation-scheduler';
export const SCHEDULER_ENGINE_VERSION = '1.0.0';

/** Default habitat condition survey season when the instrument does not specify one. */
export const DEFAULT_SEASON = { startMonth: 4, endMonth: 9 };
export const DUE_SOON_DAYS = 30;

export interface ScheduleContext {
  siteId: string;
  instrumentId: string;
  instrumentLabel: string;
  startDate: string;
  assignedSurveyor: string;
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function lastDayOfMonth(year: number, month: number): Date {
  return new Date(Date.UTC(year, month, 0));
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}

/** Survey window in the calendar year in which monitoring year `y` falls. */
export function surveyWindow(startDate: string, year: number, terms: Pick<InstrumentTerms, 'seasonStartMonth' | 'seasonEndMonth'>) {
  const start = new Date(`${startDate}T00:00:00Z`);
  const anniversary = new Date(Date.UTC(start.getUTCFullYear() + year, start.getUTCMonth(), start.getUTCDate()));
  const sMonth = terms.seasonStartMonth ?? DEFAULT_SEASON.startMonth;
  const eMonth = terms.seasonEndMonth ?? DEFAULT_SEASON.endMonth;
  let calYear = anniversary.getUTCFullYear();
  // If the anniversary falls after this year's season ends, survey in next year's season.
  if (anniversary > lastDayOfMonth(calYear, eMonth)) calYear += 1;
  const windowStart = new Date(Date.UTC(calYear, sMonth - 1, 1));
  const windowEnd = lastDayOfMonth(calYear, eMonth);
  return { windowStart: iso(windowStart), windowEnd: iso(windowEnd) };
}

function reportDue(surveyDue: string, terms: InstrumentTerms): string {
  if (terms.reportWithinDays) return addDays(surveyDue, terms.reportWithinDays);
  if (terms.reportByDayMonth) {
    const s = new Date(`${surveyDue}T00:00:00Z`);
    let candidate = new Date(Date.UTC(s.getUTCFullYear(), terms.reportByDayMonth.month - 1, terms.reportByDayMonth.day));
    if (candidate <= s) {
      candidate = new Date(Date.UTC(s.getUTCFullYear() + 1, terms.reportByDayMonth.month - 1, terms.reportByDayMonth.day));
    }
    return iso(candidate);
  }
  return addDays(surveyDue, 90);
}

/** Generates dated survey and report obligations from confirmed instrument terms. */
export function generateObligations(terms: InstrumentTerms, ctx: ScheduleContext): SurveyScheduleItem[] {
  const out: SurveyScheduleItem[] = [];
  const years = Array.from(new Set(terms.surveyYears)).filter((y) => y > 0 && y <= terms.termYears).sort((a, b) => a - b);
  for (const y of years) {
    const { windowStart, windowEnd } = surveyWindow(ctx.startDate, y, terms);
    const period = y <= 5 ? 'Establishment Phase (Years 1–5)' : 'Maintenance Phase (Years 6–30)';
    const seasonText = `${windowStart} to ${windowEnd}`;
    out.push({
      scheduleId: `${ctx.instrumentId}-Y${y}-survey`,
      surveyName: `Year ${y} condition survey`,
      siteId: ctx.siteId,
      obligationType: 'survey',
      instrumentId: ctx.instrumentId,
      regulatoryInstrument: ctx.instrumentLabel,
      monitoringPeriod: period,
      monitoringYear: y,
      surveyFrequency: describeFrequency(years, y),
      dueDate: windowEnd,
      windowStart,
      windowEnd,
      assignedSurveyor: ctx.assignedSurveyor,
      status: 'Upcoming',
      instrumentTermsSummary: `Survey window ${seasonText} (monitoring year ${y} of ${terms.termYears}).`,
      generatedBy: 'scheduler',
    });
    const reportDate = reportDue(windowEnd, terms);
    out.push({
      scheduleId: `${ctx.instrumentId}-Y${y}-report`,
      surveyName: `Year ${y} monitoring report to authority`,
      siteId: ctx.siteId,
      obligationType: 'report',
      instrumentId: ctx.instrumentId,
      regulatoryInstrument: ctx.instrumentLabel,
      monitoringPeriod: period,
      monitoringYear: y,
      surveyFrequency: 'After each survey',
      dueDate: reportDate,
      assignedSurveyor: ctx.assignedSurveyor,
      status: 'Upcoming',
      instrumentTermsSummary: terms.reportWithinDays
        ? `Report due ${terms.reportWithinDays} days after the survey window closes.`
        : terms.reportByDayMonth
          ? `Report due by ${terms.reportByDayMonth.day}/${terms.reportByDayMonth.month}.`
          : 'No deadline in the instrument; 90 days after the survey assumed.',
      generatedBy: 'scheduler',
    });
  }
  return out;
}

function describeFrequency(years: number[], y: number): string {
  const idx = years.indexOf(y);
  const gap = idx > 0 ? y - years[idx - 1] : y;
  if (gap === 1) return 'Annual';
  return `Every ${gap} years`;
}

/** Live status from today's date. */
export function computeStatus(item: Pick<SurveyScheduleItem, 'dueDate' | 'completedDate' | 'status'>, today: string): ScheduleStatus {
  if (item.completedDate || item.status === 'Completed') return 'Completed';
  if (item.dueDate < today) return 'Overdue';
  const days = (Date.parse(item.dueDate) - Date.parse(today)) / 86_400_000;
  return days <= DUE_SOON_DAYS ? 'Due Soon' : 'Upcoming';
}

/** Builds an iCalendar file for the given obligations. */
export function toIcs(items: SurveyScheduleItem[], siteName: string): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NatureLoop//Obligations//EN', 'CALSCALE:GREGORIAN'];
  for (const it of items) {
    const d = it.dueDate.replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${it.scheduleId}@natureloop`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d}`,
      `SUMMARY:${esc(`${siteName}: ${it.surveyName}`)}`,
      `DESCRIPTION:${esc(`${it.regulatoryInstrument} — ${it.instrumentTermsSummary}`)}`,
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
