/* Geometry for the small inline SVG charts of the Super Admin dashboard. Pure
   numbers in, path strings out, so each can be tested without a browser. No
   chart library, no price, no data of its own. */

export interface Segment {
  /* Where the arc starts and ends, as fractions of the circle (0 to 1). */
  from: number;
  to: number;
  value: number;
}

/* Share each value takes of the circle, in order. Zero-size values are kept (empty arc). */
export const donutSegments = (values: number[]): Segment[] => {
  const total = values.reduce((n, v) => n + Math.max(0, v), 0);
  let at = 0;
  return values.map((v) => {
    const part = total > 0 ? Math.max(0, v) / total : 0;
    const seg = { from: at, to: at + part, value: v };
    at += part;
    return seg;
  });
};

const pt = (cx: number, cy: number, r: number, frac: number): [number, number] => {
  const a = frac * Math.PI * 2 - Math.PI / 2;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};
const f = (n: number): string => String(Math.round(n * 100) / 100);

/* The outline of a ring slice between two fractions. A full circle is drawn as two halves. */
export const arcPath = (cx: number, cy: number, rOuter: number, rInner: number, from: number, to: number): string => {
  if (to - from <= 0.0001) return '';
  const end = Math.min(to, from + 0.9999);
  const [x1, y1] = pt(cx, cy, rOuter, from);
  const [x2, y2] = pt(cx, cy, rOuter, end);
  const [x3, y3] = pt(cx, cy, rInner, end);
  const [x4, y4] = pt(cx, cy, rInner, from);
  const large = end - from > 0.5 ? 1 : 0;
  return `M${f(x1)} ${f(y1)}A${rOuter} ${rOuter} 0 ${large} 1 ${f(x2)} ${f(y2)}L${f(x3)} ${f(y3)}A${rInner} ${rInner} 0 ${large} 0 ${f(x4)} ${f(y4)}Z`;
};

/* A progress ring drawn as one stroked circle: the dash array that shows `pct` percent. */
export const ringDash = (radius: number, pct: number): { length: number; dash: string; offset: number } => {
  const length = 2 * Math.PI * radius;
  const shown = (Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0)) / 100) * length;
  return { length, dash: `${f(shown)} ${f(length - shown)}`, offset: length / 4 };
};

/* An area chart: the line through the points and the closed shape under it, inside a width x height box. */
export const areaPath = (values: number[], width: number, height: number, pad = 2): { line: string; area: string } => {
  if (values.length === 0) return { line: '', area: '' };
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
  const pts = values.map((v, i) => [pad + i * step, height - pad - (Math.max(0, v) / max) * (height - pad * 2)] as const);
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${f(x)} ${f(y)}`).join('');
  const area = `${line}L${f(pts[pts.length - 1][0])} ${f(height - pad)}L${f(pts[0][0])} ${f(height - pad)}Z`;
  return { line, area };
};

/* A value as a rounded percent of a total (0 when the total is 0). */
export const pctOf = (value: number, total: number): number => (total > 0 ? Math.round((value / total) * 100) : 0);
