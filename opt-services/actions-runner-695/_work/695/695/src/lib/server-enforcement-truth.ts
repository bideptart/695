/* What the server actually does about roles and admin scope, in one place.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS IS A MODULE AND NOT THREE SENTENCES ON THREE SCREENS
 *
 * Three screens made a claim about the server. All three were wrong, in
 * opposite directions, at the same time. A screen that denies a guard that is
 * there is as dishonest as one that claims a guard that is not: the first makes
 * an administrator build a workaround they do not need, and the second makes
 * them trust a lock that is open. So the sentences live here, measured once,
 * dated, and read by every screen that needs them.
 *
 * -----------------------------------------------------------------------------
 * WHY THE FIRST CORRECTION WAS ALSO WRONG, AND WHAT CHANGED
 *
 * The first version of this file replaced "the platform does not check them"
 * with "51 permissions across 22 areas — people, numbers, campaigns,
 * recordings, messaging, video, billing — were being checked that way".
 *
 * Five of those seven areas refuse nobody. The count was taken one level too
 * high: `RequirePermission` reads a PER-CALL `options.mode` BEFORE it reads
 * PERMISSION_ENFORCE —
 *
 *     const mode = options.mode || mcmPermissionModeStrict(process.env.PERMISSION_ENFORCE);
 *
 * — and most routers carry a file-level `const mcmShadow = { mode: "report" }`
 * which they pass BY VARIABLE. Counting routers that mention the guard counts
 * those as enforcing. They are not. The env being set to `enforce` decides
 * nothing for a call site that overrides it.
 *
 * So the numbers below are no longer a count of routers. They are an
 * ARGUMENT-LEVEL census, and the labels on screen are DERIVED from it rather
 * than written by hand — see `deriveAreaStatus`. A sentence cannot claim more
 * than was measured if no human writes the sentence.
 *
 * -----------------------------------------------------------------------------
 * THE MEASUREMENT. Host: 104.194.8.181 (`reliablesite`), read-only, 21 Sep 2026.
 *
 *   .env line 104   PERMISSION_ENFORCE=enforce
 *   .env line 113   ADMIN_SCOPE_ENFORCE=report
 *
 * The file's mtime is 2026-09-20 07:45:57 and the running process is newer than
 * it, so the service read this .env and not an older one.
 *
 * THE PID MOVED WHILE THIS LANE WAS WORKING, AND IT DOES NOT CHANGE THE READING.
 * The audit recorded pid 3205044, started 2026-09-20 07:46:18. Re-checked at
 * 11:17 UTC on 21 Sep, default-api is pid 475745, started 11:16:53 that morning
 * — pm2 restart number 174, by somebody else; nothing in this lane has ever
 * written to 181. The reading survives because it was taken from FILES, not
 * from the process:
 *   · the five dist files this lane reads are byte-identical before and after
 *     (md5s re-verified against the fixtures in this repo after the restart);
 *   · the .env mtime is unchanged, and the new process is still newer than it.
 * So the restart re-read the same .env and is running the same bytes. A pid
 * quoted as evidence goes stale on the next restart; a file md5 does not, which
 * is why the fixture rather than the pid is what the test asserts against.
 *
 * The per-route census is the fixture
 * `backend-patches/account-people-truth/fixtures/live-dist-routes-20260921.json`
 * (md5 16bbdf999afa4dbdbd1264ab91f5253f), copied byte-for-byte from
 * origin/security/api-guard-truth-20260921 at commit 12cbb1c5. That lane parses
 * the live dist argument-by-argument and resolves the `mcmShadow` variable
 * form. This lane re-measured 181 with a separately written scanner and agrees
 * on all 21 files and on all 7 that enforce; see the fixture's PROVENANCE.md for
 * the unit difference in the totals and for the one place the human audit
 * differed (two dead call sites inside a block comment in callQueueRoute.js).
 *
 * `tests/server-enforcement-truth-test.cjs` re-derives every number and every
 * label below from that fixture on each run, and FAILS if an area is labelled
 * "refused" without an enforce-mode row to cite.
 *
 * -----------------------------------------------------------------------------
 * KEEPING IT TRUE WHEN THE SWITCH MOVES
 *
 * Both env values are server settings and either can change without a website
 * release. So every sentence is written as a DATED READING — "on 21 September
 * 2026 it was set to…" — which stays true whatever happens afterwards. A screen
 * must never say a bare "is enforced" or "is not enforced" about either.
 */

/** When these readings were taken, from the live host. */
export const ENFORCEMENT_READ_ON = '21 September 2026';

/** The host every reading below came from. Named because five rows were once evidenced against a retired machine. */
export const ENFORCEMENT_HOST = '104.194.8.181';

/** The fixture the numbers are derived from, and the commit it was copied from. */
export const ENFORCEMENT_FIXTURE =
  'backend-patches/account-people-truth/fixtures/live-dist-routes-20260921.json';
export const ENFORCEMENT_FIXTURE_MD5 = '16bbdf999afa4dbdbd1264ab91f5253f';
export const ENFORCEMENT_FIXTURE_SOURCE_COMMIT = '12cbb1c5c6b68d0f780337b0120a74f7aa2f39aa';

/* ---- The census ----------------------------------------------------------- */

/** Router files on 181 that ask the permission tree at all. */
export const GUARDED_ROUTER_FILES = 21;

/** Distinct permission keys those files name. */
export const GUARDED_PERMISSION_KEYS = 47;

/** Route x guard pairs, and how they split. Not "routers": see the header. */
export const GUARD_ROWS_TOTAL = 117;
export const GUARD_ROWS_ENFORCE = 27;
export const GUARD_ROWS_REPORT = 90;

/** Keys with at least one call site that refuses today. */
export const KEYS_WITH_AN_ENFORCING_SITE = 7;

export type AreaEnforcement = 'refused' | 'partly' | 'recorded' | 'unguarded';

export interface PermissionArea {
  id: string;
  /** What an administrator calls this on screen. */
  label: string;
  /** Every permission key in the fixture that belongs to this area. */
  keys: readonly string[];
  /** Route x guard rows for those keys that REFUSE today. */
  enforceRows: number;
  /** Route x guard rows for those keys that only RECORD today. */
  reportRows: number;
  /** Where the refusals are, for the citation beside the row. */
  enforcedVia: readonly string[];
  /** Where the recording-only routes are. */
  recordedVia: readonly string[];
  /**
   * PE-7-b. Routes that RETURN this area's data and ask the permission tree
   * NOTHING AT ALL.
   *
   * The census counts route x guard rows, so a route with no guard contributes
   * no row — and an area could therefore be called "refused" on the strength of
   * routes that guard something else entirely. Call reports was exactly that:
   * all eight enforcing rows manage report SCHEDULES, while every route that
   * hands back the calls themselves carries `AuthMiddleware` and nothing more.
   * Naming them here is what lets an unguarded route pull an area's status DOWN.
   */
  unguardedDataRoutes?: readonly string[];
}

/**
 * Every permission key on the live host, grouped the way an administrator reads
 * the Roles screen.
 *
 * The grouping is the only hand-written thing here. The counts are copied from
 * the fixture and the test re-derives them; the STATUS is computed, never typed.
 * The test also asserts the grouping is exhaustive — all 47 keys, each in
 * exactly one area — so a key added by a future backend build cannot quietly
 * fall outside the table and be described by nothing.
 */
export const PERMISSION_AREAS: readonly PermissionArea[] = [
  {
    id: 'people',
    label: 'People',
    keys: [
      'account_setting.access.USER.action.view',
      'account_setting.access.USER.action.add',
      'account_setting.access.USER.action.edit',
      'account_setting.access.USER.action.delete',
    ],
    enforceRows: 13,
    reportRows: 3,
    enforcedVia: ['routers/userRoute.js (/api/user)', 'routers/sipDeviceRoute.js (/api/desk-phones)'],
    recordedVia: ['routers/siteRoute.js (/api/site)'],
  },
  {
    id: 'sites',
    label: 'Sites and offices',
    keys: [
      'account_setting.access.SITE.action.view',
      'account_setting.access.SITE.action.add',
      'account_setting.access.SITE.action.edit',
      'account_setting.access.SITE.action.delete',
    ],
    enforceRows: 0,
    reportRows: 9,
    enforcedVia: [],
    recordedVia: ['routers/siteRoute.js (/api/site)'],
  },
  {
    id: 'numbers',
    label: 'Numbers',
    keys: [
      'virtual_numbers.access.VIRTUAL_NUMBER.action.assign_number',
      'virtual_numbers.access.VIRTUAL_NUMBER.action.buy',
      'virtual_numbers.access.VIRTUAL_NUMBER.action.release',
      'virtual_numbers.access.VIRTUAL_NUMBER.action.remove_forwarding',
      'virtual_numbers.access.VIRTUAL_NUMBER.action.set_forwarding',
      'virtual_numbers.access.VIRTUAL_NUMBER.action.update_forwarding',
      'virtual_numbers.action.buy',
    ],
    enforceRows: 0,
    reportRows: 13,
    enforcedVia: [],
    recordedVia: ['routers/didRoute.js (/api/did)', 'routers/faxRoute.js (/api/fax)'],
  },
  {
    id: 'campaigns',
    label: 'Campaigns',
    keys: [
      'campaign.action.add/.edit',
      'campaign.action.delete',
      'campaign.action.pause',
      'campaign.action.summary',
      'campaign.action.view',
    ],
    enforceRows: 0,
    reportRows: 17,
    enforcedVia: [],
    recordedVia: ['routers/campaignRoute.js (/api/campaign)'],
  },
  {
    id: 'call_recordings',
    label: 'Call recordings',
    keys: ['reports.action.call_recording_listen'],
    enforceRows: 1,
    reportRows: 0,
    enforcedVia: ['routers/mediaRoute.js (/api/media)'],
    recordedVia: [],
  },
  {
    id: 'call_reports',
    label: 'Call reports',
    keys: ['reports.action.call'],
    /* All eight manage report SCHEDULES — /report/schedules/{types,list,get,
       create,update,toggle,delete,run-now}. Not one of them returns a call. */
    enforceRows: 8,
    reportRows: 0,
    enforcedVia: ['routers/TenantRouter/tenantReportSchedules.js (/api/tenant), schedule management only'],
    recordedVia: [],
    /* Read on 181 (104.194.8.181) from /var/www/prod/default-api/dist/routers/
       tenantRoute.js, md5 37524bfa48a28e9d5a3dd9634c81bb16, mtime 2026-09-15
       17:34:22 UTC, on 21 Sep 2026. Every one carries AuthMiddleware and no
       RequirePermission. CONTROL: the same grep over the same file finds
       RequirePermission on lines 51, 52, 55, 56, 57 and 61, so the absence is
       the file's and not the reader's. */
    unguardedDataRoutes: [
      'routers/tenantRoute.js:32 POST /api/tenant/call-history',
      'routers/tenantRoute.js:33 POST /api/tenant/local-call-list',
      'routers/tenantRoute.js:34 POST /api/tenant/report/call-list',
      'routers/tenantRoute.js:35 POST /api/tenant/report/phone-call-list',
      'routers/tenantRoute.js:36 POST /api/tenant/report/call-analytics',
      'routers/tenantRoute.js:37 POST /api/tenant/report/inbound-calls',
      'routers/tenantRoute.js:38 POST /api/tenant/report/call-volume',
      'routers/tenantRoute.js:41 POST /api/tenant/report/call-queue',
      'routers/tenantRoute.js:42 POST /api/tenant/report/call-queue/list',
      'routers/tenantRoute.js:43 POST /api/tenant/report/call-queue/series',
      'routers/tenantRoute.js:44 POST /api/tenant/calls/graph',
      'routers/tenantRoute.js:45 DELETE /api/tenant/report/call-list/delete/:uuid',
      'routers/tenantRoute.js:46 POST /api/tenant/report/history/:uuid',
      'routers/tenantRoute.js:73 POST /api/tenant/xml/call-logs',
    ],
  },
  {
    id: 'messaging',
    label: 'Messaging and fax',
    keys: [
      'messages.action.send_message',
      'messages.action.send_fax',
      'omni_channel.action.add_team',
      'omni_channel.action.delete',
      'omni_channel.action.edit',
      'omni_channel.action.send',
    ],
    enforceRows: 0,
    reportRows: 11,
    enforcedVia: [],
    recordedVia: [
      'routers/smsV1Route.js (/api/v1)',
      'routers/omniRoute.js (/api/omni)',
      'routers/faxRoute.js (/api/fax)',
    ],
  },
  {
    id: 'video',
    label: 'Video',
    keys: [
      'video.access.RECORDING',
      'video.action.create',
      'video.action.delete',
      'video.action.invite',
    ],
    enforceRows: 0,
    reportRows: 4,
    enforcedVia: [],
    recordedVia: ['routers/smsV1Route.js (/api/v1)'],
  },
  {
    id: 'billing',
    label: 'Billing',
    keys: ['billing.action.cancel_plan', 'billing.action.change_plan', 'billing.action.renew_plan'],
    enforceRows: 0,
    reportRows: 5,
    enforcedVia: [],
    recordedVia: ['routers/planRoute.js (/api/plan)', 'routers/paymentRoute.js (/api/payment)'],
  },
  {
    id: 'contacts',
    label: 'Contacts',
    keys: ['contact.action.add', 'contact.action.delete', 'contact.action.edit'],
    enforceRows: 0,
    reportRows: 5,
    enforcedVia: [],
    recordedVia: ['routers/contactRoute.js (/api/contact)'],
  },
  {
    id: 'phone_system',
    label: 'Phone system',
    keys: [
      'phone_system_action.access.QUEUE.action.add/.edit',
      'phone_system_action.access.QUEUE.action.delete',
      'phone_system_action.action.add/.edit',
      'phone_system_action.action.delete',
      'phone_system_action.action.edit',
    ],
    enforceRows: 5,
    reportRows: 8,
    enforcedVia: [
      'routers/auditRoute.js (/api/audit)',
      'routers/TenantRouter/tenantCompanySettings.js (/api/tenant)',
      'routers/TenantRouter/tenantUserTemplate.js (/api/tenant)',
    ],
    recordedVia: [
      'routers/callQueueRoute.js (/api/call-queue)',
      'routers/tenantRoute.js (/api/tenant)',
      'routers/TenantRouter/tenantCallHandling.js (/api/tenant)',
      'routers/TenantRouter/tenantDepartment.js (/api/tenant)',
    ],
  },
  {
    id: 'greetings',
    label: 'Greetings',
    keys: [
      'settings.action.greeting.add',
      'settings.action.greeting.delete',
      'settings.action.greeting.edit',
    ],
    enforceRows: 0,
    reportRows: 5,
    enforcedVia: [],
    recordedVia: ['routers/tenantRoute.js (/api/tenant)'],
  },
  {
    id: 'integrations',
    label: 'Integrations',
    keys: ['integration.action.action_performed'],
    enforceRows: 0,
    reportRows: 10,
    enforcedVia: [],
    recordedVia: ['routers/crmRoute.js (/api/crm)'],
  },
];

/* ---- Since the census ------------------------------------------------------ */

/**
 * Routes that refuse today and are NOT in the 21 September census, because a
 * later server change put a refusing guard on them.
 *
 * The census above is a dated reading of one fixture and is left exactly as it
 * was measured: its counts are the fixture's, and the test re-derives them. But
 * a reading that is left alone goes stale the day the server changes, and for
 * Billing it had: the table called every billing permission "recorded, not yet
 * refused" while four routes had begun to refuse.
 *
 * So what changed afterwards is written here, each entry dated and naming the
 * server change it came with, and `permissionAreaRows()` adds it to the
 * census's rows before a label is derived. An entry is added only for a guard
 * that is passed in the route's own argument list WITHOUT the report-mode
 * override, i.e. one that follows PERMISSION_ENFORCE (read as `enforce` on the
 * date above). It is still a reading: the same switch can move.
 *
 * Billing, round 3 of the fax and numbers work (docs/FAX-ROUND-3.md; server
 * patch `numbers-round-3`, marker MCM_NUMBERS_ROUND3_V1, and the plan-wiring
 * patch that followed it): `billing.action.change_plan` is asked before an
 * add-on is bought or stopped and before a plan change is scheduled or
 * withdrawn. Somebody without it is answered 403 with the server's sentence
 * and `permission: "billing.action.change_plan"`. The census's five recording
 * rows for Billing are untouched by this: renewing and paying for a plan still
 * only record, which is why the area is "partly" and not "refused".
 */
export interface EnforcementAmendment {
  /** The area of PERMISSION_AREAS this adds to. */
  areaId: string;
  key: string;
  /** Route x guard rows that refuse, in the census's own unit. */
  enforceRows: number;
  /** Where they are, for the citation. */
  enforcedVia: readonly string[];
  /** What somebody without the permission can no longer do, as a clause. */
  refuses: string;
  /** The server change it came with. */
  since: string;
}

export const ENFORCEMENT_AMENDED_ON = 'October 2026';

export const ENFORCEMENT_AMENDMENTS: readonly EnforcementAmendment[] = [
  {
    areaId: 'billing',
    key: 'billing.action.change_plan',
    enforceRows: 4,
    enforcedVia: [
      'routers/companyAddonRoute.js (POST /api/company-addon/buy, POST /api/company-addon/cancel)',
      'routers/planRoute.js (POST /api/plan/change/request, GET /api/plan/cancel/request/:uuid)',
    ],
    refuses: 'buying or stopping an add-on, and scheduling or withdrawing a plan change',
    since: `the round-3 server change of ${ENFORCEMENT_AMENDED_ON}`,
  },
];

/** A census area with whatever has been added to it since. */
export const amendedArea = (area: PermissionArea): PermissionArea => {
  const added = ENFORCEMENT_AMENDMENTS.filter((entry) => entry.areaId === area.id);
  if (!added.length) return area;
  return {
    ...area,
    enforceRows: area.enforceRows + added.reduce((n, entry) => n + entry.enforceRows, 0),
    enforcedVia: [...area.enforcedVia, ...added.flatMap((entry) => entry.enforcedVia)],
  };
};

/**
 * The label for an area, computed from its rows and never written by hand.
 *
 * An UNGUARDED data route beats everything else. It is the only input here that
 * is an absence rather than a count, and it has to be able to pull a status
 * down on its own: an area whose data can be fetched with no permission check
 * is not "refused" however many of its OTHER routes refuse.
 *
 * After that: "refused" requires at least one enforce-mode row AND no
 * report-mode row. "partly" is the honest answer where both exist — it is the
 * state People is actually in, and rounding it up to "refused" is how the
 * withdrawn sentence went wrong.
 */
export const deriveAreaStatus = (
  area: Pick<PermissionArea, 'enforceRows' | 'reportRows'> & {
    unguardedDataRoutes?: readonly string[];
  },
): AreaEnforcement => {
  if ((area.unguardedDataRoutes?.length ?? 0) > 0) return 'unguarded';
  if (area.enforceRows <= 0) return 'recorded';
  return area.reportRows > 0 ? 'partly' : 'refused';
};

/** The words for each status, in the order of how much they promise. */
export const AREA_STATUS_WORDS: Record<AreaEnforcement, string> = {
  refused: 'refused by the server today',
  partly: 'refused on some routes, only recorded on others',
  recorded: 'recorded, not yet refused',
  unguarded: 'recorded, and the routes that return this data are not guarded at all',
};

export interface AreaRow {
  id: string;
  label: string;
  status: AreaEnforcement;
  statusWords: string;
  /** The routers and paths this row's status is evidenced by. */
  citation: string;
}

/** The table a screen renders. Every row's status is derived; none is typed. */
export const permissionAreaRows = (): AreaRow[] =>
  PERMISSION_AREAS.map(amendedArea).map((area) => {
    const status = deriveAreaStatus(area);
    const cite =
      status === 'unguarded'
        ? (area.unguardedDataRoutes ?? [])
        : status === 'recorded'
          ? area.recordedVia
          : area.enforcedVia;
    const extra =
      status === 'partly'
        ? ` · records only on ${area.recordedVia.join(', ')}`
        : status === 'unguarded'
          ? ` · the ${area.enforceRows} route${area.enforceRows === 1 ? '' : 's'} that do refuse guard something else: ${area.enforcedVia.join(', ')}`
          : '';
    return {
      id: area.id,
      label: area.label,
      status,
      statusWords: AREA_STATUS_WORDS[status],
      citation: `${cite.join(', ')}${extra}`,
    };
  });

const areasWith = (status: AreaEnforcement): string[] =>
  permissionAreaRows()
    .filter((row) => row.status === status)
    .map((row) => row.label);

/** "a, b and c" — the list read the way somebody would say it aloud. */
const inWords = (items: readonly string[]): string => {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
};

/* ---- Roles, the capability matrix and the People list -------------------- */

/**
 * What a role's permissions really do.
 *
 * Built from the table rather than written out, so the day a router flips to
 * enforce mode and the fixture is refreshed, this sentence moves with it and
 * cannot be left behind saying something that was true in September.
 *
 * It leads with the limit this time. The withdrawn sentence led with the
 * promise and an administrator stopped reading before the caveat — and for 83%
 * of guarded routes the promise was the wrong half to lead with.
 */
export const PERMISSIONS_ARE_CHECKED_NOTE = (() => {
  const refused = areasWith('refused');
  const partly = areasWith('partly');
  const recorded = areasWith('recorded');
  const unguarded = areasWith('unguarded');
  const parts = [
    `These permissions decide what the app puts on screen. The server reads the same tree when it answers a request, but on ${ENFORCEMENT_READ_ON} most of it was set to WRITE DOWN a refusal rather than make one: of ${GUARD_ROWS_TOTAL} guarded routes on the platform, ${GUARD_ROWS_REPORT} record and ${GUARD_ROWS_ENFORCE} refuse.`,
  ];
  if (refused.length) {
    parts.push(`Refused by the server today: ${inWords(refused)}.`);
  }
  if (partly.length) {
    parts.push(`Refused on some routes and only recorded on others: ${inWords(partly)}.`);
  }
  if (recorded.length) {
    parts.push(
      `Recorded but NOT yet refused — a permission you remove here still shapes what is shown, but the server will not stop a request: ${inWords(recorded)}.`,
    );
  }
  if (unguarded.length) {
    parts.push(
      `Not guarded at all on the routes that return the data — a signed-in person can ask for it directly whatever this page says: ${inWords(unguarded)}.`,
    );
  }
  /* What has begun to refuse since that count was taken. The count itself is
     left as measured; this says what is no longer true of it. */
  for (const entry of ENFORCEMENT_AMENDMENTS) {
    const label = PERMISSION_AREAS.find((area) => area.id === entry.areaId)?.label ?? entry.areaId;
    parts.push(`Since ${entry.since}, ${label} refuses ${entry.refuses} without the permission; those routes are not in the count above.`);
  }
  parts.push(
    'This is a server setting your provider can change without a website release, so treat this as a reading taken on the date above rather than a permanent state.',
  );
  return parts.join(' ');
})();

/** The short form, for a screen with no room for the full table. */
export const PERMISSIONS_ARE_CHECKED_SHORT = (() => {
  const refused = areasWith('refused');
  /* The day the last "refused" area loses that status this must not read
     "Only  were refused outright." */
  const refusedClause = refused.length
    ? `Only ${inWords(refused)} were refused outright.`
    : 'No area was refused outright.';
  return `On ${ENFORCEMENT_READ_ON}, ${GUARD_ROWS_REPORT} of ${GUARD_ROWS_TOTAL} guarded routes recorded a refusal rather than making one. ${refusedClause} Everything else here shapes what you see.`;
})();

/**
 * The older claims, kept so the day somebody reintroduces one a search finds it
 * and this file explains why it was wrong. Never render these.
 */
export const WITHDRAWN_APP_ONLY_CLAIM =
  'these permissions decide what the app puts on screen, and the platform does not check them when it answers a request';

export const WITHDRAWN_OVERSTATED_ENFORCEMENT_CLAIM =
  '51 permissions across 22 areas — people, numbers, campaigns, recordings, messaging, video, billing — were being checked that way';

/* ---- Admin scope --------------------------------------------------------- */

/** When the 695 server's scope switches were last read: default-api's
 *  PERMISSION_ENFORCE=enforce, read by RequireInScope on every route that acts
 *  on one person (extension and manager included since the hardening patch,
 *  server/services-104/admin-scope-hardening), and the People list narrowed by
 *  AdminScopeService.scopeFilterFor when the admin screen asks with admin_view. */
export const SCOPE_READ_ON = '12 October 2026';

/**
 * What a saved admin scope does on 695, and what it does not do yet.
 *
 * Dated, like the permission sentence, because each half is a server setting
 * that can move without a website release.
 */
export const ADMIN_SCOPE_ENFORCED_NOTE =
  `A saved scope is checked by the server. On ${SCOPE_READ_ON} the check was set to refuse: an administrator who tries to remove, restore, edit, change the role, extension or manager of, suspend, reactivate or sign out somebody outside their scope is turned away, and the People screen lists only the people they cover. Reports and the company directory are not filtered by scope, so they still show everybody. Both are server settings and can change without a website release. The account owner always covers the whole company.`;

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
 */
export const INVITE_RESEND_WHERE =
  'People > Pending, where every invite nobody has accepted is listed with a Resend button beside it.';
