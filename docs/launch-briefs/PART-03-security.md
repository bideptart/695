# Part 3 — Security hardening and external penetration test

**Team profile:** Application security, 2 people + an independent pen tester
**Starts:** Day 1. Pen test runs Day 6–8. **Gates launch sign-off.**

Read `docs/SECURITY-AND-TESTING-CHECKLIST.md`, `docs/api-security-audit-2026-08-29.md`
and `docs/company-security-build-plan.md` first. The nine ground rules in section 6
of `docs/LAUNCH-PLAN-2026-10-01.md` apply to every item.

---

## The goal in one sentence

Before real customers exist, close every hole we already know about, and pay
someone who has never seen this system to try to break into it.

---

## What exists today — measured, not assumed

**Good news first, because the record has been wrong in both directions here.**
Several alarms raised in this project turned out to be false:

- **Recording playback is authorised server-side.** The original "browser-only
  enforcement" alarm was **wrong at the `default-api` layer**. Board P0-5.
- **MFA, IP allowlist and SSO are enforced**, not inert. The record said they
  were written to a JSON blob nothing reads. That was "close to inverted" —
  IP allowlist is genuinely enforced. Board P1-6.
- **The country-blocking list really does stop calls.** `international_refusal()`
  is enforced on the outbound path. Board P1-5 — LIVE VERIFIED.
- **The logout privilege gate is live and running.** Marker
  `MCM_LOGOUT_PRIVILEGE_GATE_V1` found in 1 live file; controls: `logOutUser`
  present twice, a nonsense marker 0 times. File dated 19 Sep 08:58, running
  process started 20 Sep 07:46 — **the process is newer than the file**, so the
  fix is genuinely running. Board Q-2, CONFIRMED.

**Do not re-fix any of those four.** Read the board rows first.

**The real, open holes:**

| ID | The hole | Evidence and control |
|---|---|---|
| **PS-1** | `POST /api/user/info/via/email` has **no authentication** and returns a tenant's own `db_name`, payment status, plan and address from just an email address. It chains with `tenant-api`, which verifies nothing and needs exactly that `db_name`. | **422** returned from inside the handler, versus **401** for `user/list` and **404** for an invented route — same client, same minute. Closing it breaks nothing: **0** frontend callers (control: 3+ for `user/list`), and **2** log hits in 8 days against a control of **201,248**. |
| **B-NEW-3** | The `/api/media/direct/` guard **admits the world-readable switch secret** for `recording`, `voicemail` and `mms`. Anyone who can read that secret can read anyone's media. | Attack-plus-control run on 181. CONFIRMED 20 Sep. |
| **B-NEW-4** | **The permission system's code default is fail-OPEN.** Enforcement is genuinely live and working — but only because an `.env` value happens to be set. Remove or typo that value and the whole platform opens. | Proved with the same 403/302 evidence that proves enforcement works. |
| **B-NEW-7** | `media-api` writes **full presigned Wasabi URLs into a world-readable log.** `/var/www/prod/media-api/logs/requests-*.log` on 181 are `-rw-r--r--`. Anyone with a shell on the box can replay those URLs. | CLAIMED 20 Sep, not independently retested. |
| **P0-19** | **An internal bearer token is written in plaintext to the FreeSWITCH log, thousands of times.** | Found during production-ground work. |
| **Q-6** | `fs-configuration-manager` is configured for `localhost:9012`, says so in its own log on every start — and **also listens on `*:45334`**, which appears in no config and no log. It answers HTTP from off-box (404 from 215; control: neighbouring port 45999 refuses). It is in **no firewall rule** (`iptables -S` → 0 for 45334; control: 3001 → 1) and the policy is `-P INPUT ACCEPT`. The port is **ephemeral and changes on every restart**, so it cannot be firewalled by number. | **Not yet a proven hole and must not be reported as one.** Every probed path returned 404 including the invented control, so no route was found. What is proven is an undocumented, publicly bound listener on a service that believes it is loopback-only. |
| **Q-1** | **Billing has no server-side permission check at all.** Deferred by the owner, not closed. | Same shape as the original P0-5 alarm. |
| **PS-3** | Saving a voicemail greeting **deletes the profile photo**. `UserController.js:1479` assigns `profile` with no `if`; 3 of 8 payload builders omit it. Data loss, not access control, but same file, same team. | The four neighbouring assignments at 1481/1484/1487/1491 are all guarded, so the absence is real and not a grep artefact. |
| **role model** | `roles` holds **4 rows, all `company_uuid = 'PREDEFINED'`** — one shared set every company uses. AGENT, MANAGER and SUB-ADMIN are **byte-identical**; ADMIN differs from MANAGER in 2 leaves. Per-company variation lives in `custom_roles` (16 rows) and `role_features` (51 rows). | See Part 6 — this is that team's item, listed here so you do not duplicate it. |

---

## Items to build

| ID | What to build | Where | The test that proves it |
|---|---|---|---|
| **S1** | Close `POST /api/user/info/via/email`: require authentication, or delete the route | `default-api` on 215 | The endpoint returns **401** unauthenticated. Controls: `user/list` still returns 401, an invented route still 404, and the **0 frontend callers** count is re-run and still 0 before removal. |
| **S2** | Stop the `/api/media/direct/` guard accepting the switch secret for `recording`, `voicemail` and `mms`. Give the switch its own credential with its own scope | `media-api` / the guard on 181 | The original attack, re-run with the switch secret, now fails. Control: a legitimate authorised request for the same media still succeeds. |
| **S3** | Invert the permission default to **fail-CLOSED**. A missing or malformed config value must refuse, not allow | `default-api` | Unset the variable in a scratch instance → requests are **refused**. Control: with it set correctly, the same requests succeed. |
| **S4** | Stop writing presigned URLs to logs. Redact the query string. Set log files to `0640` and rotate | `media-api` on 181 | `grep -c 'X-Amz-Signature' requests-*.log` on new logs → **0**. Control: the same grep on the old logs → non-zero. Permissions are `-rw-r-----`. |
| **S5** | Stop the bearer token reaching the FreeSWITCH log. Redact at the source, then rotate the token | FreeSWITCH / the calling service | New log lines contain no token. Control: the redaction marker appears where the token used to be, and the old token no longer authenticates anywhere. |
| **S6** | Bind `fs-configuration-manager` to loopback only, and set a **default-DENY firewall policy on 181** with an explicit allow list. This solves the ephemeral-port problem that firewalling by number cannot | 181 | From 215, the port no longer answers. Control: the ports that **should** be reachable (443, 5060, 5061) still answer from off-box, and a real call still connects. |
| **S7** | Add the server-side permission check to billing, matching the pattern used for recordings | `default-api` / the billing service | A signed-in non-admin requesting another company's invoice gets **403**. Control: their own company's invoice still returns 200, and an admin gets both. |
| **S8** | Fix the profile-photo data loss: guard the `profile` assignment | `UserController.js:1479` | Save a voicemail greeting, then read the user back — the photo is unchanged. Control: the same flow before the fix loses it. |
| **S9** | **Independent penetration test**, Day 6–8, against the release branch. Scope: authentication, tenant isolation (can company A reach company B's data), the media surface, billing, and the SIP edge | — | A written report. Every **critical** is fixed or the launch slips. Every **high** is fixed or the owner accepts it in writing. |
| **S10** | Rotate every secret that has been in a log, in a committed `.env`, or on the retired host. Four of six `/opt` repos have committed `.env` files (Part 1, R3) | everywhere | A list of secrets rotated, with the date, given to the owner. |

---

## Must land by Day 5 (so the pen test hits fixed code)

S1, S2, S3, S4, S5, S8.

## Must land by Day 9

S6, S7, S9, S10.

---

## What this team must NOT do

- **Do not re-fix P0-5, P1-5, P1-6 or Q-2.** All four alarms were investigated
  and the enforcement is real. Re-fixing them risks breaking working security.
- **Do not report Q-6 as a proven vulnerability.** It is an undocumented open
  listener. No exploitable route has been found. Say exactly that.
- Do not fire a destructive exploit against a live tenant. Prove from a read,
  or ask the owner for a disposable account named in advance.
- Do not touch the role model — that is Part 6.

## What I did not verify

Nothing in this brief was re-tested by me today. Every finding is quoted from
`docs/PROGRAM-BOARD.md` with its original control. Four rows here are **CLAIMED,
not CONFIRMED** — B-NEW-7 in particular has never been independently retested.
Re-run each check with its control before you build the fix; on this project,
several findings have not survived a retest.
