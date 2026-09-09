# -*- coding: utf-8 -*-
"""Cells reused verbatim across rows. Define once, cite once."""
D = "9 Sep 2026"
DP = "/root/dialpad-kb/articles"
GC = "/root/genesys-kb/articles + Platform API swagger (/tmp/swagger.json)"
APPX_C = "docs/audit-2026-09-03/appendix-c-reference-model.md"
DELTA = "scratchpad people-roles-delta-9sep.md (copied to docs/people-roles-audit-2026-09-09/appendix-a-delta.md)"
F9 = "docs/people-roles-audit-2026-09-09/appendix-c-five9.md"
GD = "docs/people-roles-audit-2026-09-09/appendix-b-genesys-dialpad.md"

ME, MEGO, YOU, PERSON, NONE = "Me, now", "Me, after your go-ahead", "You (decision)", "A person with two phones", "-"

LIVE_GUARD = ("Live box 9 Sep: PERMISSION_ENFORCE=enforce in /var/www/prod/default-api/.env; dist/middlewares/PermissionGuard.js, "
              "RoleGuard.js, helpers/roleGuard.js built 3 Sep 11:51, WorkdayPermissionGuard.js 9 Sep 14:34; process started 9 Sep 16:16 "
              "(later than every file). dist userRoute.js: RequirePermission 5, RequireAdminRole 5; UserController.js decideRoleChange 2. "
              "Routers carrying a permission guard: 8 of 68 files.")
LIVE_DB = ("Production DB 9 Sep (read-only): 60 live people in 22 companies; users.role holds exactly 4 values "
           "(SUB-ADMIN 41, ADMIN 12, AGENT 5, MANAGER 2); status enum now PENDING/EXPIRED/ACTIVE/INACTIVE/SUSPENDED; "
           "0 PENDING, 0 SUSPENDED live; new columns pronouns (1 filled), interface_language (2), did_entitlement_*; "
           "user_invites table: 5 invites, 0 accepted, all 5 people created ACTIVE with a password and never logged in; "
           "sip_devices: 5 devices for 3 people.")
