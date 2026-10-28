/* Super Admin Licensing: the shell.

   Read only. Loads every organization's snapshot through SuperAdminApi and shows
   twelve pages from the address /admin-settings/licensing-admin/:page?/:sub?.
   There is no buy, change, assign or refund control anywhere in this folder.
   Access: the server refuses anyone but a Super Admin; this screen also hides
   itself from other roles, and in a non-production demo build it reads the
   in-memory sample organizations. */

import { useEffect, useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';

import AccessDenied from '@/components/access-denied';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useUser } from '@/hooks/use-user';
import { todayOf, type Org } from '@/lib/licensing/super-admin';
import { cn } from '@/lib/utils';

import { loadDriver } from '../driver';
import { Note } from '../parts-b/kit';
import { SA_BASE, SA_PAGES, SaProvider, type SaPageId } from './common';
import { AddOns, LicenseAssignment, Locations, Usage } from './pages-b';
import { BasePlans, Dashboard, Organizations, Subscriptions } from './pages-a';
import { AuditLog, BillingOrders, Invoices, Reports } from './pages-c';

const SUPER_ROLES = ['SUPER-ADMIN', 'SUPER_ADMIN', 'SUPERADMIN'];

export default function SuperAdminLicensing() {
  const { page, sub } = useParams();
  const navigate = useNavigate();
  const { user } = useUser();
  const role = String(user?.user_info?.role ?? '').toUpperCase();
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [demo, setDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancel = false;
    setError(null);
    loadDriver()
      .then(async (d) => {
        const api = d.api as unknown as { organizations?: () => Promise<Org[]> };
        if (!api.organizations) throw new Error('unsupported');
        const list = await api.organizations();
        if (!cancel) {
          setDemo(Boolean(d.demo));
          setOrgs(list);
        }
      })
      .catch(() => !cancel && setError('The organizations could not be loaded. Only a Super Admin may read them.'));
    return () => {
      cancel = true;
    };
  }, [tick]);

  const allowed = demo || SUPER_ROLES.includes(role);
  const id = (SA_PAGES.find((p) => p.id === page)?.id ?? 'dashboard') as SaPageId;
  const setSub = (s: string) => navigate(`${SA_BASE}/${id}/${s}`);

  if (orgs && !allowed) return <AccessDenied section="Super Admin Licensing" />;

  return (
    <div className="h-full min-h-0 w-full overflow-y-auto overflow-x-hidden" data-testid="licensing-super-admin-scroll">
    <div className="mx-auto w-full max-w-[1320px] p-4 pb-16 md:p-6 md:pb-20" data-testid="licensing-super-admin">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold text-gray-900">Licensing, all organizations</h1>
        <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700">View only</span>
      </div>
      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
          <div className="font-semibold">{error}</div>
          <Button className="mt-3" size="sm" variant="outline" onClick={() => setTick((t) => t + 1)}>Try again</Button>
        </div>
      ) : !orgs ? (
        <div className="space-y-3" aria-busy="true"><Skeleton className="bg-slate-200 h-24 w-full" /><Skeleton className="bg-slate-200 h-64 w-full" /></div>
      ) : (
        <SaProvider value={{ orgs, today: todayOf(orgs) }}>
          {demo ? <div className="mb-3"><Note>Sample organizations (preview build). Nothing here is real data.</Note></div> : null}
          <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
            <nav aria-label="Super Admin Licensing" className="md:sticky md:top-4 md:self-start">
              <ul className="flex gap-1 overflow-x-auto md:flex-col">
                {SA_PAGES.map((p) => (
                  <li key={p.id}>
                    <NavLink
                      to={`${SA_BASE}/${p.id}`}
                      className={() => cn('block whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium', id === p.id ? 'bg-blue-50 text-primary' : 'text-gray-700 hover:bg-gray-50')}
                      aria-current={id === p.id ? 'page' : undefined}
                    >
                      {p.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </nav>
            <main className="min-w-0" aria-label={SA_PAGES.find((p) => p.id === id)?.label}>
              {id === 'dashboard' ? <Dashboard />
                : id === 'organizations' ? <Organizations />
                : id === 'subscriptions' ? <Subscriptions sub={sub ?? null} setSub={setSub} />
                : id === 'base-plans' ? <BasePlans />
                : id === 'locations' ? <Locations />
                : id === 'license-assignment' ? <LicenseAssignment />
                : id === 'add-ons' ? <AddOns sub={sub ?? null} setSub={setSub} />
                : id === 'usage' ? <Usage />
                : id === 'billing-orders' ? <BillingOrders sub={sub ?? null} setSub={setSub} />
                : id === 'invoices' ? <Invoices />
                : id === 'reports' ? <Reports sub={sub ?? null} setSub={setSub} />
                : <AuditLog />}
            </main>
          </div>
        </SaProvider>
      )}
    </div>
    </div>
  );
}
