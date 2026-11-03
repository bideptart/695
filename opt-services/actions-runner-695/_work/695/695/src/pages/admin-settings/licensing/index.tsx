/* Licensing: the shell.

   Loads one snapshot for the signed-in person, picks the tab from the address
   (/admin-settings/licensing/:tab?/:sub?), renders that tab's default export
   with the TabProps contract, and hosts the shared dialogs. Tabs and dialogs are
   separate modules found with import.meta.glob, so a file that does not exist
   yet shows "coming soon" instead of breaking the build. */

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type LazyExoticComponent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useUser } from '@/hooks/use-user';
import { toast } from 'react-toastify';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { ActionResult, LicensingApi, LicensingSnapshot } from '@/lib/licensing/types';

import DemoBar from './demo-bar';
import { TAB_LOADERS, forgetOtherPeople, mem, prefetchBilling, type TabModule } from './memory';
import { takeResume } from '@/lib/return-after-payment';
import { BILLING_BASE, slugOf, tabOfSlug, tabSlugFromPath } from './slugs';
import { licensingServerAnswers } from './listed';
import { loadDriver, type Driver } from './driver';
import { Banner, GetStarted, Header, SummaryCard } from './shell-parts';
import { LICENSING_TABS, type DialogProps, type LicensingDialog } from './tab-props';
import { SubTabs } from './parts-b/kit';
import { InfoTip } from './parts-b/info-tip';


/* Tabs written before the flag existed that draw their own row. */
const DRAWS_OWN_SUBTABS = new Set(['license-assignment', 'usage', 'billing-orders', 'cost-centres']);

const DIALOG_LOADERS = import.meta.glob('./dialogs/*.tsx') as Record<string, () => Promise<{ default: ComponentType<DialogProps<never>> }>>;

const BASE = BILLING_BASE;

const dialogCache = new Map<string, LazyExoticComponent<ComponentType<DialogProps<never>>>>();
const dialogFor = (type: string) => {
  const loader = DIALOG_LOADERS[`./dialogs/${type}.tsx`];
  if (!loader) return null;
  let c = dialogCache.get(type);
  if (!c) {
    c = lazy(loader);
    dialogCache.set(type, c);
  }
  return c;
};

const ComingSoon = ({ what }: { what: string }) => (
  <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center">
    <div className="text-base font-semibold text-gray-900">{what}</div>
    <p className="mt-1 text-sm text-gray-500">This screen is coming soon.</p>
  </div>
);

/* No placeholder blocks: a small spinner and a word, which never flash a coloured
   shape before the data arrives. */
/* A request that has not answered after this long is treated as failed, so the page
   can say so and offer Try again instead of waiting for ever. */
const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => window.setTimeout(() => rej(new Error('The server did not answer in time')), ms))]);

/* While something is still on its way the page shows nothing, not a half-built
   screen or a "Loading…" line; a load that stalls is explained further down. */
const Loading = () => <div className="min-h-[60vh]" aria-busy="true" />;

export default function LicensingPage() {
  const params = useParams();
  const { pathname } = useLocation();
  const tabSlug = tabSlugFromPath(pathname);
  const navigate = useNavigate();

  const { user } = useUser();
  const uid = String(user?.user_info?.uuid ?? '');
  forgetOtherPeople(uid);
  const [driver, setDriver] = useState<Driver | null>(mem.driver);
  const [snap, setSnapState] = useState<LicensingSnapshot | null>(mem.snap);
  const setSnap = useCallback((s: LicensingSnapshot | null) => {
    mem.snap = s;
    setSnapState(s);
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState<LicensingDialog | null>(null);
  const [loaded, setLoaded] = useState<{ id: string; mod: TabModule | null } | null>(() => {
    const first = tabOfSlug(tabSlug) || 'my-plans';
    return mem.tabs.has(first) ? { id: first, mod: mem.tabs.get(first) ?? null } : null;
  });
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (mem.driver) return;
    let cancel = false;
    loadDriver()
      .then((d) => {
        mem.driver = d;
        if (!cancel) setDriver(d);
      })
      .catch(() => !cancel && setError('Licensing could not start.'));
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!driver) return;
    let cancel = false;
    setError(null);
    withTimeout(driver.api.load(), 25000)
      .then((s) => {
        mem.snap = s;
        if (!cancel) setSnap(s);
      })
      .catch(async (e: unknown) => {
        const r = (e as { response?: { status?: number; data?: { message?: string; error?: string; code?: string } } }).response;
        const status = r?.status ?? 0;
        const serverSays = r?.data?.message || r?.data?.error || (e as { message?: string }).message || '';
        const installed = await licensingServerAnswers();
        if (cancel || mem.snap) return; // a refresh that fails keeps what is already on screen
        /* Say what the server said, so a failure can be read and reported exactly. */
        const detail = `${status ? `Server answered ${status}` : 'No answer from the server'}${serverSays ? `: ${serverSays}` : ''}.`;
        setError(
          !installed && (status === 404 || status === 0)
            ? `Licensing is not switched on for this server yet. Your plan, invoices and payments are still available under Billing. ${detail}`
            : status === 401
              ? 'Your session has ended. Sign in again to open Licensing.'
              : `Licensing could not be loaded. ${detail}`,
        );
      });
    return () => {
      cancel = true;
    };
  }, [driver, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  /* Back from adding credits or a card: read the balance again and open the dialog that was open,
     with what was typed (lib/return-after-payment). Once only. */
  const resumed = useRef(false);
  useEffect(() => {
    if (!snap || !driver || resumed.current) return;
    const back = takeResume('licensing-dialog');
    if (!back) return;
    resumed.current = true;
    const reopen = () => setDialog(back.payload as LicensingDialog);
    driver.api
      .load()
      .then((fresh) => {
        mem.snap = fresh;
        setSnap(fresh);
        reopen();
        toast.success('Payment set up. Carry on where you left off.');
      })
      .catch(reopen);
  }, [snap, driver]);
  const api: LicensingApi | null = driver?.api ?? null;

  const apply = useCallback((r: ActionResult) => {
    if (r.ok) {
      setSnap(r.snapshot);
      toast.success(r.message);
    } else {
      toast.error(r.message);
    }
  }, []);

  /* The tabs this person may open. A Super Admin sees them all, read only. */
  const role = snap?.me.role;
  const tabs = useMemo(() => LICENSING_TABS.filter((t) => !role || role === 'super_admin' || (t.roles as readonly string[]).includes(role)), [role]);
  const tabId = tabs.find((t) => t.id === tabOfSlug(tabSlug))?.id ?? tabs[0]?.id ?? 'my-plans';
  const sub = params.sub ?? null;

  /* An address for a tab this role may not open is replaced by the first one. */
  useEffect(() => {
    if (snap && tabSlug && tabSlug !== slugOf(tabId)) navigate(`${BASE}/${slugOf(tabId)}`, { replace: true });
  }, [snap, tabSlug, tabId, navigate]);

  /* A tab that has not arrived after a few seconds is asked for again once; if it
     is still missing the page says so and offers a reload, instead of showing
     "Loading…" for ever. */
  const [stalled, setStalled] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (loaded?.id === tabId) {
      setStalled(false);
      return;
    }
    const retry = window.setTimeout(() => setAttempt((n) => (n < 1 ? n + 1 : n)), 6000);
    const stall = window.setTimeout(() => {
      setStalled(true);
       
      console.warn('[billing] tab did not load', { tabId, tabSlug, loadedId: loaded?.id ?? null, hasLoader: Boolean(TAB_LOADERS[`./tabs/${tabId}.tsx`]), attempt });
    }, 12000);
    return () => {
      window.clearTimeout(retry);
      window.clearTimeout(stall);
    };
  }, [loaded, tabId, tabSlug, attempt]);

  useEffect(() => {
    let cancel = false;
    const loader = TAB_LOADERS[`./tabs/${tabId}.tsx`];
    if (mem.tabs.has(tabId)) {
      setLoaded({ id: tabId, mod: mem.tabs.get(tabId) ?? null });
      return;
    }
    if (!loader) {
      setLoaded({ id: tabId, mod: null });
      return;
    }
    loader()
      .then((m) => {
        mem.tabs.set(tabId, m);
        if (!cancel) setLoaded({ id: tabId, mod: m });
      })
      .catch(() => !cancel && setLoaded({ id: tabId, mod: null }));
    return () => {
      cancel = true;
    };
  }, [tabId, attempt]);

  /* Once the data is on screen, make sure every other tab is ready too. */
  useEffect(() => {
    if (snap) void prefetchBilling(uid);
  }, [snap, uid]);

  const go = useCallback((tab: string, to?: string) => navigate(`${BASE}/${slugOf(tab)}${to ? `/${to}` : ''}`), [navigate]);
  const setSub = useCallback((to: string) => navigate(`${BASE}/${slugOf(tabId)}/${to}`), [navigate, tabId]);
  const openDialog = useCallback((d: LicensingDialog) => setDialog(d), []);

  const label = LICENSING_TABS.find((t) => t.id === tabId)?.label ?? tabId;
  const mod = loaded?.id === tabId ? loaded.mod : null;
  const ready = loaded?.id === tabId;
  const subTabs = (snap && mod?.subTabsFor ? mod.subTabsFor(snap.me.role) : mod?.subTabs) ?? [];
  const showSubRow = !!mod && subTabs.length > 0 && !mod.rendersOwnSubTabs && !DRAWS_OWN_SUBTABS.has(tabId);
  const activeSub = sub && subTabs.some((t) => t.id === sub) ? sub : (subTabs[0]?.id ?? '');

  const Tab = mod?.default;
  const Dlg = dialog && snap ? dialogFor(dialog.type) : null;

  return (
    <TooltipProvider delayDuration={150}>
      <section className="mcm-adminpage" data-testid="licensing-shell">
        <Header
          title={label || 'Billing'}
          info={
            tabId === 'cost-centres' ? (
              <InfoTip label="What cost centres are" id="cc-info">
                <b className="text-gray-900">Cost centres split costs for your reports. They don’t change your invoice.</b> Nothing here changes what is charged, the tax, or who is billed.
                {snap && snap.me.role !== 'owner' ? ' Only the Account Owner changes them; you can read them and run the reports.' : ''}
              </InfoTip>
            ) : undefined
          }
        />
        <div className="mcm-adminpage-body">
        {driver?.demo ? <DemoBar demo={driver.demo} s={snap} reload={reload} /> : null}

        {error ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
            <div className="font-semibold">{error}</div>
            <Button className="mt-3" size="sm" variant="outline" onClick={reload}>
              Try again
            </Button>
          </div>
        ) : !snap || !api ? (
          <Loading />
        ) : !snap.org.subscribed ? (
          <GetStarted s={snap} />
        ) : (
          <>
            <SummaryCard s={snap} />
            <Banner s={snap} go={go} />
            <div>
              <main className="min-w-0" aria-label={label}>
                {showSubRow ? <SubTabs tabs={subTabs} value={activeSub} onChange={setSub} /> : null}
                {!ready ? (
                  stalled ? (
                    <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
                      <div className="font-semibold">This screen is taking longer than usual to open.</div>
                      <div className="mt-1">Screen: {label}. Your data is safe. Reload the page to try again.</div>
                      <Button className="mt-3" size="sm" variant="outline" onClick={() => window.location.reload()}>
                        Reload
                      </Button>
                    </div>
                  ) : (
                    <Loading />
                  )
                ) : Tab ? (
                  <Suspense fallback={<Loading />}>
                    <Tab s={snap} api={api} apply={apply} go={go} sub={sub} setSub={setSub} openDialog={openDialog} />
                  </Suspense>
                ) : (
                  <ComingSoon what={label} />
                )}
              </main>
            </div>
          </>
        )}

        {dialog && snap && api ? (
          Dlg ? (
            <Suspense fallback={null}>
              <Dlg s={snap} api={api} apply={apply} dialog={dialog as never} close={() => setDialog(null)} />
            </Suspense>
          ) : (
            <Dialog open onOpenChange={(o) => !o && setDialog(null)}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Coming soon</DialogTitle>
                  <DialogDescription>This dialog is not ready yet.</DialogDescription>
                </DialogHeader>
                <div className="flex justify-end">
                  <Button variant="outline" onClick={() => setDialog(null)}>
                    Close
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          )
        ) : null}
        </div>
      </section>
    </TooltipProvider>
  );
}
