import { useCallback, useMemo, useState } from 'react';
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

const AdminHome = () => {
  const { features, companyFeatures, user_info } = useCompanyFeatures();
  const { loader } = useUser();
  const [search, setSearch] = useState('');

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

  const visibleGroups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return groups;
    return groups
      .map((group) => ({
        ...group,
        entries: group.entries.filter(
          (entry) =>
            entry.title.toLowerCase().includes(needle) ||
            group.title.toLowerCase().includes(needle),
        ),
      }))
      .filter((group) => group.entries.length > 0);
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

  /* Recents stand aside while a search is running: typing a name is asking
     for a screen, not returning to one. */
  const showRecent = recentEntries.length > 0 && !search.trim();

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
      {/* Layout (3 Oct): a hero with the search, "Jump back in" as one row of
          chips, then one panel with a row per area - name, icon and count on
          the left, its screens as pills that wrap on the right. The old grid of
          equal cards left two-link areas as tall empty boxes beside twelve-link
          ones; rows take exactly the room their screens need and still line up. */}
      <div className="mcm-ah-scroll">
        <header className="mcm-ah-hero">
          <div className="mcm-ah-hero-text">
            <span className="mcm-ah-eyebrow">Admin hub</span>
            <h1>Everything you administer</h1>
            <p>Only what your role can reach is listed. Search to go straight to a screen.</p>
          </div>
          <div className="mcm-ah-hero-side">
            <label className="mcm-ah-search">
              <Ic n="search" size={16} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search admin screens"
                aria-label="Search admin screens"
              />
              {search ? (
                <button type="button" onClick={() => setSearch('')} aria-label="Clear search">
                  <Ic n="x" size={13} />
                </button>
              ) : null}
            </label>
            <div className="mcm-ah-stats">
              <span>
                <b>{groups.length}</b> areas
              </span>
              <span>
                <b>{allEntries.length}</b> screens
              </span>
            </div>
          </div>
        </header>

        {showRecent ? (
          <section className="mcm-ah-recent" aria-label="Recently used">
            <div className="mcm-ah-recent-head">
              <span className="mcm-ah-recent-title">
                <Ic n="clock" size={14} />
                Jump back in
              </span>
              <button type="button" className="mcm-ah-clear" onClick={clearRecent}>
                Clear
              </button>
            </div>
            <ul className="mcm-ah-recent-list">
              {recentEntries.map((entry) => (
                <li key={entry.path}>
                  <Link to={entry.path} className="mcm-ah-recent-chip">
                    <span className="t">{entry.title}</span>
                    <span className="g">{entry.group}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {visibleGroups.length ? (
          <section className="mcm-ah-areas" aria-label="All areas">
            <div className="mcm-ah-areas-head">
              <h2>{search.trim() ? `Results for “${search.trim()}”` : 'All areas'}</h2>
              <span>
                {visibleGroups.reduce((sum, group) => sum + group.entries.length, 0)} screens
              </span>
            </div>
            <ul className="mcm-ah-rows">
              {visibleGroups.map((group) => (
                <li key={group.title} className="mcm-ah-row">
                  <div className="mcm-ah-area">
                    <span className="mcm-ah-area-icon" aria-hidden="true">
                      <Icon name={group.icon as IconType} className="h-4 w-4" />
                    </span>
                    <span className="mcm-ah-area-name">{group.title}</span>
                    <span className="mcm-ah-area-count">{group.entries.length}</span>
                  </div>
                  <div className="mcm-ah-links">
                    {group.entries.map((entry) => (
                      <Link key={entry.path} to={entry.path} className="mcm-ah-link">
                        {entry.title}
                        <Ic n="chev" size={11} className="mcm-ah-link-go" />
                      </Link>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </section>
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
