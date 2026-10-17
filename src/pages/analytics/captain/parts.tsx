import type { ReactNode } from 'react';
import moment from 'moment';
import { fmtN, mmss } from '../kit/format';
import './captain.css';

/* Small pieces the Captain pages share: the range on every tile, lengths in
   words, and the figures the assistants report gives per day. */

/** The tile's sub line, opened by the range it counts ("Today", "Last 7 Days"). */
export const ranged = (range: string, rest?: ReactNode): ReactNode => (
  <>
    <span className="cap-range">{range}</span>
    {rest ? <span>{rest}</span> : null}
  </>
);

/** "1 chat", "3 chats". */
export const count = (n: number | null | undefined, one: string, many = `${one}s`) => `${fmtN(n)} ${n === 1 ? one : many}`;

/** A length in seconds as m:ss, or hours past an hour; says when nothing was measured. */
export const lengthOf = (s: number | null | undefined, empty = 'Not measured') =>
  s == null || !Number.isFinite(s) ? empty : s >= 3600 ? `${(s / 3600).toFixed(1)} h` : mmss(s);

/** Days of a report as chart rows with a short label. */
export const dayRows = <T extends { day: string }>(rows: T[] | null | undefined) =>
  (Array.isArray(rows) ? rows : []).map((d) => ({ ...d, label: moment(d.day).format('D MMM') }));

/** A column of numbers for a tile's sparkline (only when there is more than one day). */
export const sparkOf = (values: number[]) => (values.length > 1 ? values : undefined);

export interface Reason {
  reason: string;
  count: number;
}

/** "caller asked for a person" and "Customer asked for a person" are one reason. */
const reasonKey = (r: string) =>
  r
    .trim()
    .replace(/^(the )?(caller|customer|visitor) asked for a (person|human)$/i, 'Asked for a person')
    .replace(/^./, (c) => c.toUpperCase());

/** Hand-over reasons from chats and calls, merged into one list, largest first. */
export const mergeReasons = (...lists: (Reason[] | null | undefined)[]) => {
  const m = new Map<string, number>();
  lists.forEach((list) =>
    (Array.isArray(list) ? list : []).forEach((x) => {
      if (!x || !x.count) return;
      const k = reasonKey(String(x.reason || 'No reason given'));
      m.set(k, (m.get(k) || 0) + x.count);
    }),
  );
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
};

/** A small legend-free note under a panel. */
export const Foot = ({ children }: { children: ReactNode }) => <p className="ab-small ab-muted cap-foot">{children}</p>;
