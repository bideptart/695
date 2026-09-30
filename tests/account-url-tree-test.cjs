/* MA-3: one URL tree, every account screen reachable by clicking.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS READS, AND WHY IT READS THE SOURCE
 *
 * Two trees served the same seven screens. `/admin-settings/account/*` is the
 * one that survived — not by preference, but because the sidebar, the
 * prefetcher, the global search and `ACCOUNT_PAGES` all already spell it that
 * way. §1 proves that claim rather than asserting it: if somebody moved the
 * sidebar to `/settings` tomorrow, the decision recorded in
 * `router/account-url-tree.ts` would be wrong and this test would say so.
 *
 * The router is 2,000 lines of JSX and cannot be imported under plain node
 * without a browser, a router and half the component tree. So the router source
 * and the sidebar source are READ AS TEXT and matched against the one table.
 * That is weaker than rendering, and the weakness is named here rather than
 * hidden: it proves the wiring exists, not that React resolves it. §5 is the
 * control that keeps the text search honest — the same search must find things
 * that ARE there before a zero from it means anything.
 *
 * -----------------------------------------------------------------------------
 * THE ACCEPTANCE TEST
 *
 * "Every account screen reachable by clicking; every old URL lands on its twin."
 *   §1  the surviving tree is the one everything points at
 *   §2  every screen in the table has a route in the surviving tree
 *   §3  every old /settings path has a redirect, and the redirect preserves
 *       query and hash
 *   §4  every screen has a menu row, which is what "by clicking" means — this
 *       is the one that was failing, for Video
 *   §5  controls
 */

const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const {
  ACCOUNT_MENU_SCREENS,
  ACCOUNT_TREE,
  ACCOUNT_TREE_FALLBACK,
  ACCOUNT_URL_TWINS,
} = require('./account-url-tree.build.cjs');

/* Run from the scratch fixture, which symlinks `src` from the repository root.
   `__dirname` is <scratch>/tests, so the source sits one level up. */
const src = (relative) => readFileSync(join(__dirname, '..', 'src', relative), 'utf8');

const router = src('router/index.tsx');
const sidebar = src('pages/admin-settings/sidebar/index.tsx');
/* The shared gate the row and the route both use. MA-3-a. */
const gateSource = src('lib/feature-gate.ts');
const legacyRedirect = src('router/legacy-redirect.tsx');
const prefetch = src('router/route-prefetch.ts');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

/* ---- 1 · The surviving tree is the one everything already points at ------ */

{
  const countIn = (text, needle) => text.split(needle).length - 1;

  const sidebarAccount = countIn(sidebar, "'/admin-settings/account/");
  const sidebarSettings = countIn(sidebar, "path: '/settings/");
  ok('1.1 the sidebar points at the surviving tree', sidebarAccount >= 6);
  is('1.2 and at the other tree not at all', sidebarSettings, 0);

  ok('1.3 the prefetcher points at the surviving tree', prefetch.includes('/admin-settings/account'));

  /* The decision is recorded in one place and is the one being tested. */
  is('1.4 the recorded canonical tree', ACCOUNT_TREE, '/admin-settings/account');
  ok('1.5 the fallback is inside it', ACCOUNT_TREE_FALLBACK.startsWith(ACCOUNT_TREE));
}

/* ---- 2 · Every screen has a route in the surviving tree ------------------ */

{
  /* Routes under `admin-settings/account` are relative: `{ path: 'profile' }`.
     The children of that branch are what is checked, so a spelling that exists
     somewhere else in the file cannot pay for a missing one here. */
  const branch = (() => {
    const at = router.indexOf("path: 'account',");
    ok('2.0 the account branch exists in the router', at > -1);
    /* Far enough to cover the branch and no further: the next top-level
       sibling in this file is the captain routes. */
    const end = router.indexOf("path: 'captain/playground'", at);
    return router.slice(at, end > at ? end : at + 6000);
  })();

  for (const url of ACCOUNT_MENU_SCREENS) {
    const leaf = url.slice(`${ACCOUNT_TREE}/`.length);
    ok(`2.${leaf} "${leaf}" is routed in the surviving tree`, branch.includes(`path: '${leaf}'`));
  }
}

/* ---- 3 · Every old URL lands on its twin, with its query and hash -------- */

{
  const branch = (() => {
    const at = router.indexOf("path: 'settings',");
    ok('3.0 the legacy branch exists in the router', at > -1);
    const end = router.indexOf("path: 'inbox'", at);
    return router.slice(at, end > at ? end : at + 4000);
  })();

  /* The branch is table-driven, so what is asserted is that it loops over THIS
     table and that the table covers every screen. A hand-written list could
     drift from the table; a loop cannot. */
  ok('3.1 the legacy branch is driven by the table', branch.includes('ACCOUNT_URL_TWINS.map'));
  ok('3.2 it redirects rather than renders', branch.includes('LegacyRedirect'));
  ok('3.3 an index redirect exists for /settings itself', branch.includes('index: true'));
  ok('3.4 and a catch-all for a sub-path nobody listed', branch.includes("path: '*'"));

  /* Query and hash. A plain <Navigate to="/x"> drops both, and old links are
     exactly the ones that carry them. */
  ok('3.5 the redirect carries the query string', legacyRedirect.includes('search'));
  ok('3.6 and the hash', legacyRedirect.includes('hash'));
  ok('3.7 and replaces rather than pushes', legacyRedirect.includes('replace'));
  ok('3.8 CONTROL it takes them from the live location, not from a prop', legacyRedirect.includes('useLocation'));

  /* Every screen with a page under src/pages/settings has a twin in the table.
     This is the row that catches "a screen was added to the old tree and
     nobody moved it". */
  const legacyPaths = new Set(ACCOUNT_URL_TWINS.map((t) => t.legacy));
  for (const folder of ['basic-info', 'general', 'phone', 'notification', 'greetings', 'security', 'video']) {
    ok(`3.9 ${folder} has a twin in the table`, legacyPaths.has(folder));
  }

  /* Every twin points somewhere absolute and real. */
  for (const twin of ACCOUNT_URL_TWINS) {
    ok(`3.10 ${twin.legacy} lands on an absolute path`, twin.target.startsWith('/'));
    ok(`3.11 ${twin.legacy} does not land back on the old tree`, !twin.target.startsWith('/settings'));
  }
}

/* ---- 4 · Reachable BY CLICKING — the row Video was missing --------------- */

{
  for (const url of ACCOUNT_MENU_SCREENS) {
    ok(`4.1 "${url}" has a row in the My Account menu`, sidebar.includes(`path: '${url}'`));
  }

  /* Video's row must carry the same two gates its route carries, or the menu
     offers a door that answers "no" - or, as in MA-3-a, hides a door that
     opens. It used to assert the two gate STRINGS were in the sidebar source,
     which they were, read off the wrong object. The row now calls the shared
     gate with the shared guard, so what is asserted is that it delegates and
     that the guard carries both keys. tests/feature-gate-test.cjs drives the
     real menu builder with an admin and a non-admin fixture. */
  ok('4.2 the Video row delegates to the shared gate', sidebar.includes('passesFeatureGate'));
  ok('4.3 with the guard the route shares', sidebar.includes("ACCOUNT_SCREEN_GUARDS['/admin-settings/account/video']"));
  ok('4.2b the row no longer reads the plan gate off the role tree',
    !sidebar.includes('features?.plan_features?.video?.IS_SHOW'));
  ok('4.3b and the shared guard names both keys',
    gateSource.includes("feature: 'video.IS_SHOW'") && gateSource.includes("permission: 'video.action.view'"));
  ok('4.4 the Video route carries the same plan gate', router.includes("feature: 'video.IS_SHOW'"));
  ok('4.5 and the same permission', router.includes("permission: 'video.action.view'"));

  /* Its icon must be one the icon registry knows. An unregistered name renders
     nothing at all, which is how three rows in this menu lost their icons. */
  const iconType = src('assets/icons/type.ts');
  ok('4.6 the Video row\'s icon is a registered name', iconType.includes("'VideoIcon'"));
}

/* ---- 5 · Controls -------------------------------------------------------- */

{
  /* A zero from a text search proves nothing until the same search finds a
     control. These are that control, for each file read above. */
  ok('5.1 CONTROL the router text really was read', router.includes('createBrowserRouter'));
  is('5.2 CONTROL and a token that is not there is not found', router.includes('zzzz_not_a_real_route'), false);
  ok('5.3 CONTROL the sidebar text really was read', sidebar.includes('My Account'));
  is('5.4 CONTROL and a token that is not there is not found', sidebar.includes('zzzz_not_a_real_row'), false);

  /* The table must be a real table. */
  ok('5.5 CONTROL the twin table is not empty', ACCOUNT_URL_TWINS.length >= 7);
  is('5.6 CONTROL no legacy path is listed twice', new Set(ACCOUNT_URL_TWINS.map((t) => t.legacy)).size, ACCOUNT_URL_TWINS.length);
  is('5.7 CONTROL the menu lists seven screens', ACCOUNT_MENU_SCREENS.length, 7);
  is('5.8 CONTROL and none of them twice', new Set(ACCOUNT_MENU_SCREENS).size, ACCOUNT_MENU_SCREENS.length);

  /* The old spelling of the two renamed screens must NOT be a menu row: they
     are redirects, and a menu row pointing at a redirect is an extra hop for
     no reason. */
  is('5.9 the old basic-info spelling is not in the menu', sidebar.includes("'/admin-settings/account/basic-info'"), false);
  is('5.10 nor the old general spelling', sidebar.includes("'/admin-settings/account/general'"), false);
}

console.log(`account-url-tree: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
