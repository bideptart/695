# Host check: what the new backend has, for access control v2

**Host:** `104.131.68.96` (`mcm-backend-new`, hostname Unified-Backend). This is the live backend (owner, 25 Sep 2026).
**Read:** 25 Sep 2026, 12:13Z and 12:19Z, from 215, in two SSH sessions. Read-only; nothing on the host was changed.
**Why:** the access-control v2 brief (`docs/BUILD-ACCESS-CONTROL-V2-2026-09-25.md`) builds on work done and deployed on 181. Its prerequisite P-0 required checking what exists on the host now in use.

## 1. Which host is live: proven by behaviour, not by name

The public names sit behind Cloudflare, so their addresses prove nothing. Instead, four unauthenticated requests went to `https://api2.mycountrymobile.com`:

| Request | Exists on | Answer | Meaning |
|---|---|---|---|
| `/api/retention/policies` | new host only | **401** | served by the new host |
| `/api/audit/timeline` | 181 only | **404** | not served by 181 |
| `/api/audit/log` | both | 401 | control: auth works |
| `/api/zz-invented-route-9f3` | neither | 404 | control: unknown routes 404 |

The host's nginx also carries `api2`, `admin-unified`, `ucaas2`, `socket2`, `meet2`, `ai2` and `status`. It runs all 17 API services under pm2, plus `fs-xml-api`, `callcenter-config-shim`, `fs-directory-manager`, the `mcm-freeswitch` container and the `/opt` call-routing and metering scripts. In short, the whole stack moved, not just the APIs.

**181 now refuses 215's SSH key** (`Permission denied (publickey,password)`, 12:12Z). It could not be used as a live control.

**Others are changing this host right now.** default-api was reloaded at 12:07:55Z, and its newest dist file is from 12:07. This report is a snapshot.

## 2. Method and controls

- The absence of a patch is judged by its marker, or by the name of the file or function it installs.
- **Each search term was first found somewhere it is known to exist**, either in the 22 Sep 07:58 read of 181 (`backend-patches/live-bytes-181/20260922T0758Z/`) or in the repo patch that installs it. Only then was it searched for on the host.
- Nothing was searched for that the control could not find. The CA-B1 and CA-B3 names come from `origin/build/c1-guard-esl-recut-20260923-v2`.
- The count is the number of files on the host containing the term, excluding `*.bak`, `*.orig` and `*.candidate`.

## 3. Results, by layer

| Layer | Piece | On 104.131.68.96 | Control (181 read / repo) |
|---|---|---|---|
| Roles | `RequirePermission` guard | **present** (13 files) | 24 / 122 |
| Roles | `PermissionTreeService` | **present** (6) | 5 / 56 |
| Roles | `RoleResolverService` | **present** (10) | 11 / 68 |
| Roles | `decideRoleChange` (only an owner makes an owner) | **present** (2) | 2 / 24 |
| Roles | role routes: custom upsert, bulk assign | **present** | 2 / 15 · 3 / 37 |
| Roles | `agent_workday` keys | **present** (2) | 2 / 18 |
| Reach | `AdminScopeService`, `RequireInScope` | **present** (4, 3) | 4 / 57 · 3 / 31 |
| Reach | `ADMIN_SCOPE_ENFORCE` switch | **absent** | 2 / 19 |
| Reach | C3 office axis, e12 scope route rules | **absent** | 0 / 3 · 0 / 2 |
| Reach | `ScopeListFilter` (lists narrowed by scope) | **absent** | 3 / 19 |
| Ownership | `RecordingScopeGuard`, `VoicemailScopeGuard`, `AiRecapScopeGuard` | **absent** | repo 9 / 8 / 5 |
| Ownership | queue duty scope; tenant-api queue scope `MCM_QUEUE_SCOPE_V2` | **absent** | repo 30 / 9 |
| Ownership | monitor scope: socket-api e09 and claims; esl-manager reach | **absent** | repo 6 / 5 / 8 |
| Ownership | `WorkdayPermissionGuard` | **present** (3) | 3 / 55 |
| Conditions | `IpAllowlistService`, `IP_ALLOWLIST_ENFORCEMENT_ENABLED` | **present** (4, 1) | 4 / 27 · 1 / 7 |
| Conditions | `MasterOtpSettingService`, `AdminPortalAccessService` | **absent** | 3 / 9 · 2 / 3 |
| Conditions | admin-unified nginx gate (`if ($mcm_adminunified_allow = 0)`) | **present**. Its list was not read | — |
| Locks | `CompanyPolicyLock`, `COMPANY_POLICY_LOCK` | **present** (6, 1) | 8 / 91 · 1 / 15 |
| Locks | C5 settings resolver, C5 apply chooser | **absent** | repo 2 / 5 |
| Locks | `SettingsHierarchyService`, `SitePolicyService`, `policyRegistry` | **absent** | 4 / 28 · 7 / 45 · 5 / 42 |
| Audit | `AuditLogService` | **present** (5) | 6 / 76 |
| Audit | C9 outcome `MCM_AUDIT_OUTCOME_V1` | **present** (3) | repo 11 |
| Audit | C9 refusals recorded `MCM_C9_RECORD_REJECTIONS_V1` | **absent** | repo 2 |
| Audit | CA-B1 in-call audit, CA-B3 audit write refuses, central audit history | **absent** | branch 15 / 39 · 181 read 2 |
| Security (Stage 1) | **D-1 self-escalation fix `MCM_SETTINGS_PRIVILEGE_V1`** | **absent** | the patcher writes it into UserController.js and AuthController.js; its test checks both |
| Security (Stage 1) | company-settings read guard; logout privilege gate | **absent** | repo 10 / 19 |
| Security | `MCM_PERM_SHADOW_V2`, `MCM_PERMISSION_FAILCLOSED_V1` | **absent** | repo |
| Security | contacts `blockReach` | **present** (2) | repo 3 |
| New host only | Retention policy feature | **present** (3 files) | — |

## 4. Settings and data (read-only)

**Switches in `.env`**
- default-api: `PERMISSION_ENFORCE=enforce`, `COMPANY_POLICY_LOCK=enforce`, `IP_ALLOWLIST_ENFORCEMENT_ENABLED=true`.
- These are **not set**: `ADMIN_SCOPE_ENFORCE`, `RECORDING_SCOPE_ENFORCE`, `VOICEMAIL_SCOPE_ENFORCE`, `MONITOR_SCOPE_ENFORCE`, `AUDIT_WRITE_FAILCLOSED`.
- **Whether the running process uses these values is NOT VERIFIED.** They are not in `/proc/<pid>/environ` (the control, PATH, is present), and no dotenv call was found in `app.js`.

**Secrets (set or not only; no values read)**
- `PRIVATE_CALL_SECRET` is set in default-api, tenant-api and campaign-api, and **unset in socket-api**. That is CA-Q25, carried over.

**Database `mycountrymobile_db`**
- `roles` has 4 rows, all `PREDEFINED`: ADMIN, AGENT, MANAGER, SUB-ADMIN. There is no SUPERVISOR row.
- 17 custom roles and 69 role features.
- 4,198 users; 1 has an `admin_scope`.
- `company_audit_logs.outcome` **exists**.
- There is **no `company_policies` table** and **no `apply_scope_runs` table**.
- **There is no retention table**, even though the retention code and route are present. The route answers 401, so it is mounted.

## 5. What this means

1. **Security fixes deployed on 181 on 22 Sep are not on the live host.** They include D-1 (a person could raise their own access through the settings blob), the company-settings read guard and the logout privilege gate. These matter more than anything in the v2 brief. They need re-applying first. Some of the patchers may refuse, because this host is a different line of development: the move's own README records three contact-centre patches whose anchors refused.
2. **Layers 1 and 4 have their foundation.** That is: the permission guard, the role resolver, `decideRoleChange`, the IP allowlist, and the audit log with an outcome column.
3. **Layers 2, 3 and 5 are mostly missing.** Scope switch and list filtering, every per-record scope guard including monitor scope, the C5 resolver and the policy tables are all absent. Brief items marked "Extends C2 / C3 / C5 (CONFIRMED, DEPLOYED)" have nothing to extend on this host. They become **port, then extend**.
4. **Refusals are not recorded** (C9's rejection half is absent), so AC-4 starts from the outcome column only.

## 6. Not checked

- campaign-api's campaign team model (AC-19).
- The service that mints meeting tokens (AC-12).
- tenant-api beyond the two markers.
- The contents of the admin-unified allow list.
- MySQL grants.
- Whether `.env` values are in effect.
- Any service not named above.
