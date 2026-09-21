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

/* NOT approved - recorded so this gate stays green while the gap is tracked.
   The AI assistant console has no guarded sibling anywhere in its subtree, so
   there is no permission string to copy and picking one here would be a guess.
   Raised for the security lane on 21 Sep 2026. Delete an entry as it is fixed;
   the staleness check below will tell you when. */
const KNOWN_UNGUARDED = [
  'admin-settings/captain/playground',
  'admin-settings/captain/assistants',
  'admin-settings/captain/documents',
  'admin-settings/captain/faqs',
  'admin-settings/captain/scenarios',
  'admin-settings/captain/actions',
  'admin-settings/captain/actions/toolkit/:slug',
  'admin-settings/captain/tools/new',
  'admin-settings/captain/tools/edit',
  'admin-settings/captain/widgets',
  'admin-settings/captain/widgets/:widgetId',
  'admin-settings/captain/submissions',
  'admin-settings/captain/inboxes',
  'admin-settings/captain/inboxes/:inboxId',
  'admin-settings/captain/inboxes/:inboxId/:tab',
  'admin-settings/captain/inboxes/:inboxId/conversations',
  'admin-settings/captain/inboxes/:inboxId/conversations/:conversationId',
  'admin-settings/captain/conversations',
  'admin-settings/captain/conversations/:conversationId',
  'admin-settings/captain/settings',
  'admin-settings/captain/settings/guardrails',
  'admin-settings/captain/settings/response-guidelines',
  'admin-settings/captain/voice-calls',
  'admin-settings/captain/voice-calls/:inboxId',
];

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
