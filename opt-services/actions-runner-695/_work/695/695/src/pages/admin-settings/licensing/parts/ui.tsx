/* Small building blocks shared by the My Plans and Subscription tabs and their
   dialogs. Presentation only. */

import type { ReactNode } from 'react';
import { AlertTriangle, Info } from 'lucide-react';

import { cn } from '@/lib/utils';

export type Tone = 'ok' | 'warn' | 'bad' | 'acc' | 'mute';

const CHIP: Record<Tone, string> = {
  ok: 'bg-emerald-50 text-emerald-700',
  warn: 'bg-amber-50 text-amber-700',
  bad: 'bg-red-50 text-red-700',
  acc: 'bg-blue-50 text-blue-700',
  mute: 'bg-gray-100 text-gray-600',
};

export const Chip = ({ tone = 'mute', children, className }: { tone?: Tone; children: ReactNode; className?: string }) => (
  <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', CHIP[tone], className)}>{children}</span>
);

const NOTE: Record<'info' | 'warn' | 'bad', string> = {
  info: 'border-gray-200 bg-gray-50 text-gray-700',
  warn: 'border-amber-200 bg-amber-50 text-amber-900',
  bad: 'border-red-200 bg-red-50 text-red-800',
};

export const Note = ({ tone = 'info', children, className }: { tone?: 'info' | 'warn' | 'bad'; children: ReactNode; className?: string }) => (
  <div role={tone === 'info' ? 'status' : 'alert'} className={cn('flex gap-2 rounded-lg border px-3 py-2.5 text-sm', NOTE[tone], className)}>
    {tone === 'info' ? <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />}
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);

export const Card = ({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={cn('rounded-xl border border-gray-200 bg-white shadow-xs', className)}>
    {title || right ? (
      <header className="flex items-center justify-between gap-3 border-b border-gray-200 px-5 py-3.5">
        <h3 className="text-[15px] font-semibold text-gray-900">{title}</h3>
        {right ? <div className="flex items-center gap-2">{right}</div> : null}
      </header>
    ) : null}
    <div className="p-5">{children}</div>
  </section>
);

export const Kpi = ({ label, value, sub, className }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) => (
  <div className={cn('min-w-0 rounded-lg border border-gray-200 bg-white px-4 py-3', className)}>
    <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
    <div className="mt-1 truncate text-xl font-bold text-gray-900">{value}</div>
    {sub ? <div className="mt-0.5 text-xs text-gray-500">{sub}</div> : null}
  </div>
);

export const SectionLabel = ({ children }: { children: ReactNode }) => (
  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{children}</div>
);

/* A row of pill tabs (category strip, Monthly / Annual). */
export const PillTabs = <T extends string>({
  items,
  value,
  onChange,
  label,
  dot,
}: {
  items: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  dot?: T | null;
}) => (
  <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1">
    {items.map((it) => (
      <button
        key={it.id}
        type="button"
        role="tab"
        aria-selected={value === it.id}
        onClick={() => onChange(it.id)}
        className={cn(
          'rounded-lg px-4 py-1.5 text-sm font-medium transition-colors',
          value === it.id ? 'bg-blue-50 text-primary' : 'text-gray-600 hover:bg-gray-50',
        )}
      >
        {it.label}
        {dot === it.id ? <span className="ml-1.5 inline-block size-1.5 rounded-full bg-primary align-middle" aria-label="chosen" /> : null}
      </button>
    ))}
  </div>
);

export const Table = ({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) => (
  <div className={cn('overflow-x-auto', className)}>
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className="border-b border-gray-200 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500">
          {head.map((h, i) => (
            <th key={i} className="px-3 py-2 font-semibold">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </div>
);

export const Td = ({ children, className }: { children?: ReactNode; className?: string }) => <td className={cn('border-b border-gray-100 px-3 py-2.5 align-top', className)}>{children}</td>;

export const Initials = ({ name }: { name: string }) => (
  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-blue-700" aria-hidden>
    {name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('')}
  </span>
);
