/* Who the screen thinks may do what.
 *
 * The important property is the one that is easy to get wrong: until
 * platform-api serves a permission list, today's login answer must behave
 * exactly as it does now. A hook that hid controls because it could not find a
 * key it has never been sent would break the console for the one administrator
 * who exists.
 *
 * Hiding a control is a convenience. The server gate is the control.
 */
const P = require('./permissions.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- the legacy login answer allows everything ---');
/* The shape the admin API returns today: a token and role SA, no permissions. */
const LEGACY = { token: 'abc', role: 'SA', email: 'admin@mycountrymobile.com' };
let state = P.derivePermissions(LEGACY);
t('it is recognised as legacy', state.mode === 'legacy-all');
t('every key is allowed', P.can(state, 'company.purge') === true);
t('including one nobody has defined', P.can(state, 'not.a.real.key') === true);
t('an AD role degrades the same way', P.derivePermissions({ role: 'AD' }).mode === 'legacy-all');
t('a nested role is found', P.derivePermissions({ result: { role: 'SA' } }).mode === 'legacy-all');
t('an answer with no role at all still works', P.derivePermissions({ token: 'x' }).mode === 'legacy-all');
t('so does nothing at all', P.derivePermissions(null).mode === 'legacy-all');
t('and a missing state allows everything', P.can(null, 'rate.publish') === true);

console.log('  --- the new answer is obeyed ---');
/* GET /api/platform/v1/auth/me -> { admin, permissions, scope } */
const SUPPORT = { admin: { email: 'l1@x' }, permissions: ['company.view', 'call.view'], scope: 'all' };
state = P.derivePermissions(SUPPORT);
t('the keys are read', state.mode === 'keys');
t('a held key is allowed', P.can(state, 'company.view') === true);
t('a key not held is not', P.can(state, 'rate.publish') === false);
t('the scope comes with it', state.scope === 'all');
t('an empty list allows nothing', P.can(P.derivePermissions({ permissions: [] }), 'company.view') === false);
t('rubbish in the list is dropped', P.derivePermissions({ permissions: ['a', 7, null] }).keys.length === 1);
t('an item with no key is always shown', P.can(state, null) === true);

console.log('  --- refusals name the act, not the screen ---');
t('carrier.view reads as an act', P.actFor('carrier.view') === 'view carriers');
t('recording.play reads as an act', P.actFor('recording.play') === 'play a recording');
t('an unknown key has no wording', P.actFor('made.up') === null);
t('the catalogue knows the pack keys', P.isKnownPermission('impersonate.start') === true);
/* impersonate.stop is a real key - deliberately separate from start, so that
   ending an impersonation is never blocked by a re-auth prompt. The control
   below uses a key that genuinely does not exist. */
t('and the separate stop key exists too', P.isKnownPermission('impersonate.stop') === true);
t('and it does not invent keys', P.isKnownPermission('impersonate.pause') === false);
t('the copy names the act', P.deniedCopy('carrier.view') === 'You do not have access to: view carriers.');
t('the copy falls back cleanly', P.deniedCopy('made.up') === 'You do not have access to this.');
t("the server's own words win", P.deniedCopy('carrier.view', 'Ask finance.') === 'Ask finance.');

console.log('  --- the navigation hides what cannot be reached ---');
const NAV = [
  { title: 'Overview', items: [{ label: 'Dashboard', permission: 'dashboard.view' }] },
  { title: 'Settings', items: [
    { label: 'Carrier', permission: 'carrier.view' },
    { label: 'Rate Cards', permission: 'rate.view' },
  ] },
];
let visible = P.visibleNavSections(NAV, P.derivePermissions(LEGACY));
t('the legacy administrator sees the lot', visible.length === 2 && visible[1].items.length === 2);
visible = P.visibleNavSections(NAV, P.derivePermissions({ permissions: ['dashboard.view', 'rate.view'] }));
t('a scoped one loses the carrier link', visible[1].items.length === 1);
t('and keeps the one they hold', visible[1].items[0].label === 'Rate Cards');
visible = P.visibleNavSections(NAV, P.derivePermissions({ permissions: ['dashboard.view'] }));
t('a section with nothing left disappears', visible.length === 1);
t('its heading goes with it', visible.find((s) => s.title === 'Settings') === undefined);
t('the original list is not altered', NAV[1].items.length === 2);
t('an empty navigation is not an error', P.visibleNavSections([], P.derivePermissions(LEGACY)).length === 0);

/* Every entry the console draws must carry a key from the catalogue, or the
   permission work will quietly skip a page. */
console.log('  --- every nav key is in the catalogue ---');
const NAV_KEYS = [
  'dashboard.view', 'company.view', 'organisation.view', 'plan.view', 'addon.view',
  'did.view', 'cost.view', 'ai.view', 'notification.view', 'call.view', 'meeting.view',
  'sms.view', 'billing.view', 'alert.view', 'otp.master', 'dnc.view', 'carrier.view', 'rate.view',
];
t('all of them are known', NAV_KEYS.every((key) => P.isKnownPermission(key)));
t('the control holds: an invented one is not', P.isKnownPermission('dashboard.viewx') === false);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
