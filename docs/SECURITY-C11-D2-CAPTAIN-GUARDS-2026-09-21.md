# Security lane — C11 defect D2: the AI console's 24 open routes

Branch: `security/c11-d2-captain-guards-20260921`, cut from `audit/c11-route-guards-20260921` (`f98bbfe6`).
State: **TESTED** for the route guard. **OPEN** for the server side. Nothing merged, nothing deployed.
Freshness cutoff: 2026-09-21 09:15Z. Builder's own evidence — the auditor has not seen it yet.

## 1. Permission model — `adminOnly`, and why not a permission key

The API **does** return keys for this area; the admin sidebar already reads them
(`src/pages/admin-settings/sidebar/index.tsx:41-43`): `ai.action.agent.view`,
`ai.action.knowledge_base.view`, plan flag `ai.IS_SHOW`. They are the wrong tool here:

| Check | Host | Result | Control |
|---|---|---|---|
| Who holds the keys — `SELECT … JSON_EXTRACT(permission,'$.plan_features.ai…') FROM mycountrymobile_db.custom_roles` | 181 | 16 custom roles: `agent.view` true on 14, `knowledge_base.view` true on 16 | `chat.action.add` true on 10 of the same 16, so the path syntax reads real values |
| Same read on the four default roles (`roles`) | 181 | `ai` block absent on ADMIN, AGENT, MANAGER, SUB-ADMIN | `chat.action.add` = true on all four. My first control (`chat.action.view`) read NULL because that key does not exist there; replaced |
| Do Captain screens gate their own buttons? `grep -rlE "useCompanyFeatures\|IS_ADMIN\|plan_features" src/pages/admin-settings/captain` | 215 | 0 of 39 files | Same grep over `…/company` finds 3 |

They are *view* keys, nearly every custom role holds them, and no Captain screen separates
viewing from editing. Guarding with them would let 14 of 16 custom roles into a console where
every screen can create, change and delete. `adminOnly` is the pattern
`src/router/protected-route.tsx:11-15` exists for.

**Not changed, owner's call:** the plan gate. A typed address also skips `ai.IS_SHOW`, which
the sidebar enforces. Adding `feature: 'ai.IS_SHOW'` is one key per route but could shut out an
administrator who uses Captain today on a plan without it. That is a billing decision.

## 2. Does the server refuse a non-administrator? No.

| Check | Host | Result | Control |
|---|---|---|---|
| What identity captain-api builds — `app/services/identity_service.py` | 215 | `{company_uuid, user_uuid}` only. Role is never read | default-api `/socket-verify` (181, `dist/controllers/AuthController.js:3523`) returns the whole user, role included — the data is there to use |
| Role checks in tenant routers — `grep -nE "role\|is_admin\|permission\|ADMIN"` over assistants, documents, settings, inboxes, custom_tools, composio_actions, `middlewares/auth.py` | 215 | 0 hits | Same grep on `middlewares/admin_auth.py` finds `require_role` at :119-128 |
| Is that the code that is running? | 215 | uvicorn pid 2058520, started 18 Sep 07:23Z, cwd `/home/ucaas/UCAAS/captain/captain-api-py` (`/root/captain-api-py` resolves to the same). Files read are dated 10 Sep and 18 Sep 06:58Z — all older than the process | — |
| Unauthenticated request — `curl 127.0.0.1:4502/api/captain/assistants` | 215 | 401 | `/health` → 200, so the 401 is a refusal and not a dead service |

Tenant isolation holds: the company comes from the token. **Within** a company, any signed-in
person's token is accepted for every Captain read and write.

**Not done, and why:** the attack-and-control pair with a real non-administrator token. It needs
a disposable user, which is a write on 181, and 181 is read-only for this task. The finding
rests on the running code, not on a fired request.

**Suggested server fix (not written):** keep `role` in `identity_for_token`, add a
`require_company_admin` dependency beside `get_company_uuid`, apply it to the console routers.
`widget_public`, `voice_internal`, `conversation_assist` and `copilot*` serve agents and the
public and must stay open to them.

## 3. Tests

| Check | Exit | Output |
|---|---|---|
| `npm run test:core` → file, exit read from file | **0** | `Admin route guards: 125 routes read, 10 open and all accounted for (0 tracked as an open gap).` |
| `npx tsc -b --force` | **0** | no output |
| Control: same test files against `HEAD~1:src/router/index.tsx` in a scratch tree | **1** | `24 admin-settings guard check(s) failed` |

`node_modules` was a symlink to the main checkout's; it is git-ignored and not committed.

## 4. What the auditor should retest

1. `git diff f98bbfe6 -- src/router/index.tsx`: 24 routes, nothing else.
2. In a browser, as a non-administrator: `/admin-settings/captain/playground` shows the refusal. As an administrator: it opens. Links in from messenger, agent-chat, the dashboard setup step and global search land on the refusal for a non-administrator — expected, but someone should look at it.
3. Section 2, with a disposable account, once someone is allowed to make one.
