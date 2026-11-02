/* Charts for the Cost Centres reports. One colour per cost centre, the same in
   every chart and in the legend, so a reader can follow a centre from the ring
   to the bars. "Unassigned" is always grey. Values are dollars when the role may
   see prices, else seats (a seat split 50/50 is half a seat in each centre). */

import { ArcElement, BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Tooltip } from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';

import { UNASSIGNED } from '@/lib/licensing/cost-centres-model';

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, Tooltip, Legend);

const PALETTE = ['#2563eb', '#0d9488', '#d97706', '#7c3aed', '#db2777', '#059669', '#dc2626', '#0891b2', '#65a30d', '#9333ea', '#ea580c', '#4f46e5'];

/* Stable: the colour follows the centre's place in the directory, not in this report. */
export const colourFor = (code: string, directory: string[]): string => {
  if (code === UNASSIGNED) return '#cbd5e1';
  const i = directory.indexOf(code);
  return PALETTE[(i < 0 ? directory.length + code.length : i) % PALETTE.length];
};

export type Unit = 'money' | 'seats';

export const formatValue = (v: number, unit: Unit): string => (unit === 'money' ? `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `${v.toFixed(1)} seat${v === 1 ? '' : 's'}`);

export interface Slice {
  code: string;
  label: string;
  value: number;
}

const legend = { position: 'bottom' as const, labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 12 } } };

/* The share of the total each centre takes, with the total in the middle. */
export function ShareRing({ slices, directory, unit, totalLabel }: { slices: Slice[]; directory: string[]; unit: Unit; totalLabel: string }) {
  const rows = slices.filter((s) => s.value > 0);
  const total = rows.reduce((n, r) => n + r.value, 0);
  if (!rows.length) return <div className="grid h-[260px] place-items-center text-sm text-gray-500">Nothing to chart yet.</div>;
  return (
    <div className="relative mx-auto h-[280px] w-full max-w-[340px]" role="img" aria-label={`Share of ${totalLabel} by cost centre`}>
      <Doughnut
        data={{ labels: rows.map((r) => `${r.code}${r.label && r.label !== r.code ? ` · ${r.label}` : ''}`), datasets: [{ data: rows.map((r) => r.value), backgroundColor: rows.map((r) => colourFor(r.code, directory)), borderWidth: 2, borderColor: '#fff' }] }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          cutout: '68%',
          plugins: {
            legend,
            tooltip: { callbacks: { label: (c) => ` ${formatValue(Number(c.raw), unit)} (${total ? Math.round((Number(c.raw) / total) * 100) : 0}%)` } },
          },
        }}
      />
      <div className="pointer-events-none absolute inset-x-0 top-[30%] text-center">
        <div className="text-xl font-bold text-gray-900">{formatValue(total, unit)}</div>
        <div className="text-xs text-gray-500">{totalLabel}</div>
      </div>
    </div>
  );
}

/* One bar per item, each cut into the cost centres it is split across. */
export interface StackRow {
  label: string;
  parts: { code: string; value: number }[];
}

export function StackedBars({ rows, directory, unit, height }: { rows: StackRow[]; directory: string[]; unit: Unit; height?: number }) {
  if (!rows.length) return <div className="grid h-[200px] place-items-center text-sm text-gray-500">Nothing to chart yet.</div>;
  const codes = Array.from(new Set(rows.flatMap((r) => r.parts.map((p) => p.code))));
  const h = height ?? Math.max(180, rows.length * 38 + 70);
  return (
    <div className="w-full" style={{ height: h }} role="img" aria-label="Cost by cost centre">
      <Bar
        data={{
          labels: rows.map((r) => (r.label.length > 26 ? `${r.label.slice(0, 25)}…` : r.label)),
          datasets: codes.map((code) => ({
            label: code === UNASSIGNED ? 'Unassigned' : code,
            data: rows.map((r) => r.parts.filter((p) => p.code === code).reduce((n, p) => n + p.value, 0)),
            backgroundColor: colourFor(code, directory),
            borderRadius: 3,
            maxBarThickness: 26,
          })),
        }}
        options={{
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: { stacked: true, ticks: { callback: (v) => (unit === 'money' ? `$${v}` : String(v)) }, grid: { color: '#f1f5f9' } },
            y: { stacked: true, grid: { display: false } },
          },
          plugins: { legend, tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${formatValue(Number(c.raw), unit)}` } } },
        }}
      />
    </div>
  );
}
