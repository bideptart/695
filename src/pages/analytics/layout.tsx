import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Ic, McmIconSprite } from '@/components/mcm/icons';
import { SuspenseOutlet } from '@/components/custom/route-suspense';
import { useAnalyticsAccess } from './access';
import { ANALYTICS_ITEMS, PRODUCTS, itemForPath, subsOf, type AnalyticsItem, type ProductKey } from './nav';
import { NotForRole } from './kit/ui';
import '@/components/mcm/mcm-page.css';
import './analytics.css';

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

const SideLink = ({ item, own }: { item: AnalyticsItem; own: boolean }) => (
  <NavLink
    to={item.path}
    end={item.path === '/analytics'}
    className={({ isActive }) => `ab-link${isActive ? ' on' : ''}`}
  >
    <Ic n={item.icon} size={16} />
    <span>{own && item.ownLabel ? item.ownLabel : item.label}</span>
  </NavLink>
);

const SCOPE_CARD: Record<string, [string, string]> = {
  company: ['Whole company', 'Every office, group and person'],
  location: ['Your offices', 'People, queues and numbers at your offices'],
  group: ['Your groups', 'Members and queues of the groups you run'],
  self: ['Only your own', 'Your own calls and figures'],
};

const AnalyticsSidebar = () => {
  const { levelOf, reach, isAgent, productOn } = useAnalyticsAccess();
  const { pathname } = useLocation();
  const here = itemForPath(pathname);
  const [open, setOpen] = useState<Partial<Record<ProductKey, boolean>>>(readOpen);

  /* Opening a page in another product folds the others away, so the product
     you are in is always in view without scrolling. */
  useEffect(() => {
    if (here?.product && !open[here.product]) {
      const next = { [here.product]: true } as Partial<Record<ProductKey, boolean>>;
      setOpen(next);
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        /* per-browser convenience only */
      }
    }
  }, [here?.product]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (key: ProductKey) => {
    const next = { ...open, [key]: !open[key] };
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {
      /* per-browser convenience only */
    }
  };

  const visible = (items: AnalyticsItem[]) => items.filter((item) => levelOf(item) !== 'none');
  const top = visible(ANALYTICS_ITEMS.filter((i) => !i.product && !i.sub));
  const tail = ['Library', 'Settings'].map((sub) => ({ sub, items: visible(ANALYTICS_ITEMS.filter((i) => !i.product && i.sub === sub)) }));
  const [scopeTitle, scopeText] = SCOPE_CARD[reach];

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
                {p.key === 'captain' ? <small>{p.tag}</small> : null}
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
                        {s.sub === 'Live' ? 'right now' : s.sub === 'Records' ? 'logs' : s.sub === 'Activity' || s.sub === 'Performance' ? 'history' : ''}
                      </span>
                    </div>
                    {s.items.map((item) => (
                      <SideLink key={item.id} item={item} own={isAgent} />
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
            </div>
            {t.items.map((item) => (
              <SideLink key={item.id} item={item} own={isAgent} />
            ))}
          </div>
        ) : null,
      )}
      <div className="ab-foot">
        <div className="ab-scard">
          <span>You are seeing</span>
          <b>{scopeTitle}</b>
          <span>{scopeText}</span>
        </div>
      </div>
    </aside>
  );
};

/** On narrow screens the menu is one select above the page. */
const MobileNav = () => {
  const { levelOf, isAgent } = useAnalyticsAccess();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const here = itemForPath(pathname);
  const items = ANALYTICS_ITEMS.filter((i) => levelOf(i) !== 'none');
  const groupOf = (i: AnalyticsItem) => (i.product ? `${PRODUCTS.find((p) => p.key === i.product)?.label} · ${i.sub}` : i.sub || 'Analytics');
  const groups = Array.from(new Set(items.map(groupOf)));
  return (
    <div className="ab-mobnav">
      <Ic n="list" size={16} />
      <select aria-label="Analytics page" value={here?.path || '/analytics'} onChange={(e) => navigate(e.target.value)}>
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

const AnalyticsLayout = () => (
  <section className="mcm-page analytics-b">
    <McmIconSprite />
    <AnalyticsSidebar />
    <MobileNav />
    <div className="ab-main">
      <SuspenseOutlet />
    </div>
  </section>
);

export default AnalyticsLayout;

/**
 * Wraps each Analytics route: a page the person cannot open says so in plain
 * words, the same rule the sidebar uses to leave it out.
 */
export const AnalyticsGate = ({ id, children }: { id: string; children: ReactNode }) => {
  const { levelOf, capsReady } = useAnalyticsAccess();
  const item = useMemo(() => ANALYTICS_ITEMS.find((i) => i.id === id), [id]);
  if (!item) return null;
  /* Wait for the server's report list before refusing a page that needs one. */
  if (item.needs && !capsReady) return null;
  if (levelOf(item) === 'none') return <NotForRole title={item.label} />;
  return <>{children}</>;
};
