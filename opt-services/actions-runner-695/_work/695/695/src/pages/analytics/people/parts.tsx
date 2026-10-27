import type { ReactNode } from 'react';
import { Ic } from '@/components/mcm/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/* Small pieces the People pages share. */

/** "Needs backend work": a figure the server does not give yet, with why on hover and for screen readers. */
export const NeedsBackend = ({ why }: { why: string }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <span className="ab-needs" tabIndex={0} aria-label={`Needs backend work. ${why}`}>
        <Ic n="alert" size={11} />
        Needs backend work
      </span>
    </TooltipTrigger>
    <TooltipContent className="mcm-infotip">{why}</TooltipContent>
  </Tooltip>
);

/** A panel-sized note: the chip and the reason in words. */
export const NeedsNote = ({ children }: { children: ReactNode }) => (
  <p className="ab-needs-note">
    <span className="ab-needs">
      <Ic n="alert" size={11} />
      Needs backend work
    </span>
    <span>{children}</span>
  </p>
);

/** Where the figures on a tab come from, under it. */
export const Sources = ({ children }: { children: ReactNode }) => <p className="pp-foot">{children}</p>;

/** "HH:MM" in a zone, from epoch ms or an ISO string. */
export const clockOf = (at: number | string | null | undefined, tz?: string) => {
  if (at === null || at === undefined || at === '') return '';
  const d = new Date(typeof at === 'number' ? at : String(at));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, ...(tz ? { timeZone: tz } : {}) });
};

/** Minutes since midnight in a zone, from epoch ms or an ISO string (null when unreadable). */
export const minuteOf = (at: number | string | null | undefined, tz: string): number | null => {
  if (at === null || at === undefined || at === '') return null;
  const d = new Date(typeof at === 'number' ? at : String(at));
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(d)
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60;
};

/** "YYYY-MM-DD" in a zone. */
export const dateOf = (at: number | string, tz: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(typeof at === 'number' ? at : String(at)));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "12:52" when the moment falls on `shownDay` (YYYY-MM-DD in the zone), else "23 Oct, 12:52" (with the year when it differs). */
export const clockOnDay = (at: number | string | null | undefined, tz: string | undefined, shownDay: string) => {
  const time = clockOf(at, tz);
  if (!time) return '';
  const zone = tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const day = dateOf(at as number | string, zone);
  if (day === shownDay) return time;
  const [y, m, d] = day.split('-').map(Number);
  const sameYear = shownDay.slice(0, 4) === String(y);
  return `${d} ${MONTHS[m - 1]}${sameYear ? '' : ` ${y}`}, ${time}`;
};

/** When a state began: "17:16" today, "11 Sep, 17:16" on an earlier day (both in the zone given). */
export const sinceText = (at: number | string | null | undefined, tz?: string, now: number = Date.now()) =>
  clockOnDay(at, tz, dateOf(now, tz || Intl.DateTimeFormat().resolvedOptions().timeZone));

/** "YYYY-MM-DD HH:mm:ss" in a zone, from epoch ms or an ISO string: what an export writes for a time shown as clockOf. */
export const stampOf = (at: number | string | null | undefined, tz?: string) => {
  if (at === null || at === undefined || at === '') return '';
  const d = new Date(typeof at === 'number' ? at : String(at));
  if (Number.isNaN(d.getTime())) return '';
  const p = new Intl.DateTimeFormat('en-GB', {
    ...(tz ? { timeZone: tz } : {}),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(d)
    .reduce<Record<string, string>>((acc, x) => ({ ...acc, [x.type]: x.value }), {});
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
};
