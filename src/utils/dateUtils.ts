export function formatDateUK(isoDate: string | undefined | null): string {
  if (!isoDate) return '—';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTimeUK(isoDateTime: string | undefined | null): string {
  if (!isoDateTime) return '—';
  const date = new Date(isoDateTime);
  if (Number.isNaN(date.getTime())) return isoDateTime;
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** A date as YYYY-MM-DD in the user's local time zone (not UTC). */
export function localISODate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Today's date (YYYY-MM-DD) in the user's local time zone. */
export function getTodayISO(): string {
  return localISODate(new Date());
}

/** The local date `days` from today (YYYY-MM-DD). */
export function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localISODate(d);
}

export function addYearsISO(baseIso: string, years: number): string {
  const date = new Date(baseIso);
  if (Number.isNaN(date.getTime())) {
    const now = new Date();
    now.setFullYear(now.getFullYear() + years);
    return now.toISOString().slice(0, 10);
  }
  date.setFullYear(date.getFullYear() + years);
  return date.toISOString().slice(0, 10);
}

export function isDateOverdue(dueDateIso: string, status: string): boolean {
  if (status === 'Completed') return false;
  const due = new Date(dueDateIso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return !Number.isNaN(due.getTime()) && due < today;
}
