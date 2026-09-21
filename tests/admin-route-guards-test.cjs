#!/usr/bin/env node
/* Every screen under /admin-settings must be behind a guard, or be on the list
 * below with a reason.
 *
 * `ProtectedRoute` returns its element UNCHANGED when `guard` is undefined, so
 * a route that looks protected can be wide open. That is how the roles and
 * permissions page, the number-coverage page and the billing summary each came
 * to be reachable by any signed-in person. A guard on an ancestor route counts;
 * a `<Navigate>` redirect does not need one, because it lands on a route that
 * is checked in its own right.
 *
 * This is a UI gate only. A hidden button is not a permission - the server has
 * to refuse the request as well.
 *
 *     node tests/admin-route-guards-test.cjs
 */
const { adminSettingsRoutes } = require('./router-routes.cjs');

/* Deliberately open, each with the reason it is open. The test fails if any
   entry here has since been guarded or removed, so the list cannot rot. */
const DELIBERATELY_OPEN = {
  /* The Admin landing page. It lists the sections a person may open; each one
     is guarded in its own right. */
  'admin-settings (index)': 'admin landing page, lists guarded sections',

  /* The signed-in person's own account. There is nobody to protect them from. */
  'admin-settings/account/profile': "the person's own profile",
  'admin-settings/account/preferences': "the person's own preferences",
  'admin-settings/account/phone': "the person's own call handling",
  'admin-settings/account/notifications': "the person's own notifications",
  'admin-settings/account/security': "the person's own password and sessions",

  /* Media Files carried no guard at its old address either, and the screen's
     own greeting permission decides who may add or delete. Documented at the
     route itself in src/router/index.tsx. */
  'admin-settings/phone/media (index)': "the screen's own greeting permission gates editing",
  'admin-settings/phone/media/greetings': "the screen's own greeting permission gates editing",
  'admin-settings/phone/media/prompts': "the screen's own greeting permission gates editing",
  'admin-settings/phone/media/voicemail': "the screen's own greeting permission gates editing",
};

/* NOT approved - a tracked gap. Empty since the AI console went administrator-only (21 Sep 2026). */
const KNOWN_UNGUARDED = [];

let failed = 0;
const fail = (message) => {
  failed += 1;
  console.error(`FAIL ${message}`);
};

const routes = adminSettingsRoutes();

/* Positive control: a parser that found nothing would pass every check below.
   These three are guarded in the file and must be seen as guarded here. */
const control = ['admin-settings/roles', 'admin-settings/numbers/coverage', 'admin-settings/authentication'];
for (const path of control) {
  const row = routes.find((r) => r.path === path);
  if (!row) fail(`control route ${path} was not found by the parser`);
  else if (!row.guarded) fail(`control route ${path} should be guarded and reads as open`);
}

const allowed = new Set([...Object.keys(DELIBERATELY_OPEN), ...KNOWN_UNGUARDED]);
const open = routes.filter((r) => !r.guarded && !r.redirect).map((r) => r);

for (const row of open) {
  if (!allowed.has(row.path)) {
    fail(`/${row.path} (src/router/index.tsx:${row.line}) has no guard and is not on the allowlist`);
  }
}

const openPaths = new Set(open.map((r) => r.path));
for (const path of allowed) {
  if (!openPaths.has(path)) {
    fail(`allowlist entry "${path}" is stale - it is now guarded or gone. Remove it.`);
  }
}

if (failed) {
  console.error(`${failed} admin-settings guard check(s) failed`);
  process.exit(1);
}
console.log(
  `Admin route guards: ${routes.length} routes read, ${open.length} open and all accounted for ` +
    `(${KNOWN_UNGUARDED.length} tracked as an open gap).`,
);
