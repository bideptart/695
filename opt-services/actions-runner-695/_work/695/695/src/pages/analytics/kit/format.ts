/* Number and time formats shared by every Analytics page, so a figure reads
   the same wherever it appears. A missing value says why in words rather
   than showing a bare dash. */

export const fmtN = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(n) ? '0' : Math.round(n).toLocaleString('en-GB');

export const pct = (part: number, whole: number) => (whole ? (part / whole) * 100 : null);

export const fmtP = (v: number | null | undefined, digits = 0, empty = 'No calls') =>
  v === null || v === undefined || !Number.isFinite(v) ? empty : `${v.toFixed(digits)}%`;

export const mmss = (seconds: number | null | undefined) => {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '0:00';
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const hhmm = (seconds: number | null | undefined) => {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
};

/** "HH:MM:SS", "MM:SS" or plain seconds, as the call log sends them. */
export const toSeconds = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, value);
  const text = String(value ?? '').trim();
  if (!text) return 0;
  if (!text.includes(':')) return Math.max(0, Number(text) || 0);
  return text
    .split(':')
    .map(Number)
    .reduce((acc, part) => acc * 60 + (Number.isFinite(part) ? part : 0), 0);
};

export const money = (v: number | null | undefined, currency = 'USD') => {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(Number(v) || 0);
  } catch {
    return (Number(v) || 0).toFixed(2);
  }
};

/** A phone number as the Number column prints it: 10 or more digits gain a
    "+" (the call log stores 13159616248), an existing "+" is kept, and an
    extension, a short code or anything that is not all digits is left as it is. */
export const fmtPhone = (v: unknown): string => {
  const text = String(v ?? '').trim();
  if (!text) return '';
  const bare = text.replace(/[\s().-]/g, '');
  if (/^\+\d+$/.test(bare)) return text;
  return /^\d{10,}$/.test(bare) ? `+${bare}` : text;
};

/** A share as a whole phrase for a tile's sub-line: "40% of shown" when there
    is something to share out, otherwise the sentence for none ("none shown
    yet"), so a zero never reads "none shown of shown". */
export const ofShare = (part: number | null | undefined, whole: number | null | undefined, tail: string, none: string, digits = 0) =>
  Number(whole) > 0 ? `${fmtP(pct(Number(part) || 0, Number(whole)), digits)} ${tail}` : none;

/**
 * Talk time that never rounds a short call away: seconds under a minute
 * ('22s'), minutes and seconds under an hour ('4m 28s'), hours and minutes
 * above ('1h 05m'). hhmm floors to whole minutes, so 59 s of talk read "0m".
 */
export const fmtTalk = (seconds: number | null | undefined) => {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s === 0) return '0m';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
  return hhmm(s);
};
