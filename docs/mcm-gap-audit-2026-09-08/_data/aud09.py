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
 "Office = physical site = permission scope = billing unit (same fusion as Dialpad; Genesys separates Division from Site).", "Gap", "default-api.",
 "Code read; company-structure reference 8 Sep.", "Code (today)", 3, "docs/company-structure-reference/05-divergence-summary.md; docs/people-and-teams-sheet.md"],

[M, "Centralized site management", "PARTIAL",
 "Location management table (coming-soon badge); Company bulk settings (coming-soon).", "—", "n/a", "No.",
 "One table with inline toggles across sites (ref 9.2).", "—", "Gap", "UI over existing site endpoints.", "Badge inventory today.", "Code (today)", 3, "badge grep today"],

[M, "Admin types & scope", "PRESENT",
 "Roles: ADMIN / SUB-ADMIN / MANAGER / AGENT + custom roles; Admin scope screen (coming-soon badge).",
 "Server gate is a string compare on users.role at ~51 sites; custom roles copy their NAME into users.role — 'Custom Sub-Admin' ×5, 'New role', 8 raw uuids live on 3 Sep. AdminScopeService now exists (PermissionGuard 'RequireInScope').",
 "n/a", "Partly (scope on 4 routers only).",
 "Regional admin over N sites; supervisor as promoted agent; IdP-admin inheritance rules (ref 9.3).",
 "P5 FIXED & LIVE (verified by the structure-audit session 8 Sep, control-checked with live strings): the guard compares the RESOLVED system role (four built-in keys) via services/RoleResolverService.ts, never the free-text users.role string or a display name. My earlier 0-hit grep hit removed identifiers, not absent behaviour.", "Defect",
 "default-api: compare on role_uuid, not the label.", TODAY_RBAC, "Live grep (today) + prior", 1, PR],

[M, "Role-based access control", "PARTIAL",
 "Roles, Access control, Capability matrix, Default permissions, Admin scope screens (app-only / coming-soon badges).",
 "rbac tree sent at login; PermissionGuard (RequirePermission + RequireInScope, report/enforce modes) mounted on user / media / sipDevice / personState routes; the other ~36 routers are auth-only.",
 "n/a", "Enforced on 4 routers; advisory elsewhere.",
 "Permission per operation across the API; per-division grants (ref 9.4).",
 "P4 STILL OPEN: the 29 Aug role-escalation guard is absent from source and from today's running build — any signed-in user can change roles via /update/:uuid. Guard coverage in source and dist is identical (19 = 19, recounted with a control). Separate hygiene issue: dist/routers on api2 holds 20 .bak files from hand-patching (latest 8 Sep 13:24) — patch source, not dist.",
 "Defect", "default-api source (guard + role_uuid compare), then widen PermissionGuard past 6 routers.",
 TODAY_RBAC, "Live grep (today)", 1, PR + "; memory rbac-is-advisory-role-string-is-the-gate"],

[M, "Per-user feature permissions", "PRESENT",
 "People drawer: international service, recording access, analytics, scorecards-style toggles; Company > Policies 'International calling' (app-only), 'Who may listen to recordings' (app-only).",
 "users.settings.international_calling — the ONE per-person key the router reads (international_refusal).", "international_refusal 2 in router today.", "International yes; others app-only.",
 "Filter users by permission; proxy login (ref 9.5).",
 "P7 WAS STALE: commit d1a47f5 (5 Sep) already made the Preferences save start from the stored record, so international_calling survives a save. 10 Sep: the payload builder is now a pure module (settings/general/preferences-payload.ts) with 5 passing unit cases pinning that rule; the page output is unchanged.", "Defect", "settings/general hydration list — one line.",
 "personal-settings-stored-only memory 3 Sep; grep today.", "Prior audit + grep today", 2, PR + "; memory personal-settings-stored-only"],

[M, "Templates & global group settings", "PRESENT",
 "User settings templates (with override flags); Company Default template row; company bulk settings (coming-soon); holiday bulk apply page; call-handling templates.",
 "tenant-api user/template/upsert; company_settings per section with history (3 Sep).", "Company lock ENFORCED server-side (COMPANY_POLICY_LOCK=enforce, material-value compare).", "Lock yes; role→template link no.",
 "Picking a role applies its template; per-site / per-person policy scopes with inwards precedence (ref 9.6; roles-templates doc).",
 "10 Sep: settings/greetings now honours the company lock (locked greeting slots are read-only with the same 'Set by your company' note; Save waits for the rule). settings/phone still does not call useCompanyPolicy — that file is in another session's working tree, untouched.", "Defect", "settings/phone only (greetings done 10 Sep) — roles-templates doc §A.",
 "roles-templates-and-locks 1 Sep; enforce flag read today.", "Prior audit + env (today)", 2, "docs/roles-templates-and-locks.md; memory company-settings-table-built"],

[M, "Bulk provisioning & bulk user actions", "PARTIAL",
 "Add users flow with number assignment + order summary; bulk role change; bulk desk-phone add (CSV); export user list.",
 "assignRoleBulkUsers; sipDevice bulk-add; contact upload.", "n/a", "Yes for those.",
 "Bulk delete / bulk admin access; deleted-users tab with 72 h restore; reserved numbers tab (ref 9.7; people sheet).",
 "P10: removing a person wipes numbers' whole routing and repoints colleagues' forwards at the deleting admin; soft-deleted row keeps the unique email; no restore.", "Defect + gap",
 "default-api UserController (restore = two endpoints; data already kept).", "People sheet 31 Aug; tracker P10 3 Sep.", "Prior audit", 2, PR + "; docs/people-and-teams-sheet.md"],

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
 "CSV/API audit of config changes and recording access (ref 9.10).", "Per structure-audit session (8 Sep): models/CompanySecurityAuditLog.ts exists and is the right shape but is written for SECURITY decisions only and read only by company-security.tsx. Work = widen what writes to it + build a reader, not build the log. Their lane. Compliance plan §1.2 = SOC2/HIPAA requirement.", "Gap",
 "Read screen over company_settings_history + a generic write hook.", "Grep today; compliance plan.", "Code (today)", 2, "docs/compliance-plan.md; memory company-settings-table-built"],

[M, "Dial-plan / international-dialling controls (class of service)", "WORKING",
 "Company > Calling: allowed-country list (badge says 'no call is stopped by it yet'); per-user 'Enable international service'; Calling rates > destinations.",
 "get_calling_rules + international_refusal in the router (called before the provider is chosen; refusal = call_blocked=international + CALL_REJECTED).",
 "D1 PROVEN 10 Sep on a canary copy of the live router (company rule stubbed to restricted, countries=[US]): +44 and +91 → call_blocked=international, CALL_REJECTED, log 'this country is not on the company's allowed list'; +1 on the same tenant and +44 on an unrestricted tenant → bridged. Live calls are never refused today only because 0 of 12 companies have a restriction configured.",
 "Yes — refusal proven.", "Per-site pattern classification (national / toll-free / international / premium) (ref 9.11).",
 "LABEL NOW WRONG: the badge on the country list says 'no call is stopped by it yet' — it is; remove the badge (company-sections.ts is in another session's tree, not touched).", "Label stale",
 "Badge fix only.", "10 Sep canary: refused +44/+91, bridged +1 and unrestricted tenant; canary pid verified and killed. Tracker D1 (1 Sep).", "Canary (10 Sep)", 2, "docs/admin-audit-tracker.md D1"],

[M, "Account / authorization codes", "MISSING", "Not built (neither reference has it either).", "—", "n/a", "n/a", "Chargeback / forced auth codes (ref 9.12).", "—", "Gap (industry-wide)", "—", "No reference in repo.", "Code (today)", 3, "—"],
]
