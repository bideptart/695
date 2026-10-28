/* Super Admin Licensing: shared pieces. Everything here only reads. */

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { cn } from '@/lib/utils';
import type { Org } from '@/lib/licensing/super-admin';
import { planNameIn, allPlans } from '@/lib/licensing/super-admin';

import { Chip, Empty, FilterSelect, inputCls } from '../parts-b/kit';

export const SA_BASE = '/admin-settings/licensing-admin';

export const SA_PAGES = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'organizations', label: 'Organizations' },
  { id: 'subscriptions', label: 'Subscriptions' },
  { id: 'base-plans', label: 'Base Plans' },
  { id: 'locations', label: 'Locations' },
  { id: 'license-assignment', label: 'License Assignment' },
  { id: 'add-ons', label: 'Add-ons' },
  { id: 'usage', label: 'Usage & Limits' },
  { id: 'billing-orders', label: 'Billing & Orders' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'reports', label: 'Reports' },
  { id: 'audit-log', label: 'Audit Log' },
] as const;
export type SaPageId = (typeof SA_PAGES)[number]['id'];

export interface SaData {
  orgs: Org[];
  today: string;
}
const Ctx = createContext<SaData>({ orgs: [], today: '' });
export const SaProvider = Ctx.Provider;
export const useSa = () => useContext(Ctx);

/* An address with filters in the query, so a number can link to the list it counts. */
export const saLink = (page: SaPageId, sub?: string | null, params?: Record<string, string | undefined>): string => {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v && v !== 'all') qs.set(k, v);
  const q = qs.toString();
  return `${SA_BASE}/${page}${sub ? `/${sub}` : ''}${q ? `?${q}` : ''}`;
};

/* A number that opens the list it counts. */
export const Num = ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
  <Link to={to} className={cn('font-semibold text-primary underline-offset-2 hover:underline focus-visible:underline', className)}>
    {children}
  </Link>
);

/* Filters kept in the address. */
export const useFilter = (keys: string[]) => {
  const [sp, setSp] = useSearchParams();
  const values: Record<string, string> = {};
  for (const k of keys) values[k] = sp.get(k) ?? (k === 'q' ? '' : 'all');
  const set = (k: string, v: string) =>
    setSp(
      (prev) => {
        const n = new URLSearchParams(prev);
        if (!v || v === 'all') n.delete(k);
        else n.set(k, v);
        return n;
      },
      { replace: true },
    );
  const active = keys.some((k) => values[k] !== (k === 'q' ? '' : 'all'));
  const clear = () => setSp({}, { replace: true });
  return { values, set, active, clear };
};

export const OrgSelect = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => {
  const { orgs } = useSa();
  return <FilterSelect label="Organization" id="f-org" value={value} onChange={onChange} options={[['all', 'All organizations'], ...orgs.map((o) => [o.org.id, o.org.name] as [string, string])]} />;
};

export const PlanSelect = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => {
  const { orgs } = useSa();
  return <FilterSelect label="Plan" id="f-plan" value={value} onChange={onChange} options={[['all', 'All plans'], ...allPlans(orgs).map((p) => [p.uuid, p.plan_name] as [string, string])]} />;
};

export const SearchBox = ({ value, onChange, label = 'Search' }: { value: string; onChange: (v: string) => void; label?: string }) => (
  <div className="grid gap-1">
    <label htmlFor="f-q" className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</label>
    <input id="f-q" type="search" value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputCls, 'min-w-[200px]')} placeholder="Type to search" />
  </div>
);

export const FilterBar = ({ children, active, clear, shown, total }: { children: ReactNode; active: boolean; clear: () => void; shown: number; total: number }) => (
  <div className="flex flex-wrap items-end gap-3 border-b border-gray-100 p-4">
    {children}
    <div className="ml-auto flex items-center gap-3 pb-1.5 text-xs text-gray-500">
      <span>
        Showing {shown} of {total}
      </span>
      {active ? (
        <button type="button" onClick={clear} className="font-semibold text-primary hover:underline">
          Clear filters
        </button>
      ) : null}
    </div>
  </div>
);

export const NoRows = ({ what }: { what: string }) => <Empty title={`No ${what} match`}>Change or clear the filters to see more.</Empty>;

export const STATUS_TONE: Record<string, 'good' | 'warn' | 'bad' | 'info' | 'mute'> = {
  Active: 'good',
  Trial: 'info',
  'On hold': 'warn',
  Restricted: 'warn',
  Suspended: 'bad',
  Closed: 'bad',
  Cancelling: 'warn',
  'No subscription': 'mute',
  assigned: 'good',
  invited: 'info',
  unassigned: 'mute',
  suspended: 'bad',
  paid: 'good',
  completed: 'good',
  pending: 'warn',
  due: 'warn',
  failed: 'bad',
  refunded: 'mute',
  void: 'mute',
  scheduled: 'info',
  requested: 'info',
  cancelled: 'mute',
  done: 'good',
  blocked: 'warn',
};
export const StatusChip = ({ s }: { s: string }) => <Chip tone={STATUS_TONE[s] ?? 'mute'}>{s.charAt(0).toUpperCase() + s.slice(1)}</Chip>;

/* A horizontal bar: width is a share of `max`. */
export const Bar = ({ value, max, tone = 'bg-primary' }: { value: number; max: number; tone?: string }) => (
  <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100" role="img" aria-label={`${value} of ${max}`}>
    <div className={cn('h-full rounded-full', tone)} style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%` }} />
  </div>
);

/* A stacked bar of named parts. */
export const Stack = ({ parts }: { parts: { label: string; value: number; tone: string }[] }) => {
  const total = parts.reduce((n, p) => n + p.value, 0);
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-gray-100" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
        {parts.map((p) => (total && p.value ? <div key={p.label} className={p.tone} style={{ width: `${(p.value / total) * 100}%` }} /> : null))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-1.5">
            <span className={cn('inline-block size-2 rounded-full', p.tone)} aria-hidden />
            {p.label} <b className="text-gray-900">{p.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
};

export const PageTitle = ({ title, sub }: { title: string; sub: string }) => (
  <div className="mb-4">
    <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
    <p className="text-sm text-gray-500">{sub}</p>
  </div>
);

export { planNameIn };

/* A one-row strip of figures, as on the guide. */
export const Strip = ({ items }: { items: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'bad' }[] }) => (
  <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
    {items.map((k) => (
      <div key={k.label} className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{k.label}</div>
        <div className={cn('mt-1 text-2xl font-bold', k.tone === 'good' ? 'text-emerald-700' : k.tone === 'bad' ? 'text-red-700' : 'text-gray-900')}>{k.value}</div>
        {k.sub ? <div className="text-xs text-gray-500">{k.sub}</div> : null}
      </div>
    ))}
  </div>
);

/* Ten rows a page, with Previous / Page n of m / Next. Goes back to page 1 when the rows change. */
export const PAGE_SIZE = 10;
export function usePaged<T>(rows: T[], key: string) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [key]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const p = Math.min(page, pages);
  return { rows: rows.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE), page: p, pages, setPage };
}
export const Pager = ({ page, pages, setPage }: { page: number; pages: number; setPage: (n: number) => void }) =>
  pages <= 1 ? null : (
    <div className="flex items-center justify-end gap-3 border-t border-gray-100 p-3 text-sm text-gray-600">
      <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-gray-300 px-3 py-1.5 font-semibold disabled:opacity-40">Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border border-gray-300 px-3 py-1.5 font-semibold disabled:opacity-40">Next</button>
    </div>
  );
