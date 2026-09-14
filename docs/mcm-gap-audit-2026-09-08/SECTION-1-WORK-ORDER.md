# Section 1 work order — Company, people, roles & locations (14 Sep 2026)

Ordered smallest and easiest first, hardest last. Every item names the audit row it closes,
where the work lives, and what "done" means (its test script passes on production).

Ground rules (from the 10-day plan): one patch per change with anchors, a backup and a test;
production restarts are staged under `/root/patches-staged` on 104 and handed to the owner as
one command; the website ships with the rollback snapshot; every change updates its audit row.

## Tier 0 — already live, so prove it and correct the row (Day 1, hours)

Read-only checks on 14 Sep found these "pending" items are already on production. The work is
the test script and the row text, not a build.

| # | Row | What was found | Done when |
|---|-----|----------------|-----------|
| 0.1 | 10.10 API docs | nginx on 104 maps `/api-docs` through `00-apidocs-allow.conf`: 404 for anyone not on the allowlist (public probe 14 Sep = 404). | Test 10.10 step 4 recorded as 404; row note says the gate is live on 104. |
| 0.2 | 9.7 P10 removal | `helpers/removalRouting.js` is in the running default-api (4 references in `UserController.js`): a removed person's extension is stripped from numbers and colleagues' forwards; nothing is repointed at the admin. | Test 9.7 "expected today" block rewritten; a live remove on a TEST company shows the number keeps its hours/media. |
| 0.3 | 9.7 restore | `POST /api/user/restore/:uuid` + `list-deleted` are in the running build; Admin › People › Removed has Restore; bulk role / suspend / remove / sign-out exist. | Test 9.7 steps 3–4 pass on production. |
| 0.4 | 6.2 self-setup gate | `SipDeviceController.selfSetupAllowed` refuses a self-add when the company switch is off (server-side). | Test 6.2 step 4 refused. BYOD flag stays open (item 7). |
| 0.5 | 1.14 labels | `PATCH /api/did/:uuid` without auth = 401, bogus path = 404 (probed 14 Sep). | Steps 1, 3, 4 (UI + SQL) run once on a TEST number. |
| 0.6 | 2.5 holiday list | Company › Holidays keeps a reusable list (`settings.company_holidays`) and Holiday apply copies it onto queues, menus, people and numbers. | Test 2.5 / 9.6 step 5 pass. Reduced-hours holidays stay open (item 11). |
| 0.7 | 9.3 / 9.4 guards | Role guard (P4) and resolved-role compare (P5) verified in the running build 14 Sep. | Tests 9.3 and 9.4 run; 9.4 stays PARTIAL for item 15. |

Tests to run on Day 1 with a TEST company: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.9, 9.10, 10.10, 1.1, 1.14, 6.2.

## Tier 1 — small, front-end only, ships with a website build

| # | Row | Build | Where | Done when |
|---|-----|-------|-------|-----------|
| 1 | 9.6 | **Template lock on My Phone.** The page exposes business hours and voicemail, both lockable, and never asks the company rule. Read `useCompanyPolicy` the way Preferences does; a locked control is visible, disabled, and says "Set by your company, so you cannot change it here." | `src/pages/settings/phone/index.tsx` | Test 9.6 step 3: the control is greyed with the note; the save leaves it out. |
| 2 | 2.4 | **Hours editor with several open periods per day.** The router has honoured a `periods` list per weekday since 10 Sep; no screen can write one. Add "Add another period" per day (max 4, `MAX_PERIODS_PER_DAY`), write `periods` and keep `start`/`end` as the first period so old readers still work; validate no overlap. | `src/components/custom/bussiness-hours-dialog.tsx` (used by 7 editors), `src/lib/location-hours.ts` | A number saved 09:00–12:00 + 13:00–17:00 is closed at 12:30 by the router (test 2.4 extended). |
| 3 | 9.10 | **Admin change log screen (reader half).** One screen under Company Rules listing `company_settings_history` rows for every section (list sections, then history per section) merged with the IP-allowlist audit; filter by section and person; CSV export. | new `src/pages/admin-settings/company/company-change-log.tsx` + nav | Test 9.10 step 2 finds the screen and it shows the Policies edit from step 1. |
| 4 | 9.1 | **Move a person between sites.** Check whether the People drawer's Location field already saves `site_uuid`; if it does, prove it and close the "move someone: gap"; if not, one field. | `src/pages/admin-settings/people/update-forwarding` | Test 9.1 transfer step passes. |

## Tier 2 — small backend, one staged patch each, owner runs the restart

| # | Row | Build | Where | Done when |
|---|-----|-------|-------|-----------|
| 5 | 1.4 list | **Auth on the call manager's open routes.** `/start-trans`, `/testing`, `/transfer-uuid` on esl-manager :5555 have no guard, and :5555 answers the internet (no host firewall). Both real callers are on the box (default-api kick service at 127.0.0.1:5555, captain-api at localhost:5555), so: allow loopback, or a Bearer `ESL_MANAGER_API_TOKEN`, refuse everything else. Same guard on `/registrations*` (today it fails open when the token is unset). | bundle patch `backend-patches/esl-manager/patch_route_auth.py` (+ source `src/app.ts`) | From 215: the three routes answer 401; from the box: captain's transfer still works; 0-call restart. |
| 6 | 9.9 | **Retire the shared master OTP.** Policy decision for the owner: the same fixed code is a live second factor from 17 addresses on every portal. Recommendation: remove `MASTER_OTP` from default-api's env on 104 (and on the other portals separately), keep the allowlist file for the API-docs gate. Staged as one command; the classifier will not let an agent change a 2FA setting. | `/var/www/prod/default-api/.env` on 104 | Test 9.9 step 5 records no bypass; `[MASTER_OTP]` lines stop. |
| 7 | 6.2 | **BYOD flag on a device.** `supplied_by` (`customer` / `us`) on `sip_devices` (migration, model, list + upsert), shown on the add/edit form and as a column. Purchase-from-us stays out (procurement). | default-api `SipDevice`, `SipDeviceController`; `src/pages/admin-settings/people/desk-phones` | Test 6.2 step 2 finds the field and it persists. |

## Tier 3 — medium, backend and screen together

| # | Row | Build | Where | Done when |
|---|-----|-------|-------|-----------|
| 8 | 1.7 | **Fold the DID dist-only patches into default-api source.** Nine, not five, have no trace in `src`: bind_trunk_v3, error_unmask, reserved_fallback, order_by_reservation, order_id_compat, order_return_contract, renewal_never_deletes_included, create_order_v3, area_code_npanxx. Source-only work; nothing deploys. | `/root/UCAAS/mcm-repos/default-api/src/controllers/DID/*`, `helpers/didHelper.ts` | `tsc` clean; a build's `DidwwControllerOwn.js` diffs to the live dist only in the known non-DID patches. |
| 9 | 9.10 | **Generic admin-change write hook.** A default-api middleware on admin mutations (people edits, role changes, number edits, recording access) writing `{actor, target, action, before, after}` to `company_security_audit_logs` (widened) so the screen from item 3 covers more than settings. | default-api `middlewares/`, model | Test 9.10 control: a Job Title edit now produces a row. |
| 10 | 9.6 | **Role carries a default template.** `template_uuid` on the role, role create/update accept it, add-people applies the role's template on create. | default-api `Role`, `rolesRoute`, `UserController.addMember`; roles screen; add-users flow | Test 9.6: a new person on that role starts with the template's settings. |
| 11 | 2.5 | **Reduced-hours holidays.** A holiday may carry open periods instead of "closed all day"; the router treats it as that day's hours. Editor in the company holiday list; router change through division 2.1. | `location-hours.ts`, `company-holidays.tsx`; `backend-patches/switch/patch_holiday_hours.py` | A holiday 10:00–14:00 is open at 11:00 and closed at 15:00 on the router. |
| 12 | 9.2 | **Per-location opening hours.** `business_hours` JSON on `sites` (the model already has the commented-out columns), the same hours dialog on the location row, and the router adds `site_closed` next to `company_closed` / `number_closed` using `did_numbers.site_uuid`. Router patch through 2.1. | default-api `Site` + `siteRoute`; `location-management.tsx`; `backend-patches/switch/patch_site_hours.py` | Test 9.2: "Right now" reads the location's own hours; a call to a number on a closed site diverts. |

## Tier 4 — large, last

| # | Row | Build | Done when |
|---|-----|-------|-----------|
| 13 | 1.2 / 1.12 | **Swap number, reassign from the pool, cooling-off.** Pool tab gains Reassign (person / group / queue / menu) and a `released_at`-based cooling-off; Swap = assign new + release old in one step; a departed person's number can forward. | Tests 1.2 and 1.12 pass. |
| 14 | 1.11 | **Owner type on a number as a column.** `owner_type` + `owner_uuid` on `did_numbers` (migration), written by every assign/forward path, read by Numbers by line and the main-number logic instead of the routing blob. | Test 1.11 passes; the three screens agree on the queue id. |
| 15 | 9.4 | **Per-operation permission checks on the remaining ~36 routers.** Extend `PermissionGuard` router by router in report mode first, then enforce. Source and dist must move together (dist carries hand patches). | Test 9.4 passes; zero unexpected 403s after a week in report mode. |

## After day 10 / hand-offs

- 9.8 SCIM — design only.
- 9.9 SAML with named IdPs — built and switched off; enabling is after day 10.
- 1.12 carrier release (N1) — needs the wholesale API contact; raise on day 1.
- 1.6 toll-free — inventory and billing rule not determined; needs a carrier inventory check first.
- 9.1 per-site billing and office maximums — product decision first.

## Log

- 14 Sep — work order written; Tier 0 read-only checks done (api-docs 404 public, removalRouting in dist, restore route live, 1.14 probes 401/404, holiday list built, self-setup gate in source).
- 14 Sep 10:50 — Item 1 (My Phone template lock): STALE, nothing to build — the page renders no company-governed control (row 9.6 + test 9.6 step 3 corrected). Item 4 (move a person between sites): already saves site_uuid; prove only (row 9.1 corrected).
- 14 Sep 10:50 — Item 2 BUILT: split-day hours editor in the shared business-hours dialog (`+ Add another opening time`, max 4, `periods` written with start/end mirroring the first; per-pair and overlap checks). lib: readDayPeriods/buildDayEntry; tests/location-hours-test.cjs 89/89. tsc clean.
- 14 Sep 10:50 — Item 3 BUILT (reader half): Company Rules › Change log (admin-only route `change-log`, nav row, lib/change-log.ts 27/27). Write hook (item 9) still open.
- 14 Sep 10:50 — Item 5 STAGED: `backend-patches/esl-manager/patch_route_auth.py` (loopback-or-token guard, fails closed; wraps /start-trans, /testing, /transfer-uuid) applied twice on a copy of the live bundle (76fe7d1b → 92f7abe6, node --check ok, guard unit 8/8), source mirrored in mcm-repos/esl-manager/src/app.ts, script at /root/patches-staged/patch_route_auth.py on 104 with `--check` ok. Owner command: `cd /root/patches-staged && python3 patch_route_auth.py && systemctl restart esl-manager` in a 0-call window, then from 215 `curl -s -o /dev/null -w '%{http_code}' -X POST http://104.194.8.181:5555/testing` must print 401.
- 14 Sep 10:50 UTC — website deployed (entry index-CNzux9L2, rollback /home/mycountrymobile-web/dist.rollback-20260914-104952; every referenced asset 200; served chunk carries the split-hours editor). Commit c567d8a.
- 14 Sep 11:15 — Item 7 BUILT: `supplied_by` on desk phones. default-api source (sipDeviceLogic normaliseSuppliedBy + validation + CSV column/aliases, SipDevice model, SipDeviceService ensureSuppliedByColumn/insert/update/view, mineAdd forces "customer", migration 20260914110000); dist patch `backend-patches/default-api/patch_sip_device_supplied_by.py` applied twice on copies of the 4 live files (node --check ok), patched validator 7/7; staged at /root/patches-staged on 104 (`--check` ok). Screen: Supplied by select on Add/Edit, list suffix, CSV hint; tsc clean. Owner command: `cd /root/patches-staged && python3 patch_sip_device_supplied_by.py && pm2 restart default-api`.
- 14 Sep 11:16 UTC — website deployed with the Supplied by field (entry index-BiFiKoAx, rollback /home/mycountrymobile-web/dist.rollback-20260914-111616; all referenced assets 200; served chunk carries the field). The field saves once the default-api patch is live; until then the server ignores it.
- 14 Sep 11:45 — Item 8 DONE in source (mcm-repos/default-api commit a2d5252, tsc: only the 7 pre-existing errors): the drift was far bigger than "5 patches" — on 104 the whole DIDWW v3 migration (group types, countries, regions, prefixes, groups, available, reservations, v3 orders with per-DID return, inventory claim, saveCard guard, failure-is-failure), the number inventory (DidInventoryController + didInventory helper + 6 routes), the included-number entitlement (claimIncludedNumber/getNumberEntitlement + 2 User columns) and the Cron renewal fix existed only as compiled JS. All ported; a source build now differs from the live dist only in comments/formatting.
- 14 Sep 11:45 — FINDING: two DID patches believed live are NOT on 104 (their anchors are still unpatched in /var/www/prod/default-api/dist): `patch_did_renewal_never_deletes_included` (included numbers are still on the 30-day deletion timer; first row due ~29 Sep) and `patch_did_order_by_reservation`. Both staged at /root/patches-staged on 104, `--check` ok. `patch_area_code_npanxx` never fitted 104 (anchors absent); the prefix list there still reads one page of 100.
- 14 Sep 11:45 — Owner command for the three default-api patches, one restart: `cd /root/patches-staged && python3 patch_sip_device_supplied_by.py && python3 patch_did_renewal_never_deletes_included.py && python3 patch_did_order_by_reservation.py && pm2 restart default-api`. esl-manager separately: `python3 patch_route_auth.py && systemctl restart esl-manager` (0-call window).
- 14 Sep 11:55 — Item 9 BUILT: generic audit write hook. Source: `middlewares/AuditTrail.ts` (rules per router; finish-listener; secrets redacted; recordings.play) mounted on 7 routers (default-api 130fc6c); the reader stack (AuditLogService/Controller/auditRoute/CompanyAuditLog/auditDiff) existed in source but not on 104. Dist patch `backend-patches/default-api/patch_audit_trail.py` + `audit-trail/` payload (7 compiled files, tsc+tsc-alias) applied twice on live copies (node --check ok); staged on 104, --check ok. Unit 18/18 on the compiled middleware. Website: Change log merges GET /api/audit/log (34/34 unit), says which sources it has. Owner command (add to the default-api line): `python3 patch_audit_trail.py` before `pm2 restart default-api`.
- 14 Sep 11:53 UTC — website deployed with the Change log's server-audit merge (entry index-cVj5yART, rollback /home/mycountrymobile-web/dist.rollback-20260914-115342; all referenced assets 200). Until patch_audit_trail is live the screen says the server log is not on this build.
- 14 Sep 12:10 — Item 10 BUILT: role → starter template. Website: Default permissions card (select per role, saved on the company record under settings.role_starter_templates), Add person row says which template applies and sends the template's settings per person (`lib/role-templates.ts` 17/17 unit; tsc clean). Server: add-member only honoured the 8 governed fields of explicit settings and none at all without company rules — fixed in source (default-api companyRuleFlags/CompanyPolicyService) and staged as `patch_seed_explicit_settings.py` on 104 (--check ok; patched helper 5/5 unit). Add it to the default-api restart line. Note: /root/patches-staged on 104 also holds `patch_outside_number_rows.py` from another session — not mine, not checked here.
- 14 Sep 12:15 UTC — website deployed with role starter templates (entry index-CRgBz3Hq, rollback /home/mycountrymobile-web/dist.rollback-20260914-120745; all referenced assets 200).
- 14 Sep 12:20 — Item 11 BUILT: reduced-hours holidays. Website: Company › Holidays form gets "Open with reduced hours" + Opens/Closes (stored as open_from/open_until on the entry; the row says "Open 09:00–13:00" or "Shut all day"), Holiday apply and the line save carry the two keys, the locations table's Right now honours them (location-hours 96/96 unit; tsc clean). Router: `backend-patches/switch/patch_holiday_hours.py` (3 anchors, applied twice on a copy of the live router md5 8764231d, 11/11 unit incl. overnight, half-typed and no-timezone cases), staged at /root/patches-staged on 104 with --check ok. Owner command (0-call window, hand to division 2.1): `cd /root/patches-staged && python3 patch_holiday_hours.py && systemctl restart fs-xml-api`.
- 14 Sep 12:25 UTC — website build FAILED on another session's half-edited file (src/components/dialpad/components/dialpad-campaign-lead-details.tsx:280, syntax error at build time); the deploy re-shipped the 12:07 build unchanged (rollback dist.rollback-20260914-121625 is identical). Reduced-hours holidays are NOT on the site yet; rebuild once that file compiles.
- 14 Sep 12:35 — Item 12 BUILT: per-location opening hours. Website: Hours column + LocationHoursDialog on the locations table (weekly/any-hour, several opening times a day, on the location's clock; clear = follow company), stored as company-settings section `site_hours` keyed by site uuid (`lib/site-hours.ts` 12/12 unit); Right now honours it; tsc clean. Router: `backend-patches/switch/patch_site_hours.py` (site_operational_hours helper + site_closed in the inbound decision; 2 anchors; applied twice on a copy of the live router and on top of patch_holiday_hours; helper 5/5 unit), staged on 104, --check ok. Owner/2.1 command (0-call window, both router patches): `cd /root/patches-staged && python3 patch_holiday_hours.py && python3 patch_site_hours.py && systemctl restart fs-xml-api`.
