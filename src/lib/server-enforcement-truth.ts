/* What the server actually does about roles and admin scope, in one place.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS IS A MODULE AND NOT THREE SENTENCES ON THREE SCREENS
 *
 * Three screens made a claim about the server. All three were wrong, in
 * opposite directions, at the same time:
 *
 *   Roles and the capability matrix said the permission tree decides what the
 *   app puts on screen and "the platform does not check them when it answers a
 *   request". It does. Fifty-one distinct permission keys are read across
 *   twenty-two router files.
 *
 *   Admin scope said scope is enforced and an out-of-scope request is refused.
 *   It is not, yet. The guard runs, decides, and writes down what it would have
 *   refused.
 *
 * A screen that denies a guard that is there is as dishonest as one that claims
 * a guard that is not: the first makes an administrator build a workaround they
 * do not need, and the second makes them trust a lock that is open. So the
 * sentences live here, measured once, dated, and read by every screen that
 * needs them.
 *
 * -----------------------------------------------------------------------------
 * THE MEASUREMENT. Host: 104.194.8.181, /var/www/prod/default-api, 21 Sep 2026.
 * Read-only: the running dist files and the .env the running process loaded.
 *
 *   .env line 104   PERMISSION_ENFORCE=enforce
 *   .env line 113   ADMIN_SCOPE_ENFORCE=report
 *
 * The file's mtime is 2026-09-20 07:45:57 and the pm2 process (pid 3205044)
 * started 2026-09-20 07:46:18 — the process is NEWER than the file, so the
 * running service read this .env and not an older one.
 *
 * `middlewares/PermissionGuard.js` is where those two words are spent:
 *   line 131  RequirePermission reads PERMISSION_ENFORCE — "enforce" answers
 *             403 { message, permission }; anything else logs "would have
 *             refused" and calls next().
 *   line  75  the SCOPE question reads ADMIN_SCOPE_ENFORCE FIRST and only falls
 *             back to PERMISSION_ENFORCE when it is unset or empty. It is set.
 *             So the tree refuses and the scope records, and they are two
 *             separate answers from the same middleware.
 *   line 195  RequireInScope (restore, suspend, reactivate — the verbs with no
 *             tree key of their own) takes the same scope mode.
 * `middlewares/ScopeListFilter.js` line 52 reads the same pair, and
 * `routers/userRoute.js` line 39 passes it `{ label: "people", mode: "report" }`
 * explicitly — so list filtering is report mode whatever the env says.
 *
 * Counted the same way, with a control: the fifty-one keys come from
 * `grep -rho 'RequirePermission)(...' routers/` over 22 files; the same search
 * for a token that is not there returns nothing, and `grep -rl RequirePermission
 * routers/` returns the 22 files, so the count is a real count.
 *
 * -----------------------------------------------------------------------------
 * KEEPING IT TRUE WHEN THE SWITCH MOVES
 *
 * Both values are server settings. Either can be changed without a website
 * release, which would leave a flat sentence here stale and nobody would know.
 * So every sentence below is written as a DATED READING — "on 21 September 2026
 * it was set to…" — which stays true whatever happens afterwards, and tells
 * whoever reads it that a newer reading may exist. A screen must never say a
 * bare "is enforced" or "is not enforced" about either of these.
 */

/** When these readings were taken, from the live host. */
export const ENFORCEMENT_READ_ON = '21 September 2026';

/** Router files on 181 that ask the permission tree, and distinct keys they ask for. */
export const ENFORCED_PERMISSION_ROUTERS = 22;
export const ENFORCED_PERMISSION_KEYS = 51;

/* ---- Roles, the capability matrix and the People list -------------------- */

/**
 * What a role's permissions really do.
 *
 * Two clauses, in this order on purpose: the true thing first, the limit after.
 * The old text had only the limit, and read as "none of this is real".
 */
export const PERMISSIONS_ARE_CHECKED_NOTE =
  `These permissions are not only about what the app shows you. The server reads the same tree when it answers a request: on ${ENFORCEMENT_READ_ON} it was set to refuse, and ${ENFORCED_PERMISSION_KEYS} permissions across ${ENFORCED_PERMISSION_ROUTERS} areas — people, numbers, campaigns, recordings, messaging, video, billing — were being checked that way. It is a server setting, so your provider can change it. Anything not on that list still only shapes what you see, so treat a permission you cannot find there as tidying rather than as a lock.`;

/**
 * The older claim, kept so the day somebody reintroduces it a search finds it
 * and this file explains why it was wrong. Never render this.
 */
export const WITHDRAWN_APP_ONLY_CLAIM =
  'these permissions decide what the app puts on screen, and the platform does not check them when it answers a request';

/* ---- Admin scope --------------------------------------------------------- */

/**
 * What a saved admin scope does, and what it does not do yet.
 *
 * "Written down" is not a euphemism: the guard genuinely runs, genuinely
 * decides, and genuinely records the decision. What it does not do is stop
 * anybody, and that is the sentence an administrator needs first.
 */
export const ADMIN_SCOPE_RECORDED_NOTE =
  `A scope is read by the server on every request that removes, edits, re-roles, restores or suspends a person, and an out-of-scope request is written down. It is not refused yet: on ${ENFORCEMENT_READ_ON} the refusal switch was set to record only, so an administrator is not stopped by their scope today. Lists and reports do not filter by scope at all, so they still see everybody. Turning refusal on is a server setting and takes effect without a website release. The account owner always covers the whole company.`;

/** For a row or a button that only becomes real when the switch moves. */
export const TAKES_EFFECT_AFTER_RELEASE =
  'Takes effect after the next release. Until then this is recorded and nothing is stopped.';

/* ---- Invites ------------------------------------------------------------- */

/**
 * Where an invite is sent again from — the exact words for the exact place.
 *
 * The Add-people screen promised "you can send it again from the People list"
 * while the People list had no such button. The button exists now, on the
 * Pending tab, and this sentence names the tab rather than the screen so nobody
 * hunts the Active list for it.
 *
 * Resend only. Revoke sits beside it and is not live yet; it says so on itself,
 * and a promise made here would be read long before anybody saw that.
 */
export const INVITE_RESEND_WHERE =
  'People > Pending, where every invite nobody has accepted is listed with a Resend button beside it.';
