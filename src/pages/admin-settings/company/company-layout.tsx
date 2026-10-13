/* The frame around every Company Rules section — the owner's prototype of
 * 12 Oct 2026.
 *
 * Each section is still its own route (linkable, reloadable, its own
 * permission), built from the one table in company-sections.ts. What the frame
 * adds on top of them:
 *
 * - the header: trail, settings search, title, the save status, and the one
 *   Save / Discard pair for the whole area (rules-kit/save-registry.tsx);
 * - three areas (Calls & communication, Contact centre, Administration), each
 *   showing only its own tabs, so seventeen tabs never share one scrolling row;
 * - a prompt before leaving a tab that holds unsaved edits, and before closing
 *   the browser tab;
 * - the section's heading and sentence, an "On this page" list for long
 *   sections, and the footer line.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Link,
  Outlet,
  useBlocker,
  useLocation,
  useNavigate,
  type BlockerFunction,
} from 'react-router-dom';
import { AlertCircle, Check, CheckCircle2, Search, Users } from 'lucide-react';

import { Crumbs } from '@/components/mcm/crumbs';
import { handleAlert } from '@/lib/utils';
import {
  COMPANY_AREAS,
  COMPANY_ROOT,
  COMPANY_RULES_PATH,
  COMPANY_SECTIONS,
  type CompanyArea,
  type CompanySection,
} from './company-sections';
import { CompanySaveProvider, CrSeg, CrStatus, useCompanySave } from './rules-kit';
import { ReviewDrawer, UnsavedDialog } from './rules-kit/frame-overlays';

import '@/components/mcm/mcm-page.css';

/* A slug turned back into words, for a screen nested inside a section. */
const humanise = (slug: string) => slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

/* A record's id, not a place with a name: left out of the trail. */
const IS_ID = /^\d+$|^[0-9a-f]{8}-[0-9a-f]{4}-/i;

const sectionOf = (pathname: string): CompanySection | undefined => {
  const rest = pathname.startsWith(`${COMPANY_ROOT}/`)
    ? pathname.slice(COMPANY_ROOT.length + 1)
    : '';
  const first = rest.split('/')[0];
  return COMPANY_SECTIONS.find((s) => s.path === first);
};

const ago = (ts: number) => {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
};

/* Scrolls to a `data-setting` block inside the panel and flashes it. The
   section may still be loading, so it looks for a few seconds. */
const focusSetting = (root: HTMLElement | null, id: string) => {
  let tries = 0;
  const seek = () => {
    const node = root?.querySelector<HTMLElement>(`[data-setting="${CSS.escape(id)}"]`);
    if (node) {
      node.scrollIntoView({ block: 'start', behavior: 'smooth' });
      node.classList.remove('cr-flash');
      void node.offsetWidth;
      node.classList.add('cr-flash');
      window.setTimeout(() => node.classList.remove('cr-flash'), 2000);
    } else if (tries++ < 50) {
      window.setTimeout(seek, 80);
    }
  };
  seek();
};

/* ---------- settings search --------------------------------------------- */

interface SearchHit {
  path: string;
  id: string | null;
  label: string;
  sub: string;
}

const SEARCH_ENTRIES: (SearchHit & { kw: string })[] = COMPANY_SECTIONS.flatMap((s) => [
  { path: s.path, id: null, label: s.label, sub: 'Section', kw: s.desc },
  ...s.settings.map((setting) => ({
    path: s.path,
    id: setting.id,
    label: setting.label,
    sub: s.label,
    kw: setting.keywords ?? '',
  })),
]);

const SettingsSearch = ({ onPick }: { onPick: (hit: SearchHit) => void }) => {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);

  const hits = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    return SEARCH_ENTRIES.filter((e) =>
      `${e.label} ${e.sub} ${e.kw}`.toLowerCase().includes(needle),
    )
      .sort(
        (a, b) =>
          Number(b.label.toLowerCase().startsWith(needle)) -
          Number(a.label.toLowerCase().startsWith(needle)),
      )
      .slice(0, 9);
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const pick = (hit: SearchHit) => {
    setOpen(false);
    setQ('');
    onPick(hit);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false);
      (e.target as HTMLInputElement).blur();
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length) {
      e.preventDefault();
      setSel((s) => (s + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length);
    } else if (e.key === 'Enter' && hits[sel]) {
      e.preventDefault();
      pick(hits[sel]);
    }
  };

  const showList = open && q.trim().length > 0;
  return (
    <div className="cr-search" ref={wrap}>
      <Search size={14} aria-hidden />
      <input
        type="text"
        placeholder="Search settings…"
        aria-label="Search settings"
        role="combobox"
        aria-expanded={showList}
        aria-controls="cr-search-list"
        autoComplete="off"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setSel(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
      />
      {showList ? (
        <ul className="cr-search-list" id="cr-search-list" role="listbox">
          {hits.length ? (
            hits.map((hit, i) => (
              <li
                key={`${hit.path}-${hit.id ?? ''}`}
                role="option"
                aria-selected={i === sel}
                className={i === sel ? 'on' : undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(hit);
                }}
              >
                <b>{hit.label}</b>
                <small>{hit.sub}</small>
              </li>
            ))
          ) : (
            <li className="none">No settings match “{q}”</li>
          )}
        </ul>
      ) : null}
    </div>
  );
};

/* ---------- "On this page" ---------------------------------------------- */

interface RailItem {
  id: string;
  label: string;
}

/* Built from the section's own blocks once it has rendered: the top-level
   `.cr-sect` headings, or failing three of those, its top-level cards. A
   section therefore gets the list without doing anything, and a short one
   (fewer than three blocks) gets none. */
const readRail = (root: HTMLElement): RailItem[] => {
  const picks: [string, string][] = [
    ['.cr-sect[data-setting]', '.cr-sect-name'],
    ['.cr-card[data-setting]', '.cr-card-t'],
  ];
  for (const [sel, labelSel] of picks) {
    const nodes = Array.from(root.querySelectorAll<HTMLElement>(sel)).filter(
      (n) => !n.parentElement?.closest(sel),
    );
    const items = nodes
      .map((n) => ({
        id: n.dataset.setting ?? '',
        label: (n.querySelector(labelSel)?.firstChild?.textContent ?? '').trim(),
      }))
      .filter((x) => x.id && x.label);
    if (items.length >= 3) return items;
  }
  return [];
};

const usePageRail = (
  root: React.RefObject<HTMLDivElement | null>,
  scroller: React.RefObject<HTMLDivElement | null>,
  key: string,
) => {
  const [items, setItems] = useState<RailItem[]>([]);
  const [current, setCurrent] = useState(0);
  const pinned = useRef<{ i: number; y: number | null } | null>(null);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    let t = 0;
    const read = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const next = readRail(node);
        setItems((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      }, 120);
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(node, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      window.clearTimeout(t);
    };
  }, [root, key]);

  /* The line that decides "the block being read" travels from the top of the
     panel (scrolled to the top) to its bottom (scrolled to the end), so on a
     short page every block still gets its turn. */
  useEffect(() => {
    const sc = scroller.current;
    if (!sc || items.length < 3) return;
    const update = () => {
      if (pinned.current) {
        if (pinned.current.y != null && Math.abs(sc.scrollTop - pinned.current.y) > 30)
          pinned.current = null;
        else {
          setCurrent(pinned.current.i);
          return;
        }
      }
      const box = sc.getBoundingClientRect();
      const max = sc.scrollHeight - sc.clientHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, sc.scrollTop / max)) : 0;
      const line = box.top + 32 + p * Math.max(0, box.height - 56);
      let cur = 0;
      items.forEach((item, i) => {
        const n = root.current?.querySelector(`[data-setting="${CSS.escape(item.id)}"]`);
        if (n && n.getBoundingClientRect().top <= line) cur = i;
      });
      setCurrent(cur);
    };
    update();
    sc.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      sc.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [items, root, scroller]);

  const select = (i: number) => {
    pinned.current = { i, y: null };
    setCurrent(i);
    window.setTimeout(() => {
      if (pinned.current?.i === i) pinned.current.y = scroller.current?.scrollTop ?? 0;
    }, 900);
  };

  return { items: items.length >= 3 ? items : [], current, select };
};

/* ---------- the frame ---------------------------------------------------- */

const CompanyFrame = () => {
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const save = useCompanySave();
  const { units, status, savedAt, saveAll, discardAll, problem, clearProblem } = save;

  const section = sectionOf(pathname);
  const area: CompanyArea = section?.area ?? 'calls';
  const dirtyUnits = units.filter((u) => u.dirty);
  const anyDirty = dirtyUnits.length > 0;

  const panelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const rail = usePageRail(panelRef, scrollRef, pathname);

  /* Which tab was last open in each area, so switching areas returns there. */
  const lastInArea = useRef<Partial<Record<CompanyArea, string>>>({});
  if (section) lastInArea.current[section.area] = section.path;

  /* The trail below Company Rules, read off the address. */
  const trail = useMemo(() => {
    const rest = pathname.startsWith(`${COMPANY_ROOT}/`)
      ? pathname.slice(COMPANY_ROOT.length + 1)
      : '';
    let href = COMPANY_ROOT;
    return rest
      .split('/')
      .filter((segment) => segment && !IS_ID.test(segment))
      .map((segment) => {
        href += `/${segment}`;
        return {
          to: href,
          label: COMPANY_SECTIONS.find((s) => s.path === segment)?.label ?? humanise(segment),
        };
      });
  }, [pathname]);

  /* Leaving a tab (or the area) with edits in it asks first. */
  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      ({ currentLocation, nextLocation }) =>
        anyDirty && currentLocation.pathname !== nextLocation.pathname,
      [anyDirty],
    ),
  );
  useEffect(() => {
    if (!anyDirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [anyDirty]);

  /* A new tab opens at its top, or at the setting the search picked. */
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    const target = (state as { crFocus?: string } | null)?.crFocus;
    if (target) focusSetting(panelRef.current, target);
  }, [pathname, state]);

  /* A unit that refused to save is scrolled to and explained. */
  useEffect(() => {
    if (!problem) return;
    handleAlert({ text: problem.message, type: 'error' });
    const anchor = problem.unit.anchor;
    if (anchor) focusSetting(panelRef.current, anchor);
    clearProblem();
  }, [problem, clearProblem]);

  const doSave = useCallback(async () => {
    if (!anyDirty || status === 'saving') return false;
    return saveAll();
  }, [anyDirty, status, saveAll]);

  /* Ctrl/Cmd+S saves, as the prototype does. */
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void doSave();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [doSave]);

  const goTo = (path: string, focus?: string | null) => {
    navigate(`${COMPANY_ROOT}/${path}`, { state: focus ? { crFocus: focus } : null });
    if (focus && section?.path === path) focusSetting(panelRef.current, focus);
  };

  const unitNames = dirtyUnits.map((u) => u.label);
  const namesShort =
    unitNames.length > 2
      ? `${unitNames.slice(0, 2).join(', ')} +${unitNames.length - 2}`
      : unitNames.join(', ');

  let statusNode: React.ReactNode;
  if (status === 'saving') {
    statusNode = (
      <div className="cr-status-i">
        <span className="cr-spin" aria-hidden />
        Saving changes…
      </div>
    );
  } else if (anyDirty) {
    statusNode = (
      <button
        type="button"
        className="cr-status-b"
        onClick={() => setReviewOpen(true)}
        title="Review unsaved changes"
      >
        <span className={dirtyUnits.some((u) => u.invalid) ? 'cr-dot bad' : 'cr-dot'} aria-hidden />
        <span>
          <b>Unsaved changes</b>
          <small> · {namesShort}</small>
        </span>
      </button>
    );
  } else if (status === 'saved') {
    statusNode = (
      <div className="cr-status-i">
        <CheckCircle2 size={15} className="ok" aria-hidden />
        <span>
          <b>Saved successfully</b>
        </span>
      </div>
    );
  } else if (status === 'error') {
    statusNode = (
      <div className="cr-status-i">
        <AlertCircle size={15} className="bad" aria-hidden />
        <span>
          <b>Couldn’t save</b>
          <small> · Changes kept</small>
        </span>
      </div>
    );
  } else {
    statusNode = (
      <div className="cr-status-i">
        <Check size={15} className="mut" aria-hidden />
        <span className="mut">
          {savedAt ? `All changes saved · ${ago(savedAt)}` : 'No unsaved changes'}
        </span>
      </div>
    );
  }

  const areaTabs = COMPANY_SECTIONS.filter((s) => s.area === area);

  return (
    <section className="cr-frame">
      <header className={scrolled ? 'cr-head scrolled' : 'cr-head'}>
        <div className="cr-head-in">
          {/* Three tight rows (owner's UI round, 13 Oct 2026): the trail with
              search and saving; the title with the area switcher beside it;
              the area's tabs. The header used to take five rows, which left
              too little of the settings in view on a laptop. */}
          <div className="cr-top">
            <Crumbs
              items={[
                { label: 'Admin settings', to: '/admin-settings' },
                /* Named and addressed exactly as the sidebar entry that leads here. */
                { label: 'Company Rules', to: COMPANY_RULES_PATH },
                ...trail,
              ]}
            />
            <div className="cr-top-r">
              <SettingsSearch onPick={(hit) => goTo(hit.path, hit.id)} />
              <div className="cr-actions">
                <div className="cr-status" role="status" aria-live="polite">
                  {statusNode}
                </div>
                {anyDirty && status !== 'saving' ? (
                  <button type="button" className="cr-btn ghost sm" onClick={discardAll}>
                    Discard
                  </button>
                ) : null}
                <button
                  type="button"
                  className="cr-btn primary sm"
                  disabled={!anyDirty || status === 'saving'}
                  onClick={() => void doSave()}
                >
                  {status === 'saving' ? 'Saving…' : 'Save settings'}
                </button>
              </div>
            </div>
          </div>

          <div className="cr-bar">
            <h1
              className="cr-title"
              title="Company-wide calling, communication, security and operational policies."
            >
              Company Rules
            </h1>
            <div className="cr-areas">
              <CrSeg<CompanyArea>
                label="Settings areas"
                value={area}
                options={COMPANY_AREAS.map((a) => ({
                  value: a.id,
                  label: (
                    <>
                      {a.label}
                      {anyDirty && a.id === area ? (
                        <span className="cr-dot" role="img" aria-label="has unsaved changes" />
                      ) : null}
                    </>
                  ),
                }))}
                onChange={(next) => {
                  const first = COMPANY_SECTIONS.find((s) => s.area === next);
                  goTo(lastInArea.current[next] ?? first?.path ?? '');
                }}
              />
            </div>
          </div>

          <nav className="cr-tabs" aria-label="Company Rules sections">
            {areaTabs.map((s) => {
              const on = s.path === section?.path;
              return (
                <Link
                  key={s.path}
                  to={`${COMPANY_ROOT}/${s.path}`}
                  className={on ? 'cr-tab on' : 'cr-tab'}
                  aria-current={on ? 'page' : undefined}
                >
                  <span>{s.short}</span>
                  {s.soon ? <span className="cr-tab-soon">Soon</span> : null}
                  {on && anyDirty ? (
                    <span
                      className={dirtyUnits.some((u) => u.invalid) ? 'cr-dot bad' : 'cr-dot'}
                      role="img"
                      aria-label="Unsaved changes"
                      title="Unsaved changes"
                    />
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <div
        className="cr-scroll"
        ref={scrollRef}
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}
      >
        <div className="cr-panel" id="cr-panel">
          {section ? (
            <div className="cr-intro">
              <h2>
                {section.label}
                {section.soon ? <CrStatus kind="soon" /> : null}
              </h2>
              <p>{section.desc}</p>
            </div>
          ) : null}
          <div className={rail.items.length ? 'cr-with-rail' : undefined}>
            <div className="cr-wr-main" ref={panelRef}>
              <Outlet />
            </div>
            {rail.items.length ? (
              <nav className="cr-rail" aria-label="On this page">
                <div className="cr-rail-t">On this page</div>
                {rail.items.map((item, i) => (
                  <a
                    key={item.id}
                    href={`#cr-${item.id}`}
                    className={i === rail.current ? 'on' : undefined}
                    aria-current={i === rail.current ? 'location' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      rail.select(i);
                      panelRef.current
                        ?.querySelector(`[data-setting="${CSS.escape(item.id)}"]`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                  >
                    {item.label}
                  </a>
                ))}
              </nav>
            ) : null}
          </div>
          <footer className="cr-foot">
            <Users size={14} aria-hidden />
            Applies to the whole company. Save from the bar at the top of the page.
          </footer>
        </div>
      </div>

      <ReviewDrawer
        open={reviewOpen && anyDirty}
        onOpenChange={setReviewOpen}
        units={units}
        onGo={(anchor) => {
          setReviewOpen(false);
          if (anchor) focusSetting(panelRef.current, anchor);
        }}
        onSave={() => {
          setReviewOpen(false);
          void doSave();
        }}
        onDiscard={() => {
          setReviewOpen(false);
          discardAll();
        }}
      />

      <UnsavedDialog
        open={blocker.state === 'blocked'}
        summary={unitNames.join(', ')}
        saving={leaving}
        onContinue={() => blocker.state === 'blocked' && blocker.reset()}
        onDiscard={() => {
          discardAll();
          if (blocker.state === 'blocked') blocker.proceed();
        }}
        onSave={async () => {
          setLeaving(true);
          const ok = await saveAll();
          setLeaving(false);
          if (blocker.state !== 'blocked') return;
          if (ok) blocker.proceed();
          else blocker.reset();
        }}
      />
    </section>
  );
};

const CompanyLayout = () => (
  <CompanySaveProvider>
    <CompanyFrame />
  </CompanySaveProvider>
);

export default CompanyLayout;
