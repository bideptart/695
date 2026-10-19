import type { ReactNode } from 'react';
import { BUCKET_LABEL, cleanBlocks, hm, toMin, type Block, type Bucket } from '@/lib/workforce-analytics';
import { Meter, Pill } from '../kit/ui';
import './workforce.css';

/* The small pieces every Workforce page draws: an activity code as a pill and
   a colour, a duty state, the adherence and occupancy meters, and the day
   timeline (schedule above, duty below, a line at now). */

type Codes = { categories: Record<string, string>; nameOf: (code: string | null | undefined) => string };

const catOf = (code: string, categories: Record<string, string>) =>
  String(code).toLowerCase() === 'on_queue' ? 'on_queue' : String(categories[String(code).toLowerCase()] || '');

/** One colour per kind of activity, so the timeline, the donut and the pills agree. */
export const actColour = (code: string | null | undefined, categories: Record<string, string>): string => {
  if (!code) return 'var(--surface-3)';
  const c = catOf(code, categories);
  return c === 'on_queue'
    ? 'var(--ab-s1)'
    : c === 'meal'
      ? 'var(--warn)'
      : c === 'meeting'
        ? 'var(--ai)'
        : c === 'training'
          ? 'var(--live)'
          : c === 'off_queue_work'
            ? 'var(--ink-3)'
            : c === 'time_off'
              ? 'var(--wfm)'
              : c === 'unavailable'
                ? 'var(--crit)'
                : 'var(--brk)';
};
const actTone = (code: string, categories: Record<string, string>) => {
  const c = catOf(code, categories);
  return c === 'on_queue' ? 'info' : c === 'meeting' ? 'ai' : c === 'training' ? 'live' : c === 'off_queue_work' ? 'mute' : c === 'time_off' ? 'wfm' : c === 'unavailable' ? 'crit' : 'warn';
};

export const ActPill = ({ code, codes }: { code: string | null | undefined; codes: Codes }) =>
  code ? (
    <Pill tone={actTone(code, codes.categories)} dot>
      {codes.nameOf(code)}
    </Pill>
  ) : (
    <span className="ab-muted ab-small">Not scheduled</span>
  );

export const BUCKET_TONE: Record<Bucket, string> = { on_duty: 'good', on_break: 'warn', off_duty: 'mute' };

export const ExpPill = ({ bucket }: { bucket: Bucket | null }) => (bucket ? <Pill tone={BUCKET_TONE[bucket]}>{BUCKET_LABEL[bucket]}</Pill> : null);

/** The duty state now, in the words the queue list uses. */
export const DutyNow = ({ duty, onCall }: { duty: any; onCall: boolean }) => {
  if (!duty || duty.duty === 'off_duty') return <Pill tone="mute" dot>{duty?.missed_too_many ? 'Off duty · missed too many' : 'Off duty'}</Pill>;
  if (duty.duty === 'on_break') return <Pill tone="warn" dot>{duty.reason ? `On break · ${duty.reason}` : 'On break'}</Pill>;
  if (duty.missed_too_many) return <Pill tone="crit" dot>Missed too many</Pill>;
  return <Pill tone={onCall ? 'info' : 'good'} dot>{onCall ? 'On a call' : 'Available'}</Pill>;
};

export const adhTone = (v: number | null | undefined, goal: number) => (v == null ? '' : v >= goal ? 'good' : v >= 75 ? 'warn' : 'crit');
export const AdhMeter = ({ value, goal, empty = 'Not measured' }: { value: number | null | undefined; goal: number; empty?: string }) =>
  value == null ? <span className="ab-muted ab-small">{empty}</span> : <Meter value={value} goal={goal} tone={adhTone(value, goal) as any} />;

export const occTone = (v: number | null | undefined, target: number) => (v == null ? '' : v > 92 ? 'crit' : v > target + 5 || v < target - 20 ? 'warn' : 'good');
export const OccMeter = ({ value, target }: { value: number | null | undefined; target: number }) =>
  value == null ? <span className="ab-muted ab-small">Not on duty</span> : <Meter value={value} goal={target} tone={occTone(value, target) as any} />;

/** "1 h 20 min", "45 min" from seconds. */
export const hrs = (seconds: number | null | undefined) => {
  const m = Math.round((Number(seconds) || 0) / 60);
  if (m < 60) return `${m} min`;
  const h = m / 60;
  return `${h >= 100 ? Math.round(h) : h.toFixed(1)} h`;
};
export const pct1 = (v: number | null | undefined, empty = 'Not measured') => (v == null ? empty : `${v.toFixed(1)}%`);
export const pct0 = (v: number | null | undefined, empty = 'Not measured') => (v == null ? empty : `${Math.round(v)}%`);

/** A clock time in the company zone from epoch ms. */
export const clockIn = (ms: number | null | undefined, tz: string) =>
  ms ? new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }) : '';
export const dateIn = (ms: number, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
export const dayText = (date: string, today?: string) => {
  if (today && date === today) return 'Today';
  const [y, m, d] = date.split('-').map(Number);
  if (!y) return date;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};

/* ---------- the day timeline ---------- */

export interface Seg {
  start: number;
  end: number;
  color: string;
  tip: string;
}
export interface TimelineRow {
  key: string;
  label: ReactNode;
  sub?: ReactNode;
  lines: { segs: Seg[]; thin?: boolean; name?: string }[];
}

export const blockSegs = (blocks: Block[], codes: Codes): Seg[] =>
  cleanBlocks(blocks).map((b) => ({
    start: toMin(b.start) as number,
    end: toMin(b.end) as number,
    color: actColour(b.code, codes.categories),
    tip: `${codes.nameOf(b.code)}\n${b.start}–${b.end}`,
  }));

/** The hours the timeline spans: from the earliest block to the latest, 08:00–18:00 at least. */
export const spanOf = (rows: TimelineRow[]) => {
  /* A whole-day block (time off) would stretch every row to 24 hours; it is clipped to the working span instead. */
  const all = rows.flatMap((r) => r.lines.flatMap((l) => l.segs)).filter((g) => g.end - g.start < 20 * 60);
  const lo = Math.min(8 * 60, ...all.map((s) => s.start));
  const hi = Math.max(18 * 60, ...all.map((s) => s.end));
  return { from: Math.floor(lo / 60) * 60, to: Math.min(24 * 60, Math.ceil(hi / 60) * 60) };
};

export const Timeline = ({ rows, nowMin, span }: { rows: TimelineRow[]; nowMin?: number | null; span?: { from: number; to: number } }) => {
  const { from, to } = span || spanOf(rows);
  const width = Math.max(60, to - from);
  const step = width > 12 * 60 ? 180 : 120;
  const ticks: number[] = [];
  for (let m = from; m <= to; m += step) ticks.push(m);
  const x = (m: number) => `${((Math.max(from, Math.min(to, m)) - from) / width) * 100}%`;
  const showNow = nowMin != null && nowMin >= from && nowMin <= to;
  return (
    <div className="wf-tl" role="img" aria-label="Day timeline">
      <div className="wf-tl-r wf-tl-ax">
        <span />
        <div className="wf-tl-bars">
          {ticks.map((m) => (
            <span key={m} style={{ left: x(m) }}>
              {hm(m)}
            </span>
          ))}
        </div>
      </div>
      {rows.map((r) => (
        <div className="wf-tl-r" key={r.key}>
          <span className="wf-tl-l">
            <b>{r.label}</b>
            {r.sub ? <small>{r.sub}</small> : null}
          </span>
          <div className="wf-tl-bars">
            {r.lines.map((l, i) => (
              <div className={`wf-tl-bar${l.thin ? ' thin' : ''}`} key={i}>
                {l.segs.map((s, k) => (
                  <span key={k} title={`${l.name ? `${l.name}: ` : ''}${s.tip}`} style={{ left: x(s.start), width: `calc(${x(s.end)} - ${x(s.start)})`, background: s.color }} />
                ))}
              </div>
            ))}
            {showNow ? <i className="wf-tl-now" style={{ left: x(nowMin!) }} aria-hidden="true" /> : null}
          </div>
        </div>
      ))}
    </div>
  );
};

/** One person-day's blocks as a thin bar, for the week grid. */
export const MiniBar = ({ blocks, codes }: { blocks: Block[]; codes: Codes }) => {
  const list = cleanBlocks(blocks);
  if (!list.length) return null;
  const s = toMin(list[0].start) as number;
  return (
    <div className="wf-mbar">
      {list.map((b, i) => {
        const prevEnd = i ? (toMin(list[i - 1].end) as number) : s;
        const gap = (toMin(b.start) as number) - prevEnd;
        return [
          gap > 0 ? <span key={`g${i}`} style={{ flex: gap, background: 'transparent' }} /> : null,
          <span key={i} title={`${codes.nameOf(b.code)} ${b.start}–${b.end}`} style={{ flex: (toMin(b.end) as number) - (toMin(b.start) as number), background: actColour(b.code, codes.categories) }} />,
        ];
      })}
    </div>
  );
};

export const SwatchLegend = ({ items }: { items: { label: string; color: string }[] }) => (
  <div className="ab-legend">
    {items.map((i) => (
      <span key={i.label}>
        <i style={{ background: i.color }} />
        {i.label}
      </span>
    ))}
  </div>
);

export const BUCKET_COLOUR: Record<Bucket, string> = { on_duty: 'var(--ab-s1)', on_break: 'var(--brk)', off_duty: 'var(--crit)' };

/** A plain note under a panel or tile row, saying where a figure comes from or why it is missing. */
export const Note = ({ children }: { children: ReactNode }) => <p className="wf-note">{children}</p>;

/** The product tag beside a Workforce page's title, as the prototype draws it. */
export const WfTag = () => (
  <span className="ab-ptag wfm">
    <svg className="ic" viewBox="0 0 24 24" style={{ width: 12, height: 12 }} aria-hidden="true">
      <use href="#mcmp-wfm" />
    </svg>
    Workforce · WFM
  </span>
);
