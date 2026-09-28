// Billing periods. A period is a pair of dates in UTC, inclusive of both ends,
// and a run only ever builds for a period that has already closed.

export interface Period {
  start: string;
  end: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parsePeriod(start: string, end: string): Period {
  if (!DATE.test(start) || !DATE.test(end)) {
    throw new Error('A period is two dates written YYYY-MM-DD.');
  }
  if (end < start) throw new Error('A period cannot end before it starts.');
  return { start, end };
}

/** The calendar month "2026-08" as a closed period. */
export function monthPeriod(month: string): Period {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('A month is written YYYY-MM.');
  }
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}` };
}

export function periodLabel(period: Period): string {
  return `${period.start} to ${period.end}`;
}

/** True when the period's last day is behind us. Drafts are never built early. */
export function periodIsClosed(period: Period, now: Date): boolean {
  const endOfDay = Date.parse(`${period.end}T23:59:59.999Z`);
  return now.getTime() > endOfDay;
}

export function daysInPeriod(period: Period): number {
  const from = Date.parse(`${period.start}T00:00:00Z`);
  const to = Date.parse(`${period.end}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000) + 1;
}

export function addDays(date: string, days: number): string {
  const at = new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000);
  return at.toISOString().slice(0, 10);
}

export function dateOnly(at: Date): string {
  return at.toISOString().slice(0, 10);
}
