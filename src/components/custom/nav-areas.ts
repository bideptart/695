/**
 * The MCM Unified Console's top-level areas.
 *
 * The artifact groups the product into a handful of areas across the top bar,
 * each with its own left rail, rather than one flat sidebar. This is that
 * grouping expressed over the nav items the app already has — the top nav and
 * the sidebar both read it, so an area can never highlight one thing while the
 * rail below shows another.
 *
 * Nothing here grants access. Items are still produced and RBAC-filtered by
 * `navList` / `navListBottom` in sidebar.tsx; an area simply decides which of
 * the surviving items belong to it, and hides itself when none do.
 */

export type AreaId = 'home' | 'directory' | 'activity' | 'performance' | 'admin';

export type NavArea = {
  id: AreaId;
  label: string;
  icon: string;
  /** Nav item names, in the order the rail should show them. */
  items: string[];
};

/**
 * The artifact also carries an "Apps" area. The platform has no installed-apps
 * surface yet, so it is left out rather than shown empty — an area that opens
 * onto nothing is worse than one that isn't there.
 */
export const NAV_AREAS: NavArea[] = [
  { id: 'home', label: 'Dashboard', icon: 'HomeIcon', items: ['Home'] },
  /* "Directory", not "Contacts": contacts are one of the seven things in here,
     alongside People, Groups, Roles, Locations, Favourites and Blocked, so the
     area was named after a single section of itself. The section keeps the
     name Contacts. See src/pages/directory/NAMING.md. */
  { id: 'directory', label: 'Directory', icon: 'ContactIcon', items: ['Contact', 'Groups'] },
  {
    /**
     * Campaign stays here on purpose. `/campaign` is where an agent works a
     * dialer list, so Activity is the area the running campaign belongs to, and
     * moving the item to Admin would light the Admin tab while the user is on
     * the dialer and open a two-icon rail on top of the Admin Hub sidebar.
     *
     * Admin has no entry for it, by request. Outbound campaigns are run, not
     * configured, so Activity is the only way in. The "SMS Campaigns" item under
     * Compliance keeps that name: it is 10DLC registration, a different object,
     * and the clearer name is worth keeping whether or not the dialer is
     * listed alongside it.
     */
    id: 'activity',
    label: 'Interactions',
    icon: 'PhoneIcon',
    // Tasks and Calendar joined this rail from the header's old "+" quick
    // menu — they are the agent's own work, the same as Phone/Chat/Campaign,
    // not a queue-facing channel, so they land at the end rather than among
    // those.
    items: ['Phone', 'Chat', 'Agent Chat', 'Video', 'Campaign', 'Inbox', 'Tasks', 'Calendar'],
  },
  {
    id: 'performance',
    label: 'Analytics',
    icon: 'AnalyticsIcon',
    items: ['Analytics'],
  },
  { id: 'admin', label: 'Settings', icon: 'AdminIcon', items: ['Admin'] },
];

/** Which area a nav item belongs to. */
export const areaOfItem = (name: string): AreaId | null =>
  NAV_AREAS.find((area) => area.items.includes(name))?.id ?? null;

/**
 * Which area the current URL sits in.
 *
 * Matched on the item link that is the longest prefix of the path, so
 * `/department/extension` resolves to Directory rather than being missed, and a
 * deep link inside an area keeps that area lit.
 */
export const areaOfPath = (pathname: string, items: { name: string; link: string }[]): AreaId => {
  const path = String(pathname || '');
  const match = items
    .filter((item) => item.link && (path === item.link || path.startsWith(`${item.link}/`)))
    .sort((a, b) => b.link.length - a.link.length)[0];

  if (match) return areaOfItem(match.name) ?? 'home';

  // An area that owns a base path claims it directly — /directory has no nav
  // item of its own, so prefix matching alone would send it to Home.
  const owner = (Object.keys(AREA_VIEWS) as AreaId[]).find((id) => {
    const base = AREA_VIEWS[id]?.base;
    return base && (path === base || path.startsWith(`${base}/`));
  });
  if (owner) return owner;

  // Rail items that send you off to a page outside their area's own base
  // (Monitoring, Agent Activity — both live under Performance's rail but
  // route to `/monitoring/...` and `/activity/:uuid`) still need the top nav
  // and the rail to read as Performance while you are on them.
  const extraOwner = (Object.keys(AREA_EXTRA_PATHS) as AreaId[]).find((id) =>
    (AREA_EXTRA_PATHS[id] || []).some(
      (prefix) => path === prefix || path.startsWith(`${prefix}/`),
    ),
  );
  if (extraOwner) return extraOwner;

  // Fall back to the first path segment, which covers routes an item links to
  // only indirectly (e.g. /campaign/... when the item points at a sub-page).
  const segment = path.split('/').filter(Boolean)[0] || '';
  const bySegment = items.find((item) => item.link.split('/').filter(Boolean)[0] === segment);
  return (bySegment && areaOfItem(bySegment.name)) || 'home';
};

/**
 * Performance's own views, for the area rail.
 *
 * The console puts an area's sub-pages in the rail rather than a tab strip, and
 * separates the everyday ones from the rest with a divider. These carry short
 * labels on purpose: the rail is 80px wide, and "Speech & Text" or "Campaign
 * Activity" cannot be read at that width.
 *
 * `key` is the `?view=` value the Performance page reads, so the rail, the URL
 * and the open view are always the same fact.
 */
export type AreaView = {
  key: string;
  label: string;
  icon: string;
  sep?: boolean;
  /** Plan feature that must be on for this view to appear. */
  feature?: 'ai' | 'video' | 'queue';
  /**
   * Marks a rail entry that does not read `?view=` at all — it sends you to
   * a page outside the area's own base (Monitoring's own route, or the
   * signed-in agent's Activity page). `useAreaNav` resolves the real link
   * for these at runtime, since it depends on the signed-in user and their
   * plan access rather than anything static this list can hold.
   */
  hrefKind?: 'monitoring' | 'agent-activity' | 'coaching';
};

/**
 * Directory's views, named as the console names them.
 *
 * "People" is the organisation roster — the platform calls the same thing
 * People. Contacts are the people outside the org — "external" describes them, it
 * is not a separate kind of record, so the tab carries the record's own name.
 * Locations and Favourites have no service behind them yet and render an
 * honest empty state rather than being hidden, so the rail matches the console
 * and the gap is visible rather than silently missing.
 *
 * Blocked is the contact book's Blocked tag given a list of its own. Marking a
 * contact as blocked was already possible from a menu on the contacts table,
 * but nothing showed what had been blocked, so nobody could check their own
 * decisions.
 */
export const DIRECTORY_VIEWS: AreaView[] = [
  /* Contacts lead: outside people are what most users come here to look up.
     The key stays `external` so every saved link keeps working. */
  /* One icon per item. Contacts and People both used ContactIcon, and Roles
     and Blocked both used AdminIcon, so two pairs of rail items looked the
     same; Locations used the integrations link icon. */
  { key: 'external', label: 'Contacts', icon: 'PhoneBookLine' },
  { key: 'people', label: 'People', icon: 'ContactIcon' },
  { key: 'groups', label: 'Groups', icon: 'DepartmentIcon' },
  { key: 'roles', label: 'Roles', icon: 'AdminIcon' },
  { key: 'locations', label: 'Locations', icon: 'LocationPinLine' },
  { key: 'favourites', label: 'Favourites', icon: 'Star' },
  { key: 'blocked', label: 'Blocked', icon: 'UserBlockLine' },
];

export const PERFORMANCE_VIEWS: AreaView[] = [
  /* One icon per view - several used to share Phone, Dialer or Analytics icons,
     so neighbours in the rail looked the same. */
  // the five the console leads with
  { key: 'queues-activity', label: 'Queues', icon: 'CallQueue' },
  { key: 'agents', label: 'Agents', icon: 'ContactIcon' },
  { key: 'interactions', label: 'Calls', icon: 'PhoneIcon' },
  { key: 'flows', label: 'Flows', icon: 'IntegrationIcon' },
  { key: 'dashboards', label: 'Boards', icon: 'Grid' },
  // everything the platform has that the console does not
  { key: 'live-interactions', label: 'Live', icon: 'PhoneCallingLine', sep: true },
  { key: 'callbacks', label: 'Callbacks', icon: 'CallBackReschuledStrokeIcon' },
  { key: 'campaign-activity', label: 'Campaigns', icon: 'DialerIcon' },
  { key: 'speech-text', label: 'Speech', icon: 'TranscriptLineIcon' },
  { key: 'reports', label: 'Reports', icon: 'ReportsLineIcon' },
  { key: 'ai-wallboard', label: 'AI Wall', icon: 'AIBrainIcon', feature: 'ai' },
  { key: 'call-queue', label: 'Queue', icon: 'PieChart', feature: 'queue' },
  { key: 'video-dashboard', label: 'Video', icon: 'VideoIcon', feature: 'video' },
  // These two used to live behind the header's "+" quick menu. They are
  // performance surfaces — watching live calls, reviewing your own activity
  // — so they belong in this rail, not a menu floating over the search box.
  { key: 'monitoring', label: 'Monitoring', icon: 'Desktop', hrefKind: 'monitoring' },
  { key: 'coaching', label: 'Coaching', icon: 'UsersIcon', hrefKind: 'coaching' },
  { key: 'agent-activity', label: 'Agent Activity', icon: 'ActivityIcon', hrefKind: 'agent-activity' },
];

/**
 * Extra path prefixes an area owns beyond what its nav items already cover.
 * `areaOfPath`'s own item-link matching only works when `link` is a bare
 * path — a `hrefKind` entry (Monitoring, Agent Activity) sends you to a page
 * outside the area's base entirely, and Tasks/Calendar both point at
 * `/calendar` with a `?view=` query baked into `link`, which a plain path
 * comparison never matches. Without this, all four read as Home the moment
 * you land on them, and the top nav and rail go with it.
 *
 * `/my-campaigns` ("Campaign Workspace" in the Campaign sidebar) is the same
 * problem from a different angle: it isn't a top-level nav item at all, only
 * a link inside that sidebar's own list, so `areaOfPath` had nothing to match
 * it against and it fell all the way through to Home — same symptom, the top
 * nav and the rail both went with it.
 */
export const AREA_EXTRA_PATHS: Partial<Record<AreaId, string[]>> = {
  /* Analytics owns its own pages and every old address that forwards to them. */
  performance: ['/analytics', '/performance', '/reports', '/monitoring', '/coaching', '/activity'],
  /* /video-meet is the meeting itself, reached from the Video rail item but
     routed outside /video, so without this the top nav reads "Dashboard" and
     the Interactions rail disappears on the one page you got to from it. */
  /* /call-park is the full park board, reached from Phone's Parked tab; it is part of Phone, not a channel of its own. */
  activity: ['/calendar', '/my-campaigns', '/video-meet', '/call-park'],
  /* Opening a contact from the Directory lands on /contact-activity, which is
     routed outside /directory - so without this the top nav reads "Dashboard"
     and the Directory rail vanishes on a page you reached from it. Same reason
     as /video-meet above. */
  directory: ['/contact-activity', '/contact'],
};

/** The views an area carries in its rail, if it carries any. */
/**
 * An area that navigates by views declares where those views live. Without
 * this the rail would build its links off whichever route item happened to be
 * first, which is not necessarily the page that reads `?view=`.
 */
export const AREA_VIEWS: Partial<Record<AreaId, { base: string; views: AreaView[] }>> = {
  directory: { base: '/directory', views: DIRECTORY_VIEWS },
};
