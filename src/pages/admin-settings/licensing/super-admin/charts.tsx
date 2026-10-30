/* Small inline SVG charts for the Super Admin dashboard. Geometry lives in
   src/lib/licensing/charts.ts; these only draw it. */

import { areaPath, arcPath, donutSegments, ringDash } from '@/lib/licensing/charts';

/* The colours of a plan across the dashboard (bars, donut, legend). */
export const PLAN_COLOURS = ['#3b82f6', '#1d4ed8', '#10b981', '#a855f7', '#f59e0b', '#ef4444', '#14b8a6', '#64748b'];

export const Ring = ({ pct, label, colour, size = 56 }: { pct: number; label: string; colour: string; size?: number }) => {
  const r = size / 2 - 5;
  const d = ringDash(r, pct);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${pct}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e5e7eb" strokeWidth={5} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={colour} strokeWidth={5} strokeLinecap="round" strokeDasharray={d.dash} strokeDashoffset={d.offset} />
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" fontSize={size / 4.2} fontWeight={700} fill="#111827">{label}</text>
    </svg>
  );
};

export const Donut = ({ values, centre, sub }: { values: number[]; centre: string; sub: string }) => {
  const segs = donutSegments(values);
  return (
    <svg width="148" height="148" viewBox="0 0 148 148" role="img" aria-label={`${centre} ${sub}`}>
      {segs.map((s, i) => (
        <path key={i} d={arcPath(74, 74, 70, 46, s.from, s.to)} fill={PLAN_COLOURS[i % PLAN_COLOURS.length]} />
      ))}
      <text x="74" y="70" textAnchor="middle" fontSize="26" fontWeight={700} fill="#111827">{centre}</text>
      <text x="74" y="92" textAnchor="middle" fontSize="12" fill="#6b7280">{sub}</text>
    </svg>
  );
};

export const Area = ({ values, width = 120, height = 36, label }: { values: number[]; width?: number; height?: number; label: string }) => {
  const p = areaPath(values, width, height);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <path d={p.area} fill="#3b82f6" opacity={0.18} />
      <path d={p.line} fill="none" stroke="#3b82f6" strokeWidth={2} strokeLinejoin="round" />
    </svg>
  );
};
