import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { getMonitoringLiveCalls, isActiveMonitoringCall } from '@/pages/monitoring/live-call-helpers';
import { callQueueCallbacksList } from '@/services/api';
import { Ic, McmIconSprite } from '@/components/mcm/icons';
import { SuspenseOutlet } from '@/components/custom/route-suspense';
import { useAnalyticsAccess } from './access';
import { ANALYTICS_ITEMS, PRODUCTS, itemForPath, subsOf, type AnalyticsItem, type ProductKey } from './nav';
import { NotForRole } from './kit/ui';
import '@/components/mcm/mcm-page.css';
import './analytics.css';
import { ExportProvider } from './kit/head-actions';
import { LibraryHooks } from './shared/library-hooks';
import { useWfOutCount } from './workforce/badge';
import { preloadPagesWhenIdle, warmPage } from './prefetch';
import { applyAnalyticsQueryDefaults, useHoldingPreviousFigures } from './speed';
import './workforce/workforce.css';

/**
 * The Analytics area: a product sidebar beside the page.
 *
 * Products fold away; the one holding the open page is always open. An item
 * the person cannot open (role, plan, permission, or a server report that is
 * not installed) is not drawn at all - a locked row only advertises what they
 * cannot have. Agents see their own labels (“My calls”, “My day”...), because
 * those pages show only their own figures.
 */

const OPEN_KEY = 'analytics:open-products';
const readOpen = (): Partial<Record<ProductKey, boolean>> => {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) || '{}');
  } catch {
    return {};
  }
};

type Badge = { n: number; tone: '' | 'w' | 'l' };

/* A link matches only its own address when another menu item's address extends
   it (/analytics/library vs /analytics/library/saved), so a parent page is not
   lit while one of its siblings is open. Detail pages that are not menu items
   (a queue's own page) still light their list page. */
const EXACT = new Set(
  ANALYTICS_ITEMS.filter((a) => ANALYTICS_ITEMS.some((b) => b !== a && b.path.startsWith(`${a.path}/`))).map((a) => a.path),
);

/* Pointing at or tabbing to a link fetches the page's code and its main figures (prefetch.ts). */
const SideLink = ({ item, own, badge }: { item: AnalyticsItem; own: boolean; badge?: Badge }) => {
  const client = useQueryClient();
  const warm = () => warmPage(item.id, client);
  return (
  <NavLink
    to={item.path}
    end={item.path === '/analytics' || EXACT.has(item.path)}
    className={({ isActive }) => `ab-link${isActive ? ' on' : ''}`}
    onMouseEnter={warm}
    onFocus={warm}
    onTouchStart={warm}
  >
    <Ic n={item.icon} size={16} />
    <span>{own && item.ownLabel ? item.ownLabel : item.label}</span>
    {badge && badge.n > 0 ? <span className={`ab-b ${badge.tone}`}>{badge.n}</span> : null}
  </NavLink>
  );
};

/* Live counts beside the live pages: calls in progress, callers waiting in a
   queue and callers keeping their place for a callback. The first two come
   from the socket feed the app already holds open; callbacks are not on a
   channel, so the queue service's ledger is read every 30 seconds, and only
   for people who can open the Callbacks page. */
const useSideBadges = (callbacksOn: boolean, wfOn: boolean): Record<string, Badge> => {
  const { liveCalls, eventLiveCallsData } = useSocketEvents();
  const active = useMemo(
    () => getMonitoringLiveCalls(liveCalls, eventLiveCallsData).filter(isActiveMonitoringCall),
    [liveCalls, eventLiveCallsData],
  );
  const waiting = active.filter((c: any) => c?.status === 'waiting').length;
  const { data: callbacks = 0 } = useQuery({
    queryKey: ['analyticsSideCallbacks'],
    queryFn: () => callQueueCallbacksList({}),
    select: (res: any) => Number(res?.data?.data?.result?.count) || 0,
    refetchInterval: 30000,
    enabled: callbacksOn,
    retry: false,
  });
  const wfOut = useWfOutCount(wfOn);
  return {
    'phone-live': { n: active.length, tone: 'l' },
    'cc-monitoring': { n: active.length, tone: 'l' },
    'cc-queues-live': { n: waiting, tone: 'w' },
    'cc-callbacks': { n: callbacksOn ? callbacks : 0, tone: '' },
    /* People out of adherence now: today's published schedules against the duty list the header already holds. */
    'wf-rta': { n: wfOut, tone: 'w' },
  };
};

const AnalyticsSidebar = () => {
  const { levelOf, isAgent, productOn } = useAnalyticsAccess();
  const { pathname } = useLocation();
  const here = itemForPath(pathname);
  const [open, setOpen] = useState<Partial<Record<ProductKey, boolean>>>(readOpen);

  /* Opening a page in another product folds the others away, so the product
     you are in is always in view without scrolling. On the first page the
     products left open last time stay open, unless the current one is shut. */
  const lastProduct = useRef<{ product?: ProductKey } | null>(null);
  useEffect(() => {
    const prev = lastProduct.current;
    lastProduct.current = { product: here?.product };
    const moved = prev !== null && here?.product !== prev.product;
    if (here?.product && (moved || !open[here.product])) {
      const next = { [here.product]: true } as Partial<Record<ProductKey, boolean>>;
      setOpen(next);
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        /* per-browser convenience only */
      }
    }
  }, [here?.product]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Once idle, the code of the open product's pages (and Overview, Dashboards,
     Library) is fetched, so moving between them does not wait for it. */
  const preloadIds = ANALYTICS_ITEMS.filter(
    (i) => !i.hidden && levelOf(i) !== 'none' && (!i.product || i.product === here?.product),
  )
    .map((i) => i.id)
    .join(',');
  useEffect(() => preloadPagesWhenIdle(preloadIds ? preloadIds.split(',') : []), [preloadIds]);

  const toggle = (key: ProductKey) => {
    const next = { ...open, [key]: !open[key] };
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {
      /* per-browser convenience only */
    }
  };

  const visible = (items: AnalyticsItem[]) => items.filter((item) => !item.hidden && levelOf(item) !== 'none');
  const top = visible(ANALYTICS_ITEMS.filter((i) => !i.product && !i.sub));
  const tail = ['Library', 'Settings'].map((sub) => ({ sub, items: visible(ANALYTICS_ITEMS.filter((i) => !i.product && i.sub === sub)) }));
  const badges = useSideBadges(
    levelOf(ANALYTICS_ITEMS.find((i) => i.id === 'cc-callbacks')) !== 'none',
    !isAgent && levelOf(ANALYTICS_ITEMS.find((i) => i.id === 'wf-rta')) !== 'none',
  );

  return (
    <aside className="ab-side" aria-label="Analytics menu">
      <div className="ab-grp">
        {top.map((item) => (
          <SideLink key={item.id} item={item} own={isAgent} />
        ))}
      </div>
      {PRODUCTS.filter((p) => productOn(p.key)).map((p) => {
        const subs = subsOf(p.key)
          .map((sub) => ({ sub, items: visible(ANALYTICS_ITEMS.filter((i) => i.product === p.key && i.sub === sub)) }))
          .filter((s) => s.items.length);
        if (!subs.length) return null;
        const count = subs.reduce((n, s) => n + s.items.length, 0);
        const isOpen = !!open[p.key];
        return (
          <div key={p.key} className={`ab-prod${isOpen ? ' open' : ''}${here?.product === p.key ? ' here' : ''}`}>
            <button type="button" className="ab-pbtn" aria-expanded={isOpen} onClick={() => toggle(p.key)}>
              <span className={`ab-pi ${p.key}`}>
                <Ic n={p.icon} size={16} />
              </span>
              <span className="ab-pl">
                <b>{p.label}</b>
                {p.key === 'captain' || p.key === 'wfm' ? <small>{p.tag}</small> : null}
              </span>
              <span className="ab-pc">{count}</span>
              <span className="ab-pch">
                <Ic n="chev" size={12} />
              </span>
            </button>
            {isOpen ? (
              <div className="ab-pbody">
                {subs.map((s) => (
                  <div className="ab-grp" key={s.sub}>
                    <div className="ab-gh">
                      <span>{s.sub}</span>
                      <span className="k">
                        {s.sub === 'Live' ? 'right now' : s.sub === 'Records' ? 'logs' : s.sub === 'Activity' || s.sub === 'Performance' ? 'history' : s.sub === 'Planning' ? 'schedules' : ''}
                      </span>
                    </div>
                    {s.items.map((item) => (
                      <SideLink key={item.id} item={item} own={isAgent} badge={badges[item.id]} />
                    ))}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
      {tail.map((t) =>
        t.items.length ? (
          <div className="ab-grp" key={t.sub}>
            <div className="ab-gh">
              <span>{t.sub}</span>
              {t.sub === 'Library' ? <span className="k">find &amp; send</span> : null}
            </div>
            {t.items.map((item) => (
              <SideLink key={item.id} item={item} own={isAgent} />
            ))}
          </div>
        ) : null,
      )}
    </aside>
  );
};

/** On narrow screens the menu is one select above the page. */
const MobileNav = () => {
  const { levelOf, isAgent } = useAnalyticsAccess();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const here = itemForPath(pathname);
  const items = ANALYTICS_ITEMS.filter((i) => !i.hidden && levelOf(i) !== 'none');
  const groupOf = (i: AnalyticsItem) => (i.product ? `${PRODUCTS.find((p) => p.key === i.product)?.label} · ${i.sub}` : i.sub || 'Analytics');
  const groups = Array.from(new Set(items.map(groupOf)));
  return (
    <div className="ab-mobnav">
      <Ic n="list" size={16} />
      <select
        aria-label="Analytics page"
        value={(here?.hidden ? items.find((i) => i.product === here.product && i.sub === here.sub)?.path : here?.path) || '/analytics'}
        onChange={(e) => navigate(e.target.value)}
      >
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {items
              .filter((i) => groupOf(i) === g)
              .map((i) => (
                <option key={i.id} value={i.path}>
                  {isAgent && i.ownLabel ? i.ownLabel : i.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
};

const AnalyticsLayout = () => {
  const client = useQueryClient();
  /* Before any page asks: how long Analytics figures are kept (speed.ts). */
  applyAnalyticsQueryDefaults(client);
  /* New dates chosen: the last dates' figures stay up, dimmed and said so, until the new ones arrive. */
  const holding = useHoldingPreviousFigures(client);
  return (
    <section className="mcm-page analytics-b">
      <McmIconSprite />
      <LibraryHooks />
      <AnalyticsSidebar />
      <MobileNav />
      <div className={`ab-main${holding ? ' ab-holding' : ''}`} aria-busy={holding || undefined}>
        {holding ? (
          <div className="ab-holding-bar" role="status">
            <span>Updating the figures for the dates you chose…</span>
          </div>
        ) : null}
        <ExportProvider>
          <SuspenseOutlet />
        </ExportProvider>
      </div>
    </section>
  );
};

export default AnalyticsLayout;

/**
 * Wraps each Analytics route: a page the person cannot open says so in plain
 * words, the same rule the sidebar uses to leave it out.
 */
export const AnalyticsGate = ({ id, children }: { id: string; children: ReactNode }) => {
  const { levelOf } = useAnalyticsAccess();
  const item = useMemo(() => ANALYTICS_ITEMS.find((i) => i.id === id), [id]);
  if (!item) return null;
  if (levelOf(item) === 'none') return <NotForRole title={item.label} />;
  return <>{children}</>;
};
