/* PE-4 and PE-7: what the People screens say, against what the server does.
 *
 * -----------------------------------------------------------------------------
 * PE-4 · Invited, not Active
 *
 * Every invite in the September sample was created ACTIVE with a password,
 * never accepted, never logged in — and the badge said Active. Most of that is
 * already fixed on the live host: `UserController.addMember` on 104.194.8.181
 * writes `status: PENDING` when the administrator chose the invite link
 * (read 21 Sep 2026), and `/api/invite` carries inspect, accept, resend and
 * pending. What was left was the words and two missing verbs.
 *
 * Measured on 181, 21 Sep 2026, schema `mycountrymobile_db`:
 *   users             4,189 rows — ACTIVE 2,172 · INACTIVE 2,014 · PENDING 2 ·
 *                     SUSPENDED 1
 *   user_invites      58 rows
 *   never signed in, still ACTIVE, not removed, with an unaccepted invite:  2
 *   CONTROL, same join, accepted invites:                                   8
 *
 * That 2 is the population the dry-run report script lists and does NOT
 * migrate. The 8 is why the 2 is a real 2 and not a broken join.
 *
 * -----------------------------------------------------------------------------
 * PE-7 · No screen may claim a guard that is not there, or deny one that is
 *
 * Measured read-only on 181, /var/www/prod/default-api, 21 Sep 2026:
 *   .env:104  PERMISSION_ENFORCE=enforce      the permission tree REFUSES
 *   .env:113  ADMIN_SCOPE_ENFORCE=report      admin scope RECORDS ONLY
 *   .env mtime 2026-09-20 07:45:57, pm2 pid 3205044 started 07:46:18 — the
 *   process is newer than the file, so this is the env it read.
 *   51 distinct permission keys across 22 router files ask the tree.
 *
 * So §PE-7 asserts that the withdrawn claim is gone from the three screens and
 * that each one now carries the measured sentence. §C is the control: the same
 * text search must find something that IS there.
 */

const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const {
  ROLE_CHANGE_WHILE_INVITED_REASON,
  canChangeRole,
  inviteBadgeText,
  pendingInviteMap,
  personTab,
} = require('./people-screen.build.cjs');

const {
  ADMIN_SCOPE_ENFORCED_NOTE,
  SCOPE_READ_ON,
  GUARD_ROWS_ENFORCE,
  GUARD_ROWS_REPORT,
  GUARD_ROWS_TOTAL,
  WITHDRAWN_OVERSTATED_ENFORCEMENT_CLAIM,
  permissionAreaRows,
  ENFORCEMENT_READ_ON,
  INVITE_RESEND_WHERE,
  PERMISSIONS_ARE_CHECKED_NOTE,
  WITHDRAWN_APP_ONLY_CLAIM,
} = require('./server-enforcement-truth.build.cjs');

const { INVITE_REVOKE_LIVE, REVOKE_NOT_LIVE_NOTE } = require('./invite-revoke.build.cjs');

const src = (relative) => readFileSync(join(__dirname, '..', 'src', relative), 'utf8');

const peopleScreen = src('pages/admin-settings/people/people-screen.tsx');
const adminScope = src('pages/admin-settings/roles/admin-scope/index.tsx');
const capabilityMatrix = src('pages/admin-settings/roles/capability-matrix/index.tsx');
const defaultPermissions = src('pages/admin-settings/roles/default-permissions/index.tsx');
const inviteOptions = src('pages/admin-settings/people/add-users/setup-options/index.tsx');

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

/* The gateway's pending list, in the shape UserInviteService.pendingForCompany
   sends it (user_uuid, email, first_name, last_name, sent_at, expires_at,
   expired). Two rows: one open, one expired. */
const NOW = new Date('2026-09-21T12:00:00Z');
const PENDING_ROWS = [
  {
    user_uuid: 'p-open',
    email: 'new@example.com',
    first_name: 'New',
    last_name: 'Person',
    sent_at: '2026-09-20T09:14:00Z',
    expires_at: '2026-09-23T09:14:00Z',
    expired: false,
  },
  {
    user_uuid: 'p-expired',
    email: 'old@example.com',
    first_name: 'Old',
    last_name: 'Invite',
    sent_at: '2026-09-03T08:00:00Z',
    expires_at: '2026-09-06T08:00:00Z',
    expired: true,
  },
];

const invites = pendingInviteMap(PENDING_ROWS, NOW);

/* ---- PE-4 · 1 · The badge says Invited, with the date it was sent -------- */

{
  ok('PE-4.1 both pending rows are mapped', invites.size === 2);

  const open = invites.get('p-open');
  ok('PE-4.2 the sent date is read', open.sentAt instanceof Date);
  ok('PE-4.3 the badge says Invited', inviteBadgeText(open).startsWith('Invited'));
  /* The date reads through the same "Today / Yesterday / 3 Sep" helper the
     last-signed-in column uses, so an invite sent yesterday says "Yesterday
     09:14" rather than a bare date. What matters is that the badge carries
     whatever that helper produced, not which of its three shapes it chose. */
  ok('PE-4.4 the helper produced a sent date', open.sentText !== '');
  ok('PE-4.4b and the badge carries it', inviteBadgeText(open).includes(open.sentText));
  is('PE-4.5 the badge never says Pending', inviteBadgeText(open).includes('Pending'), false);
  is('PE-4.6 nor Active', inviteBadgeText(open).includes('Active'), false);

  const expired = invites.get('p-expired');
  ok('PE-4.7 an expired invite says so', inviteBadgeText(expired).includes('expired'));
  ok('PE-4.8 and still says when it was sent', inviteBadgeText(expired).includes('3 Sep'));

  /* A build that does not send sent_at must still say something true. */
  const noDate = pendingInviteMap([{ user_uuid: 'x', expires_at: '2026-09-23T09:14:00Z' }], NOW).get('x');
  is('PE-4.9 with no sent date the badge is a plain Invited', inviteBadgeText(noDate), 'Invited');
  is('PE-4.10 no date is invented from the expiry', noDate.sentText, '');
  is('PE-4.11 and no invite at all still reads Invited', inviteBadgeText(undefined), 'Invited');
}

/* ---- PE-4 · 2 · Active only on first accepted sign-in -------------------- */

{
  /* The two shapes that mean "invited": the row's own PENDING status, and an
     open invite row. Either is enough — the status is what the server writes
     today and the invite row is what survives a status column somebody edited
     by hand. */
  is('PE-4.12 a PENDING row is on the Pending tab', personTab({ uuid: 'z', state: 'PENDING' }, new Map()), 'pending');
  is('PE-4.13 so is an ACTIVE row with an open invite', personTab({ uuid: 'p-open', state: 'ACTIVE' }, invites), 'pending');
  is('PE-4.14 CONTROL an ACTIVE row with no invite is Active', personTab({ uuid: 'q', state: 'ACTIVE' }, invites), 'active');
  is('PE-4.15 a suspended person stays on the Active tab with their chip', personTab({ uuid: 'q', state: 'SUSPENDED' }, invites), 'active');
}

/* ---- PE-4 · 3 · No role change while invited ----------------------------- */

{
  const invited = canChangeRole({ uuid: 'p-open', state: 'ACTIVE' }, invites);
  is('PE-4.16 an invited person\'s role cannot be changed', invited.allowed, false);
  is('PE-4.17 with the reason that explains why', invited.reason, ROLE_CHANGE_WHILE_INVITED_REASON);
  ok('PE-4.18 and the reason says what to do instead', ROLE_CHANGE_WHILE_INVITED_REASON.includes('signed in once'));

  is('PE-4.19 a PENDING row is refused on its status alone', canChangeRole({ uuid: 'zz', state: 'PENDING' }, new Map()).allowed, false);
  is('PE-4.20 CONTROL an accepted, active person can be re-roled', canChangeRole({ uuid: 'q', state: 'ACTIVE' }, invites).allowed, true);
  is('PE-4.21 CONTROL so can a suspended one', canChangeRole({ uuid: 'q', state: 'SUSPENDED' }, invites).allowed, true);

  ok('PE-4.22 the screen asks before offering the menu item', peopleScreen.includes('canChangeRole('));
  ok('PE-4.23 and before sending a bulk role change', peopleScreen.includes('still invited'));
}

/* ---- PE-4 · 4 · Resend and Revoke exist, and Revoke says it is not live -- */

{
  ok('PE-4.24 Resend is on the screen', peopleScreen.includes('doResend('));
  ok('PE-4.25 Revoke is on the screen', peopleScreen.includes('Revoke'));

  /* The honesty rule. `/api/invite/revoke` is not on 181 — the running
     inviteRoute.js has inspect, accept, resend and pending and no revoke — so
     the button must not look live. */
  is('PE-4.26 the revoke flag is off', INVITE_REVOKE_LIVE, false);
  ok('PE-4.27 the button is disabled while it is off', peopleScreen.includes('disabled={!INVITE_REVOKE_LIVE'));
  ok('PE-4.28 and the reason is on the page, not only in a tooltip', peopleScreen.includes('REVOKE_NOT_LIVE_NOTE'));
  ok('PE-4.29 the note uses the agreed words for "not until the next release"', REVOKE_NOT_LIVE_NOTE.includes('after the next release'));
  ok('PE-4.30 and says plainly that it does nothing today', REVOKE_NOT_LIVE_NOTE.includes('does nothing today'));
  ok('PE-4.31 while pointing at the verb that does work', REVOKE_NOT_LIVE_NOTE.includes('Resend still works'));
}

/* ---- PE-7 · The three screens, against the measured server --------------- */

{
  /* The withdrawn claim, in the words it was written in, must be gone from all
     three. Matched loosely because the screens wrapped it differently. */
  const claimFragment = 'does not check them when it answers a request';
  is('PE-7.1 the capability matrix no longer denies the server check', capabilityMatrix.includes(claimFragment), false);
  is('PE-7.2 nor does default permissions', defaultPermissions.includes(claimFragment), false);
  ok('PE-7.3 the withdrawn wording is recorded so it cannot quietly return', WITHDRAWN_APP_ONLY_CLAIM.includes(claimFragment));

  /* "In this app only" is a claim that nothing checks it further down. It must
     not be worn by a card describing permissions that the server refuses on. */
  is('PE-7.4 the capability matrix does not badge the model card app-only', capabilityMatrix.includes('status="app-only"'), false);
  is('PE-7.5 nor does default permissions badge its tier card app-only', defaultPermissions.includes('status="app-only"'), false);

  ok('PE-7.6 both carry the measured sentence', capabilityMatrix.includes('PERMISSIONS_ARE_CHECKED_NOTE') && defaultPermissions.includes('PERMISSIONS_ARE_CHECKED_NOTE'));
  ok('PE-7.7 which says the server reads the same tree', PERMISSIONS_ARE_CHECKED_NOTE.includes('The server reads the same tree'));

  /* PE-7-a. The first correction overshot: it named seven areas as "being
     checked" and five of them refuse nobody. The note is now BUILT from the
     measured census rather than written, so what is asserted here is that it
     leads with the limit and carries the real split. The per-area labels are
     re-derived from the fixture in tests/server-enforcement-truth-test.cjs. */
  ok('PE-7.8 it carries the measured split of guarded routes',
    PERMISSIONS_ARE_CHECKED_NOTE.includes(String(GUARD_ROWS_TOTAL))
    && PERMISSIONS_ARE_CHECKED_NOTE.includes(String(GUARD_ROWS_REPORT))
    && PERMISSIONS_ARE_CHECKED_NOTE.includes(String(GUARD_ROWS_ENFORCE)));
  ok('PE-7.8b and says most of it RECORDS rather than refuses',
    PERMISSIONS_ARE_CHECKED_NOTE.includes('WRITE DOWN a refusal rather than make one'));
  ok('PE-7.9 the withdrawn overstated claim is recorded, not rendered',
    WITHDRAWN_OVERSTATED_ENFORCEMENT_CLAIM.includes('51 permissions across 22 areas')
    && !PERMISSIONS_ARE_CHECKED_NOTE.includes('51 permissions across 22 areas'));
  ok('PE-7.9b the five areas PE-7-a was raised over are not called refused', (() => {
    const refused = permissionAreaRows().filter((r) => r.status === 'refused').map((r) => r.label);
    return !['Numbers', 'Campaigns', 'Messaging and fax', 'Video', 'Billing'].some((a) => refused.includes(a));
  })());
  ok('PE-7.9c CONTROL something IS still refused, so 9b is not vacuous',
    permissionAreaRows().some((r) => r.status === 'refused'));

  /* Admin scope on 695 (read 12 Oct 2026): PERMISSION_ENFORCE=enforce, so the
     person routes refuse out-of-scope requests; the extension and manager
     routes pass mode "report" and only write them down. The sentence must say
     both halves, and must not make a flat undated claim either way. */
  is('PE-7.10 admin scope makes no flat "is refused" claim', adminScope.includes('is refused'), false);
  ok('PE-7.11 it carries the measured sentence instead', adminScope.includes('ADMIN_SCOPE_ENFORCED_NOTE'));
  ok('PE-7.12 which names what is refused', ADMIN_SCOPE_ENFORCED_NOTE.includes('set to refuse') && ADMIN_SCOPE_ENFORCED_NOTE.includes('remove, restore, edit'));
  ok('PE-7.13 and that extension and manager changes are refused too', ADMIN_SCOPE_ENFORCED_NOTE.includes('extension or manager of'));
  ok('PE-7.14 and that People narrows while reports do not', ADMIN_SCOPE_ENFORCED_NOTE.includes('People screen lists only the people they cover') && ADMIN_SCOPE_ENFORCED_NOTE.includes('not filtered by scope'));

  /* Both sentences are server settings that can move without a website
     release, so both must be written as a dated reading rather than a flat
     "is" — otherwise they go stale silently the day somebody flips the env. */
  ok('PE-7.15 the permission sentence is dated', PERMISSIONS_ARE_CHECKED_NOTE.includes(ENFORCEMENT_READ_ON));
  ok('PE-7.16 the scope sentence is dated', ADMIN_SCOPE_ENFORCED_NOTE.includes(SCOPE_READ_ON));
  ok('PE-7.17 the permission sentence says it is a server setting', PERMISSIONS_ARE_CHECKED_NOTE.includes('server setting'));
  ok('PE-7.18 the scope sentence says the same', ADMIN_SCOPE_ENFORCED_NOTE.includes('server setting'));

  /* The invite blurb promised a button that did not exist. */
  ok('PE-7.19 the invite blurb points at where the button really is', inviteOptions.includes('INVITE_RESEND_WHERE'));
  ok('PE-7.20 which names the Pending tab', INVITE_RESEND_WHERE.includes('Pending'));
  ok('PE-7.21 and names Resend', INVITE_RESEND_WHERE.includes('Resend'));
  is('PE-7.22 and does NOT promise Revoke, which is not live', INVITE_RESEND_WHERE.includes('Revoke'), false);
  ok('PE-7.23 the blurb says they stay Invited rather than Active', inviteOptions.includes('Invited rather than Active'));
}

/* ---- C · Controls -------------------------------------------------------- */

{
  /* A zero from a text search proves nothing until the same search finds a
     control of the same shape, in the same file. */
  ok('C.1 CONTROL the capability matrix text was really read', capabilityMatrix.includes('The six kinds of person'));
  is('C.2 CONTROL and a token that is not there is not found', capabilityMatrix.includes('zzzz_not_a_real_claim'), false);
  ok('C.3 CONTROL the admin scope text was really read', adminScope.includes('Admin scope'));
  is('C.4 CONTROL and a token that is not there is not found', adminScope.includes('zzzz_not_a_real_claim'), false);
  ok('C.5 CONTROL default permissions was really read', defaultPermissions.includes('What each kind of person should get'));
  ok('C.6 CONTROL the people screen was really read', peopleScreen.includes('Pending invites'));
  ok('C.7 CONTROL the invite options screen was really read', inviteOptions.includes('Send them an invite link'));

  /* `status="app-only"` is a real string that this codebase uses, so PE-7.4
     and PE-7.5 are not passing because the spelling is wrong. Somewhere still
     uses it legitimately — access-control's own card does not, but the
     SettingCard component defines it. */
  const settingCard = src('components/mcm/setting-card.tsx');
  ok('C.8 CONTROL "app-only" is a real status the component supports', settingCard.includes("'app-only'"));

  /* The badge helper must genuinely vary, or PE-4.3 to PE-4.8 pass by
     accident. */
  const a = inviteBadgeText(invites.get('p-open'));
  const b = inviteBadgeText(invites.get('p-expired'));
  ok('C.9 CONTROL the open and expired badges differ', a !== b);

  /* canChangeRole must genuinely refuse AND genuinely allow. Both directions
     are asserted above; this is the pair check. */
  const allowed = canChangeRole({ uuid: 'free', state: 'ACTIVE' }, invites).allowed;
  const refused = canChangeRole({ uuid: 'p-open', state: 'ACTIVE' }, invites).allowed;
  ok('C.10 CONTROL it answers differently for the two cases', allowed !== refused);
}

console.log(`people-invite-truth: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
