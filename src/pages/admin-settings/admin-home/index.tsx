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
      <div className="mcm-adminhome-head">
        <div className="mcm-adminhome-title">
          <div>
            <h1>Everything you administer</h1>
            {/* The count that used to open this line - "63 screens across 12
                areas" - measured the software, not the job, and read as a
                warning about how much there is to wade through. What actually
                helps is knowing the list is already cut to your role, and that
                you need not hunt through it. */}
            <p>Only what your role can reach is listed. Search to go straight to a screen.</p>
          </div>
        </div>
        <div className="mcm-adminhome-search">
          <Ic n="search" size={15} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search admin"
            aria-label="Search admin screens"
          />
        </div>
      </div>

      <div className="mcm-adminhome-body">
        {visibleGroups.length || showRecent ? (
          <div className="mcm-admingrid">
            {/* Recently used led a tab of its own, so the one thing that saves
                an admin the area-then-screen hunt was the one thing you had to
                leave the index to see. It sits first in the list instead, and
                only when there is something in it. A search is a different
                question - you are naming a screen, not returning to one - so
                it stands aside while you type. */}
            {showRecent ? (
              <div className="mcm-admincard mcm-admincard--recent">
                <div className="mcm-admincard-h">
                  <span className="mcm-admincard-icon">
                    <Ic n="clock" size={14} />
                  </span>
                  <span className="mcm-admincard-title">Recently used</span>
                  <button type="button" className="mcm-adminhome-clear" onClick={clearRecent}>
                    Clear
                  </button>
                </div>
                <ul>
                  {recentEntries.map((entry) => (
                    <li key={entry.path}>
                      <Link to={entry.path}>
                        <span>{entry.title}</span>
                        <span className="mcm-admincard-group">{entry.group}</span>
                        <Ic n="chev" size={13} className="mcm-admincard-go" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {visibleGroups.map((group) => (
              <div className="mcm-admincard" key={group.title}>
                <div className="mcm-admincard-h">
                  <span className="mcm-admincard-icon">
                    <Icon name={group.icon as IconType} className="h-3.5 w-3.5" />
                  </span>
                  <span className="mcm-admincard-title">{group.title}</span>
                  {/* How many screens the card holds, so a card that scrolls
                      says there is more than what shows. */}
                  <span className="mcm-admincard-count">{group.entries.length}</span>
                </div>
                <ul>
                  {group.entries.map((entry) => (
                    <li key={entry.path}>
                      <Link to={entry.path}>
                        <span>{entry.title}</span>
                        <Ic n="chev" size={13} className="mcm-admincard-go" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="mcm-adminhome-empty">
            <Ic n="search" size={20} />
            Nothing matches “{search}”.
          </p>
        )}
      </div>
    </section>
  );
};

export default AdminHome;
