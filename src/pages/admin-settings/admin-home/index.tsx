import { useCallback, useMemo, useState } from 'react';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { Link } from 'react-router-dom';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import Loader from '@/components/custom/loader';
import { Ic, McmIconSprite } from '@/components/mcm/icons';
import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import { adminSettingArr, canShowItem } from '../sidebar';
import { useAdminShortcuts } from '../use-admin-shortcuts';
import '@/components/mcm/mcm-page.css';
import './admin-home.css';

/**
 * Admin — the landing page.
 *
 * Admin has ~35 screens across 11 sections. An accordion makes you open a
 * section to discover what is in it; this lays every screen a person can reach
 * on one page, grouped, so the whole area is legible at a glance and one click
 * away. It reads the same `adminSettingArr` the nav does, so a screen someone
 * lacks permission for never appears here either.
 */

type Entry = { title: string; path: string };
type Group = { title: string; icon: string; entries: Entry[] };

/* One line under each area's name on its card. Areas not listed show how
   many screens they hold instead. */
const AREA_BLURB: Record<string, string> = {
  Captain: 'AI assistants and knowledge',
  Channels: 'Inboxes that bring messages in',
  Teams: 'Groups that share conversations',
  Company: 'Locations, rules and desk phones',
  'My Account': 'Your own profile, phone and alerts',
  People: 'Users, roles and permissions',
  Numbers: 'Phone numbers and caller IDs',
  'Phone System': 'Queues, skills, IVR and media',
  Integration: 'CRM and connected apps',
  'Social Media Channels': 'Social accounts in the inbox',
  'Canned Messages': 'Saved replies for the team',
  Templates: 'Message and call handling templates',
  Broadcasting: 'Bulk SMS, WhatsApp, RCS and email',
  'SMS/Calling Rates': 'What calls and messages cost',
  Billing: 'Plan, usage, invoices and payment',
  '10DLC Compliance': 'Brands and campaigns for US SMS',
};

/* Cards show this many screens; "View all" opens the rest in place. */
const CARD_ROWS = 5;

const AdminHome = () => {
  const { features, companyFeatures, user_info } = useCompanyFeatures();
  const { loader } = useUser();
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'all' | 'recent'>('all');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleCard = (title: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });

  const { recent, clearRecent } = useAdminShortcuts();

  const IS_ADMIN = user_info?.role === 'ADMIN';
  const IS_ACCOUNT_ADMIN = String(user_info?.role || '').toUpperCase() === 'MANAGER';

  /* Sections flattened into groups of links, honouring the same visibility
     rules the nav applies. A section with no reachable screens is dropped. */
  const groups: Group[] = useMemo(() => {
    if (!user_info) return [];
    return adminSettingArr(features, IS_ADMIN, IS_ACCOUNT_ADMIN, companyFeatures)
      .filter((section: any) => canShowItem(section, IS_ADMIN))
      .map((section: any) => {
        const entries: Entry[] =
          section?.type === 'accordion'
            ? (section?.children || [])
                .filter((child: any) => canShowItem(child, IS_ADMIN))
                .map((child: any) => ({ title: child.title, path: child.path }))
            : [{ title: section.title, path: section.path }];
        return { title: section.title, icon: section.icon, entries: entries.filter((e) => e.path) };
      })
      .filter((group: Group) => group.entries.length > 0);
  }, [features, IS_ADMIN, user_info]);

  const allEntries = useMemo(
    () =>
      groups.flatMap((group) => group.entries.map((entry) => ({ ...entry, group: group.title }))),
    [groups],
  );

  /* Biggest areas first: cards are ordered by how many screens they hold,
     most to fewest (ties keep the menu's order), so the full cards fill the
     top rows and the short ones gather at the end instead of leaving gaps
     between tall neighbours. Search results are ordered the same way. */
  const visibleGroups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const matched = !needle
      ? groups
      : groups
          .map((group) => ({
            ...group,
            entries: group.entries.filter(
              (entry) =>
                entry.title.toLowerCase().includes(needle) ||
                group.title.toLowerCase().includes(needle),
            ),
          }))
          .filter((group) => group.entries.length > 0);
    return matched
      .map((group, order) => ({ group, order }))
      .sort((a, b) => b.group.entries.length - a.group.entries.length || a.order - b.order)
      .map(({ group }) => group);
  }, [groups, search]);

  /* Recent is a list of paths; resolving each through `allEntries` means a
     screen you lose access to quietly disappears.
     A visited path may be a detail screen ("…/people/edit/42"), which is not
     itself a nav entry. Fall back to the longest nav path it sits under, so
     editing a person still counts as having used People rather than vanishing.
     Longest wins because "/admin-settings/phone" and "/admin-settings/phone/queues"
     can both be prefixes and only the more specific one is the screen you saw. */
  const resolveEntry = useCallback(
    (path: string) =>
      allEntries.find((entry) => entry.path === path) ||
      allEntries
        .filter((entry) => path.startsWith(`${entry.path}/`))
        .sort((a, b) => b.path.length - a.path.length)[0],
    [allEntries],
  );

  const recentEntries = useMemo(() => {
    const seen = new Set<string>();
    const resolved: Array<Entry & { group: string }> = [];
    recent.forEach((path) => {
      const entry = resolveEntry(path);
      /* Two detail routes can collapse onto the same screen, so dedupe after
         resolving, not before. */
      if (!entry || seen.has(entry.path)) return;
      seen.add(entry.path);
      resolved.push(entry);
    });
    /* Recent stores 24 so unresolvable routes cannot push real screens out;
       only the most recent eight are shown. */
    return resolved.slice(0, 8);
  }, [recent, resolveEntry]);

  if (loader || !user_info) {
    return (
      <div className="flex h-full w-full items-center justify-center p-5">
        <Loader variant="blue" size="lg" />
      </div>
    );
  }

  return (
    <section className="mcm-adminhome flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden">
      {/* `Ic` draws by referencing a <g> in this sprite. The sprite is mounted
          by `admin-settings/page-shell.tsx`, and this page does not go through
          it - it renders its own section - so every Ic here pointed at an id
          that was not in the document and painted nothing: the magnifier in the
          search field and the clock on Recently used were both blank boxes.
          The area cards were unaffected because they use the other icon set,
          which inlines its SVG. */}
      <McmIconSprite />
      {/* Layout (3 Oct, from the approved reference): a header card with the
          title, an info tip and the search; an All / Recently used switch;
          then a grid of area cards - icon, name, one-line description and a
          count, the first five screens, and "View all" for the rest. In the
          app's own colours (admin-home.css). */}
      <div className="mcm-ah-scroll">
        <header className="mcm-ah-head">
          <h1>
            Everything you administer
            <CustomTooltip
              text="Only what your role can reach is listed. Search to go straight to a screen."
              side="bottom"
            >
              <span className="mcm-ah-info" tabIndex={0} aria-label="About this page">
                i
              </span>
            </CustomTooltip>
          </h1>
          <label className="mcm-ah-search">
            <Ic n="search" size={14} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search admin"
              aria-label="Search admin screens"
            />
            {search ? (
              <button type="button" onClick={() => setSearch('')} aria-label="Clear search">
                <Ic n="x" size={12} />
              </button>
            ) : null}
          </label>
        </header>

        {!search.trim() ? (
          <div className="mcm-ah-tabs" role="tablist" aria-label="Show">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'all'}
              className={tab === 'all' ? 'is-on' : ''}
              onClick={() => setTab('all')}
            >
              All
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'recent'}
              className={tab === 'recent' ? 'is-on' : ''}
              onClick={() => setTab('recent')}
            >
              Recently used ({recentEntries.length})
            </button>
          </div>
        ) : null}

        {tab === 'recent' && !search.trim() ? (
          recentEntries.length ? (
            <div className="mcm-ah-grid">
              <section className="mcm-ah-card mcm-ah-card--recent">
                <div className="mcm-ah-card-head">
                  <span className="mcm-ah-card-icon" aria-hidden="true">
                    <Ic n="clock" size={15} />
                  </span>
                  <span className="mcm-ah-card-name">
                    <b>Recently used</b>
                    <small>Screens you opened lately</small>
                  </span>
                  <button type="button" className="mcm-ah-clear" onClick={clearRecent}>
                    Clear
                  </button>
                </div>
                <ul className="mcm-ah-list">
                  {recentEntries.map((entry) => (
                    <li key={entry.path}>
                      <Link to={entry.path}>
                        <span className="t">{entry.title}</span>
                        <span className="g">{entry.group}</span>
                        <Ic n="chev" size={12} className="mcm-ah-go" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          ) : (
            <p className="mcm-ah-empty">
              <Ic n="clock" size={20} />
              Screens you open will show up here.
            </p>
          )
        ) : visibleGroups.length ? (
          <div className="mcm-ah-grid">
            {visibleGroups.map((group) => {
              const open = expanded.has(group.title) || Boolean(search.trim());
              const shown = open ? group.entries : group.entries.slice(0, CARD_ROWS);
              const hidden = group.entries.length - CARD_ROWS;
              return (
                <section key={group.title} className="mcm-ah-card">
                  <div className="mcm-ah-card-head">
                    <span className="mcm-ah-card-icon" aria-hidden="true">
                      <Icon name={group.icon as IconType} className="h-4 w-4" />
                    </span>
                    <span className="mcm-ah-card-name">
                      <b>{group.title}</b>
                      <small>
                        {AREA_BLURB[group.title] ||
                          `${group.entries.length} ${group.entries.length === 1 ? 'screen' : 'screens'}`}
                      </small>
                    </span>
                    <span className="mcm-ah-count">{group.entries.length}</span>
                  </div>
                  <ul className={`mcm-ah-list${open && !search.trim() ? ' is-open' : ''}`}>
                    {shown.map((entry) => (
                      <li key={entry.path}>
                        <Link to={entry.path}>
                          <span className="t">{entry.title}</span>
                          <Ic n="chev" size={12} className="mcm-ah-go" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {hidden > 0 && !search.trim() ? (
                    <button
                      type="button"
                      className="mcm-ah-more"
                      onClick={() => toggleCard(group.title)}
                    >
                      {open ? 'Show fewer' : `View all ${group.entries.length} items →`}
                    </button>
                  ) : null}
                </section>
              );
            })}
          </div>
        ) : (
          <p className="mcm-ah-empty">
            <Ic n="search" size={20} />
            Nothing matches “{search}”.
          </p>
        )}
      </div>
    </section>
  );
};

export default AdminHome;
