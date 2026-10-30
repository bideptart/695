/* Small building blocks shared by the Locations, License Assignment, Add-ons,
   Usage and Billing & Orders tabs and their dialogs. Plain Tailwind on the
   shared ui components; nothing here knows about licensing rules. */

import { useRef, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { formatCents } from '@/lib/licensing/rules';
import type { ActionResult } from '@/lib/licensing/types';

export const money = (cents: number | null | undefined): string => (cents === null || cents === undefined ? '—' : formatCents(cents));

export const fmtDay = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

export const fmtMoment = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })}`;
};

export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

export const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500 whitespace-nowrap';
export const thr = `${th} text-right`;
export const td = 'px-3 py-3 align-middle text-sm text-gray-900';
export const tdr = `${td} text-right tabular-nums`;

export function Card({ title, right, children, className, bodyClass }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cn('rounded-xl border border-gray-200 bg-white shadow-xs', className)}>
      {(title || right) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
          <h3 className="text-base font-semibold text-gray-900">{title}</h3>
          <div className="flex flex-wrap items-center gap-2">{right}</div>
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

export function Kpi({ label, value, sub, meter }: { label: string; value: ReactNode; sub?: ReactNode; meter?: number }) {
  return (
    <div className="min-w-[150px] flex-1 rounded-xl border border-gray-200 bg-white p-3.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</div>
      <div className="mt-1 text-xl font-semibold text-gray-900">{value}</div>
      {sub !== undefined && <div className="mt-0.5 text-xs text-gray-500">{sub}</div>}
      {meter !== undefined && (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100" role="img" aria-label={`${meter}%`}>
          <div className={cn('h-full rounded-full', meter >= 100 ? 'bg-red-500' : meter >= 90 ? 'bg-amber-500' : 'bg-emerald-600')} style={{ width: `${Math.min(100, meter)}%` }} />
        </div>
      )}
    </div>
  );
}

export const KpiRow = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap gap-3 p-4">{children}</div>;

const TONES = {
  good: 'bg-emerald-50 text-emerald-700',
  warn: 'bg-amber-50 text-amber-700',
  bad: 'bg-red-50 text-red-700',
  info: 'bg-blue-50 text-blue-700',
  mute: 'bg-gray-100 text-gray-700',
} as const;

export function Chip({ tone = 'mute', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium', TONES[tone])}>{children}</span>;
}

const AV = ['bg-blue-100 text-blue-700', 'bg-purple-100 text-purple-700', 'bg-amber-100 text-amber-700', 'bg-teal-100 text-teal-700', 'bg-rose-100 text-rose-700'];
export function Avatar({ name }: { name: string }) {
  const parts = name.trim().split(/\s+/);
  const ini = ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '')).toUpperCase();
  const tone = AV[Array.from(name).reduce((n, c) => n + c.charCodeAt(0), 0) % AV.length];
  return <span className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-semibold', tone)} aria-hidden>{ini}</span>;
}

export function SubTabs({ tabs, value, onChange }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-gray-200">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn('-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium', value === t.id ? 'border-primary text-primary' : 'border-transparent text-gray-600 hover:text-gray-900')}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* The open sub-tab: the one in the address when it is valid, else the first. */
export const pickSub = (sub: string | null, tabs: { id: string }[]): string => (sub && tabs.some((t) => t.id === sub) ? sub : tabs[0].id);

/* Kept for the Super Admin pages only. Billing tables use DataTable (data-table.tsx). */
export function Tbl({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={cn('w-full border-collapse text-sm [&_tbody_tr]:border-t [&_tbody_tr]:border-gray-100 [&_thead_tr]:bg-gray-50', className)}>{children}</table>
    </div>
  );
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="px-4 py-8 text-center text-sm text-gray-500">
    <div className="font-semibold text-gray-800">{title}</div>
    {children}
  </div>
);

export const Note = ({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) => (
  <div className={cn('flex gap-2 rounded-lg border px-3 py-2 text-sm', tone === 'warn' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-blue-100 bg-blue-50 text-blue-900')}>{children}</div>
);

export function Field({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: ReactNode; hint?: string }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-gray-800">{label}</label>
      {children}
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

export const inputCls = 'h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20';

export function Select({ id, value, onChange, options, label, className }: { id: string; value: string; onChange: (v: string) => void; options: [string, string][]; label?: string; className?: string }) {
  return (
    <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputCls, 'pr-8', className)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>{l}</option>
      ))}
    </select>
  );
}

export function FilterSelect({ label, ...p }: { label: string; id: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={p.id} className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</label>
      <Select {...p} className="min-w-[120px]" />
    </div>
  );
}

/* A fresh key per opened dialog, kept across re-renders and retries so a repeated
   click can never charge twice. */
export const useIdempotencyKey = (): string => {
  const ref = useRef<string>('');
  if (!ref.current) ref.current = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return ref.current;
};

/* Runs one action: busy while it runs, the refusal shown inline, success handed on. */
export function useRun(onOk: (r: Extract<ActionResult, { ok: true }>) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<ActionResult>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (r.ok) onOk(r);
      else setError(r.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

export function DialogFrame({ title, desc, close, children, footer, wide }: { title: string; desc?: ReactNode; close: () => void; children: ReactNode; footer: ReactNode; wide?: boolean }) {
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className={cn('gap-4', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {desc && <DialogDescription>{desc}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-3">{children}</div>
        <DialogFooter className="sm:flex-row sm:justify-end">{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const ErrorLine = ({ error }: { error: string | null }) =>
  error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null;

/* Cancel + primary pair used by every dialog. */
export function Actions({ close, busy, label, onGo, disabled, danger }: { close: () => void; busy: boolean; label: string; onGo: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <>
      <Button variant="secondary" onClick={close} disabled={busy}>Cancel</Button>
      <Button variant={danger ? 'destructive' : 'primary'} onClick={onGo} disabled={busy || disabled}>{busy ? 'Working…' : label}</Button>
    </>
  );
}
