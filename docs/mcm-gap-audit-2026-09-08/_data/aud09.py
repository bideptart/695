# -*- coding: utf-8 -*-
SHEET = "09 Admin & structure"
M = "9. Admin & structure"
PR = "docs/my-account-people-roles-audit-2026-09-03.md; docs/admin-audit-tracker.md P1–P10"
TODAY_RBAC = ("Today on api2: PERMISSION_ENFORCE=enforce, COMPANY_POLICY_LOCK=enforce; PermissionGuard applied 19 times in SOURCE and 19 times in the RUNNING dist (16 RequirePermission + 3 RequireInScope; "
              "mediaRoute 1, personStateRoute 2, sipDeviceRoute 7, tenantCompanySettings 1, tenantUserTemplate 2, userRoute 6) — no drift; "
              "an earlier 25-vs-5 figure was a grep artefact from 20 .bak files in dist/routers; RoleGuard 7 routers; "
              "AuthMiddleware in 36 (control). callerMayAssignRoles = 0 and isSelfEdit = 0 in BOTH source and running dist "
              "(control assignBulkRoleToUser = 1). Zero 'would have refused' / 403 log lines in 24 h.")

ROWS = [
[M, "Company / site hierarchy (multi-site)", "PRESENT",
 "My Company; Company & Locations (new-site steps, location facts, location management table badged coming-soon); sites carry caller-ID rule, timezone, emergency address (stored).",
 "siteRoute (list/upsert/delete/user); companySelfRoute.",
 "Site caller-ID rule enforced on outbound; site hours via company/number.", "Partly.",
 "Per-site billing, office maximums, transfer a person between sites (Pro+ in ref) — 'Move someone to another site: gap' (people sheet).",
 "14 Sep (code read): 'move someone to another site' EXISTS — the People drawer's Location field saves site_uuid (update-forwarding/index.tsx:441) and re-reads it; test 9.1's transfer step is owed, nothing to build. Office = physical site = permission scope = billing unit (same fusion as Dialpad; Genesys separates Division from Site).", "Gap", "default-api.",
 "Code read; company-structure reference 8 Sep.", "Code (today)", 3, "docs/company-structure-reference/05-divergence-summary.md; docs/people-and-teams-sheet.md"],

[M, "Centralized site management", "PRESENT",
 "Company > Locations > management table: one row per location with Right now (open/closed on that location's clock), To complete (readiness checks), Timezone, people counts, search/filters, export; timezone can be set for several locations at once. Company bulk settings still coming-soon.",
 "siteRoute (list/upsert); timezone written through the ordinary site save.", "n/a", "Yes (table + bulk timezone).",
 "Per-location opening hours (today 'Right now' applies the COMPANY hours and holidays on the location's clock, and the card says so); inline toggles per site (ref 9.2).",
 "PER-LOCATION HOURS BUILT 14 Sep: Company › Locations › management gets an Hours column ('Company hours' / 'Own hours') opening a per-location editor (weekly timetable with several opening times a day, or any hour, on the location's clock; 'Use company hours instead' clears it); stored as company-settings section site_hours = {site_uuid: operational_hours} (no schema change; lib/site-hours 12/12 unit); Right now uses the location's own hours when set. Router: backend-patches/switch/patch_site_hours.py adds site_closed next to company/number using did_numbers.site_uuid (applied twice on a copy of the live router, alone and on top of patch_holiday_hours; helper 5/5 unit), staged on 104 with --check ok — hand to division 2.1 with the holiday patch, one restart.", "Built 14 Sep (router half staged)", "Site record hours + router business_hours_state per site.",
 "Code read 14 Sep (location-management.tsx). Bulk timezone save not exercised live.", "Code (14 Sep)", 3, "src/pages/admin-settings/company/location-management.tsx"],

[M, "Admin types & scope", "PRESENT",
 "Roles: ADMIN / SUB-ADMIN / MANAGER / AGENT + custom roles; Admin scope screen (coming-soon badge).",
 "WAS (3 Sep): a string compare on users.role at ~51 sites, custom roles copying their NAME into users.role. NOW: the guards resolve the caller's system role by role_uuid through services/RoleResolverService (14 Sep on 104: RoleResolverService.js in the running dist, 35 role_uuid references, used by RoleGuard.js resolve()/resolveCaller(), WorkdayPermissionGuard.js and helpers/roleGuard.js). AdminScopeService exists (PermissionGuard 'RequireInScope').",
 "n/a", "Partly (scope on 4 routers only).",
 "Regional admin over N sites; supervisor as promoted agent; IdP-admin inheritance rules (ref 9.3).",
 "P5 FIXED & LIVE (verified by the structure-audit session 8 Sep, control-checked with live strings): the guard compares the RESOLVED system role (four built-in keys) via services/RoleResolverService.ts, never the free-text users.role string or a display name. My earlier 0-hit grep hit removed identifiers, not absent behaviour. 14 Sep: the task column still said 'compare on role_uuid' — that is what runs; nothing owed for the defect.", "Was defect, fixed 8 Sep",
 "Nothing owed for the defect. Remaining vs reference: regional admin over N sites; supervisor as promoted agent; IdP-admin inheritance. Run test 9.3.", TODAY_RBAC, "Live grep (today) + prior", 1, PR],

[M, "Role-based access control", "PARTIAL",
 "Roles, Access control, Capability matrix, Default permissions, Admin scope screens (app-only / coming-soon badges).",
 "rbac tree sent at login; PermissionGuard (RequirePermission + RequireInScope, report/enforce modes) mounted on user / media / sipDevice / personState routes; the other ~36 routers are auth-only.",
 "n/a", "Enforced on 4 routers; advisory elsewhere.",
 "Permission per operation across the API; per-division grants (ref 9.4).",
 "P4 FIXED (verified on production 14 Sep): helpers/roleGuard.js is in the running build and UserController.updateUser calls decidePersonEdit + decideRoleChange (2 call sites) — an unresolvable caller is refused (fail-closed), nobody changes their own role, the owner cannot be removed or suspended, nobody removes themselves; refusals are 403 with plain messages. The earlier 'absent from source and build' finding was a grep artefact. WIDENED 14 Sep, SHADOW MODE: RequirePermission gains a per-guard `mode` override (source 05aba3c) and now sits on 11 number routes (virtual_numbers.access.VIRTUAL_NUMBER.action.buy/assign_number/set_forwarding/update_forwarding/remove_forwarding/release), sites upsert/delete (account_setting.access.SITE.action.add/edit/delete), contacts (contact.action.add/edit/delete) and call queues save/remove (phone_system_action.access.QUEUE.action.add/edit/delete) — all with { mode: 'report' } because PERMISSION_ENFORCE=enforce is already on and a key the tree lacks refuses. Staged as patch_permissions_shadow.py on 104 (refuses unless patch_number_pool.py went first; dry-run both orders). Watch `grep 'would have refused' /root/.pm2/logs/default-api-out.log`; after a quiet week a follow-up drops the override. Remaining auth-only: campaign/ai/sms/tenant/crm/identity/fax/calendar/roles (RequireAdminRole)/plan/omni/livekit/video/payment routers. Hygiene: dist/routers holds .bak files from hand-patching — patch source, not dist.",
 "Defect", "default-api source (guard + role_uuid compare), then widen PermissionGuard past 6 routers.",
 TODAY_RBAC, "Live grep (today)", 1, PR + "; memory rbac-is-advisory-role-string-is-the-gate"],

[M, "Per-user feature permissions", "PRESENT",
 "People drawer: international service, recording access, analytics, scorecards-style toggles; Company > Policies 'International calling' (app-only), 'Who may listen to recordings' (app-only).",
 "users.settings.international_calling — the ONE per-person key the router reads (international_refusal).", "international_refusal 2 in router today.", "International yes; others app-only.",
 "Filter users by permission; proxy login (ref 9.5).",
 "P7 WAS STALE: commit d1a47f5 (5 Sep) already made the Preferences save start from the stored record, so international_calling survives a save. 10 Sep: the payload builder is now a pure module (settings/general/preferences-payload.ts) with 5 passing unit cases pinning that rule; the page output is unchanged. 14 Sep: the row's own task still read 'one line' — nothing is owed; preferences-payload.test.ts case 'a stored international_calling rule survives a save the form does not own it in' pins it.", "Was defect, fixed 5–10 Sep",
 "Nothing owed for the defect. Remaining vs reference only: filter users by permission; proxy login.",
 "personal-settings-stored-only memory 3 Sep; 14 Sep: settings/general/preferences-payload.ts + .test.ts present in source.", "Prior audit + code (14 Sep)", 2, PR + "; memory personal-settings-stored-only"],

[M, "Templates & global group settings", "PRESENT",
 "User settings templates (with override flags); Company Default template row; company bulk settings (coming-soon); holiday bulk apply page; call-handling templates.",
 "tenant-api user/template/upsert; company_settings per section with history (3 Sep).", "Company lock ENFORCED server-side (COMPANY_POLICY_LOCK=enforce, material-value compare).", "Lock yes; role→template link no.",
 "Picking a role applies its template; per-site / per-person policy scopes with inwards precedence (ref 9.6; roles-templates doc).",
 "14 Sep (code read): the 'My Phone leaks the lock' finding is STALE. settings/phone today renders My desk phones + the shared CallRules editor (forward-all, incoming ring/device order, after-ring, busy action, outgoing caller ID) and none of those is a company-governed field (POLICY_FIELDS: voicemail PIN, recording, transcription, AI monitoring, display number, business hours, regional, role); the closed-hours action is stored but not rendered there. Nothing to lock, nothing built. 10 Sep: settings/greetings honours the company lock. ROLE→TEMPLATE BUILT 14 Sep: Admin › People › Default permissions gets 'Which settings template a role starts with' (one select per role; stored on the company record as settings.role_starter_templates, no schema change); the Add person form says 'Starts with the X template' under the role and sends the template's settings as users[].settings (lib/role-templates 17/17 unit). Server half: add-member only merged the 8 governed fields from explicit settings, and dropped them entirely when the company had no rules — fixed in source (companyRuleFlags.applyCompanyRules merges every top-level key; seedNewUserSettings merges without rules) and staged as backend-patches/default-api/patch_seed_explicit_settings.py on 104 (--check ok, 5/5 unit on the patched helper). Until that restart, only the governed fields of the template reach a new person.", "Defect", "settings/phone only (greetings done 10 Sep) — roles-templates doc §A.",
 "roles-templates-and-locks 1 Sep; enforce flag read today.", "Prior audit + env (today)", 2, "docs/roles-templates-and-locks.md; memory company-settings-table-built"],

[M, "Bulk provisioning & bulk user actions", "PARTIAL",
 "Add users flow with number assignment + order summary; bulk role change; bulk desk-phone add (CSV); export user list.",
 "assignRoleBulkUsers; sipDevice bulk-add; contact upload.", "n/a", "Yes for those.",
 "Bulk delete / bulk admin access and the 72 h Removed-tab restore: BUILT (notes). Remaining vs reference: reserved numbers tab (ref 9.7; people sheet).",
 "P10 FIXED and in the running build (verified 14 Sep: helpers/removalRouting.js present, 4 references in dist UserController.js): removing a person strips only that extension from numbers' routing and colleagues' forwards; nothing is repointed at the admin. Restore: POST /api/user/restore/:uuid + list-deleted live; Admin › People › Removed tab restores within 72 h; bulk role / suspend / sign-out / remove exist. Remaining: run test 9.7 on production (owed). 14 Sep: task text still said 'restore = two endpoints' — they exist; nothing owed for the defect.", "Was defect, fixed (reserved-numbers tab: gap)",
 "Nothing owed for the defect. Run test 9.7: remove a person who owns a number and is a colleague's forward target; confirm only their extension is stripped and the Removed tab restores them.", "People sheet 31 Aug; tracker P10 3 Sep.", "Prior audit", 2, PR + "; docs/people-and-teams-sheet.md"],

[M, "SCIM user lifecycle", "MISSING", "Not built (frontend 'scim' 0; control 'password' 50).", "None.", "n/a", "n/a", "IdP-driven create/update/deactivate (ref 9.8).", "—", "Gap", "default-api SCIM endpoints.", "Grep today.", "Code (today)", 3, "—"],

[M, "SSO / SAML, MFA & sign-in security", "PARTIAL",
 "Company > Security: SAML SSO (coming-soon, fields exist), Require MFA (coming-soon), MFA exception list (coming-soon), Idle timeout (app-only, works), IP allowlist/blocklist (LIVE since 2 Sep). Login: OTP email, captcha on, trusted-device 30-day skip, master OTP gated to 17 IPs.",
 "IP_ALLOWLIST_ENFORCEMENT_ENABLED=true, CAPTCHA_BYPASS=false, ENVIRONMENT=production (env read today).", "n/a",
 "IP allowlist yes; SSO/MFA no.", "SAML with named IdPs, non-phishable MFA, session policy (ref 9.9).",
 "A fixed shared master OTP code remains a live second-factor bypass from 17 addresses (policy, not code). Session timeout 30 days-class: not determined here.", "Gap + policy",
 "SAML: default-api passport-saml; MFA: extend existing OTP.", "Badge inventory + env flags today; memories 1–3 Sep.", "Env (today) + prior", 2, "memory ip-allowlist-enforcement-live; captcha-enforcement-on; master-otp-disabled-in-production; trusted-device-30-day-otp-skip"],

[M, "Audit log (admin changes)", "PARTIAL",
 "No admin change log screen (grep 'audit log' / 'change log' 0 in pages; control call-history 4). Billing change log: BUILD (3 Sep).",
 "company_security_audit_logs table exists (IP allowlist only); company_settings_history table (3 Sep) records section edits; nothing reads either into a screen.",
 "n/a", "History rows are written for company settings and IP events; no reader.",
 "CSV/API audit of config changes and recording access (ref 9.10).", "READER BUILT 14 Sep: Company Rules › Change log (src/pages/admin-settings/company/company-change-log.tsx, admin-only) lists every company_settings_history row for every section as one line per changed field (before/after, who, when) merged with the Security page's IP-allowlist audit; filters by section/person/text; CSV. lib/change-log.ts 27/27 unit. Ships with the next site build. WRITE HOOK BUILT 14 Sep (source 130fc6c): middlewares/AuditTrail.ts mounted on the people, roles, numbers, number-release, sites, desk-phone and media routers records every successful admin change (actor from the token, entity, redacted body as 'after', client IP) into company_audit_logs via the existing AuditLogService; recording plays logged as recordings.play; 18/18 unit on the compiled middleware. The reader (GET /api/audit/log, AuditLogController/auditRoute) existed in source but was NOT on 104; the whole stack ships as backend-patches/default-api/patch_audit_trail.py (+ audit-trail/ payload), dry-run twice on live copies, staged at /root/patches-staged with --check ok — waiting for pm2 restart default-api. The Change log screen merges the server log (before = 'not recorded' for generic rows). Compliance plan §1.2 = SOC2/HIPAA requirement.", "Gap",
 "SCREEN DEPLOYED 14 Sep 12:36 (Company > Change log, bundle index-BDsc6e_F; reads company_settings_history + IP-allowlist audit today). BACKEND STAGED, NOT INSTALLED: python3 /root/patches-staged/patch_audit_trail.py /var/www/prod/default-api/dist (--check 14 Sep 12:55: 7 new files, 8 edits, all anchors once) then pm2 reload default-api - after that the same screen also lists people/roles/numbers/locations/desk-phone changes and recording plays from company_audit_logs via GET /api/audit/log (404 until installed; the screen degrades to the settings history).", "Grep today; compliance plan.", "Code (today)", 2, "docs/compliance-plan.md; memory company-settings-table-built"],

[M, "Dial-plan / international-dialling controls (class of service)", "WORKING",
 "Company > Calling (/admin-settings/company/calling): 'Calling other countries' card, badged ACTIVE with the note 'Refused by the switch itself, so a desk phone cannot get around it' (INTERNATIONAL_ACTIVE_NOTE); per-user 'Enable international service'; Calling rates > destinations. NOTE: the Calling row was removed from the Company section list on 3 Sep at the customer's request (company-sections.ts), so the page only opens by typed URL.",
 "get_calling_rules + international_refusal in the router (called before the provider is chosen; refusal = call_blocked=international + CALL_REJECTED).",
 "D1 PROVEN 10 Sep on a canary copy of the live router (company rule stubbed to restricted, countries=[US]): +44 and +91 → call_blocked=international, CALL_REJECTED, log 'this country is not on the company's allowed list'; +1 on the same tenant and +44 on an unrestricted tenant → bridged. Live calls are never refused today only because 0 of 12 companies have a restriction configured.",
 "Yes — refusal proven.", "Per-site pattern classification (national / toll-free / international / premium) (ref 9.11).",
 "RESOLVED 14 Sep: the 'no call is stopped by it yet' badge is gone from the tree; the card passes enforced with the Active note. Open question for the owner, not code: the section is unreachable from the Company menu since 3 Sep, so nobody can change the allowed list from the product without the URL.", "Was label stale, fixed",
 "Nothing owed. Decided 14 Sep with the owner: the Calling row stays OFF the menu (customer asked twice); instead the Phone rules page now carries a 'Calling other countries ... Open Calling' link to /admin-settings/company/calling (company-rules-form.tsx, DEPLOYED 14 Sep 12:36, bundle index-BDsc6e_F). Per-site pattern classification remains the reference gap.", "10 Sep canary: refused +44/+91, bridged +1 and unrestricted tenant; canary pid verified and killed. Tracker D1 (1 Sep).", "Canary (10 Sep)", 2, "docs/admin-audit-tracker.md D1"],

[M, "Account / authorization codes", "MISSING", "Not built (neither reference has it either).", "—", "n/a", "n/a", "Chargeback / forced auth codes (ref 9.12).", "—", "Gap (industry-wide)", "—", "No reference in repo.", "Code (today)", 3, "—"],
]
