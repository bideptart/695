# Section 1 — finishing the 11 open features. Two agents, one tracker.

> **SUPERSEDED 15 Sep 17:00 — read `/root/AGENT-SYNC/AREAS-95.md` instead.**
> A seven-lane effort started at 10:15 UTC the same morning and its `numbers`, `roles`,
> `company` and `account` lanes already carry these rows. This file's two-lane split was
> written before that was visible. The working rules below still hold and the seven-lane
> tracker uses the same ones. Findings from the parity pass were appended to AREAS-95
> rather than acted on here, to avoid two sessions building the same thing — one of them
> (the 30→7 day hold) had already been done by lane numbers at 10:40.

*(Copy of the live tracker at `/root/AGENT-SYNC/SECTION-1-FIX.md`, which is the one agents update. Owner page: https://claude.ai/code/artifact/c9f246ea-1f68-4bfc-a5ea-73070ad72eba)*

Written 15 Sep 2026. Owner asked for "a proper flow and in sync task assignments on 2 agents".

Section 1 status sheet: `docs/mcm-gap-audit-2026-09-08/section-1-status.xlsx`
Work-order history (what was built 14 Sep): `docs/mcm-gap-audit-2026-09-08/SECTION-1-WORK-ORDER.md`

---

## The two roles, and why two agents is enough

Each agent **builds its own lane and audits the other lane**. Nobody confirms
their own work, which is the whole point of the loop, and no third session is
needed.

| | Lane A — Access & identity | Lane B — Numbers & company structure |
|---|---|---|
| Builder | **Agent 1** | **Agent 2** |
| Auditor | Agent 2 | Agent 1 |
| Owns these files | `default-api` middlewares, routers (auth/permission side), `services/AdminScopeService`, `services/PermissionTreeService`, `helpers/permissionTree`, `AuthController`, reporting endpoints; website: roles, people-permission and security screens | `default-api` `controllers/DID/*`, `models/DIDNumber`, `models/Site`, `SiteController`, `CronController` (DID half); the switch router `/opt/fs-xml-api-1.2.5/dialplan_service.py`; website: numbers, locations, desk-phone screens |
| Never touches | anything in Lane B's list | anything in Lane A's list |

If a change genuinely needs a file in the other lane, it does **not** get
edited: the row is handed to the lane that owns the file, with the exact edit
described. That is the only way two agents share one repository without
losing each other's work.

## States (see skill `run-the-audit-loop`)

`OPEN` → `CLAIMED` (builder) → `CONFIRMED` (auditor's own retest, with a
control) · `HONEST` (cannot be built yet, and the screen says so) ·
`WONTFIX` (deliberate, reason in the row) · `BLOCKED` (waiting on the owner
or a third party — the reason names who).

Rules that have already cost this project time, so they are stated here:

- **A builder may never write CONFIRMED.** Only the auditor, only on a check
  they ran themselves, this session, against production.
- **A row with an empty Evidence cell is OPEN**, whatever the State cell says.
- **A patch on disk is not a patch in the running process.** Compare the
  file's timestamp against the process start time.
- **CLAIMED with no retest behind it is OPEN with an optimistic label.**

## Working rules (these prevent the collisions we actually hit)

1. **Separate worktrees, always.** Neither agent works in
   `/root/mycountrymobile-web` or `/root/UCAAS/mcm-repos/default-api`
   directly. Agent 1 uses `/root/mcm-wt/s1-access-web` and
   `/root/mcm-wt/s1-access-api`; Agent 2 uses `/root/mcm-wt/s1-numbers-web`
   and `/root/mcm-wt/s1-numbers-api`. On 14 Sep two website builds failed and
   one deploy shipped another session's build because everyone shared one tree.
2. **Never build into the shared `dist/`.** `npx vite build --mode production
   --outDir <your own folder>`, check the exit code and that no source file is
   newer than the build, then rsync from there.
3. **One website deploy at a time.** Take the lock before rsync:
   `mkdir /tmp/mcm-web-deploy.lock` (fails if somebody holds it), release with
   `rmdir` after verifying. Always snapshot `dist.rollback-<stamp>` first.
4. **The switch router has one owner: Lane B.** Lane A hands router changes
   over as a patch script with anchors and a test; it does not edit the file.
5. **Production applies stay staged.** Write the patch to
   `/root/patches-staged` on 104, `--check` it against the live file, dry-run
   it twice on a copy, and hand the owner one command. Never restart a
   production service yourself.
6. **Every state change goes in this file first**, then a message pointing at
   it. A message alone is not a record.

---

## Lane A — Access & identity (Agent 1 builds, Agent 2 audits)

| ID | Row | What is missing | State | Evidence / note |
|---|---|---|---|---|
| A1 | 9.4 | Turn the new permission checks from logging to refusing | OPEN | Wait for a week of `grep -h "would have refused" /root/.pm2/logs/default-api-out-*.log`. If quiet, a patch drops `{ mode: "report" }` from the guards added 14 Sep. If not quiet, each logged key is a real gap in a role tree — fix the tree, not the guard. Earliest 21 Sep. |
| A2 | 9.4 | The rest of the API still has no per-operation checks | OPEN | Campaign, AI, SMS, tenant, CRM, identity, fax, calendar, plan, omni, livekit, video, payment routers. Add in shadow mode, same pattern as 14 Sep, a few routers at a time. |
| A3 | 9.3 | An admin whose reach is a set of locations | OPEN | `AdminScopeService` exists and the scope screen is badged coming-soon. Needs the stored scope to accept a list of sites and the guard to honour it. |
| A4 | 9.3 | Admin rights inherited from the identity provider | BLOCKED | Depends on SAML being switched on with a real provider, which the owner has put after day 10. Park as HONEST if it is still off when the lane closes. |
| A5 | 9.5 | Filter people by what they are allowed to do | OPEN | Admin › People gains a permission filter. Read-only, no server change if the role tree is already in the list payload — check first. |
| A6 | 9.5 | Sign in as somebody, to help them | OPEN | Needs a design before code: who may do it, for how long, what is recorded. The audit log built on 14 Sep already has a place for it (`acting_for_uuid`). Write the design into this file before building. |
| A7 | 9.9 | Retire the shared master OTP | BLOCKED | **Owner decision.** One fixed six-digit code is a live second factor from 17 addresses, shared across portals; used again 14 Sep. Nothing is staged. |
| A8 | 9.9 | Session policy on the server | OPEN | Idle timeout is enforced in the app only; a stolen token outlives it. Server-side expiry + a "sign out everywhere" that really ends sessions. |
| A9 | 10.10 | A customer-facing statistics API | OPEN | `report_type`, cursor paging, per-key rate limits, published specification. The docs are gated now; the API itself does not exist. Sizeable — brief it before building. |
| A10 | 9.8 | SCIM | BLOCKED | Owner put it after day 10. Design only unless that changes. |

## Lane B — Numbers & company structure (Agent 2 builds, Agent 1 audits)

| ID | Row | What is missing | State | Evidence / note |
|---|---|---|---|---|
| B1 | 1.12 | Handing a number back to the carrier has never worked | BLOCKED | Needs the DIDWW wholesale API contact and credentials. The 30-day cooling-off built 14 Sep sits in front of this; after 30 days the nightly job calls a carrier endpoint that fails. **First row to unblock — it is the only one where a customer is billed for something we think we released.** |
| B2 | 1.1 | The main line is not a routing object | BLOCKED | Owner's hold list (with 2.16). A number can be marked "main" and the switch uses it for caller ID; it has no hours, greeting, operators, hold queue or fallback of its own. Ask the owner to lift the hold or leave it. |
| B3 | 1.11 | Assign a number to a room or to the main line from the screen | OPEN | The columns built 14 Sep can already say `room`/`main`; the Assign screen only lists people. Screen work plus one server branch. |
| B4 | 9.1 | Per-site billing | BLOCKED | Product decision: what is billed per site, and against which plan. |
| B5 | 9.1 | A maximum number of people per office | BLOCKED | Product decision: is the limit a plan feature or a per-site setting. |
| B6 | 6.2 | Buying a handset from us | BLOCKED | Procurement, not code: are we reselling, from whom, at what price. The per-device flag built 14 Sep already records who supplied each phone. |
| B7 | 1.6 | Toll-free numbers | BLOCKED | Starts with a question to the carrier: what toll-free inventory does the account have, and how is it billed. No code until that is answered. |
| B8 | 9.7 | Bulk delete of numbers | OPEN | People can be bulk-removed; numbers cannot. Smallest row in this lane — good first item. |
| B9 | 1.12 | Our number hold is 30 days; the market's is 7 | OPEN | Found 15 Sep in the parity pass. The cooling-off built 14 Sep was set to 30 days to reuse the nightly purge job. The reference uses a 7-day cooling pool. Shorter is better for the customer and for the carrier bill, and nothing relies on 30 yet. Change `RELEASE_COOLING_OFF_DAYS` and the purge cron's window together. |
| B10 | 1.2, 1.3 | The 30-number cap is enforced per person only | OPEN | The reference applies the same 30 to each shared line (department, queue, main line). Same check, different owner. |
| B11 | 1.12 | A new person does not draw from the spare pool | OPEN | The reference assigns from reserved stock before buying. We always buy. |

## Proofs — the ten features that work but nobody has tested

Each agent proves the **other** lane's work. Scripts are on the Cloud PBX Test
Scripts page; the row is CONFIRMED only when its script passes on production.

| ID | Test | Feature | Prover |
|---|---|---|---|
| T1 | 9.6 | A role starts people on a settings template | Agent 2 |
| T2 | 9.10 | Change log and the admin-change recorder | Agent 2 |
| T3 | 9.7 | Remove and restore a person; bulk actions | Agent 2 |
| T4 | 9.3 | Role guard | Agent 2 |
| T5 | 9.4 | Shadow permission checks log, and refuse nothing | Agent 2 |
| T6 | 2.4 | A day that shuts for lunch | Agent 1 |
| T7 | 2.5 | A holiday that opens 09:00–13:00 | Agent 1 |
| T8 | 9.2 | A location with its own opening hours | Agent 1 |
| T9 | 1.2 / 1.3 / 1.14 | Swap a number, the 30 cap, labels that survive | Agent 1 |
| T10 | 1.11 / 1.12 | Owner column follows the routing; release and bring back | Agent 1 |

All ten need the owner to provide a test company, two numbers we may call, and
temporary extensions (an agent cannot create credentials — the permission
classifier refuses, as on 14 Sep when the owner had to create phones 2003/2004).

---

## Waiting on the owner — nothing in these rows can start without it

| # | What we need | Rows it unblocks |
|---|---|---|
| 1 | A test company on production we may break, two numbers we may call, and temporary extensions created for us | T1–T10 (all ten proofs) |
| 2 | Decision: retire the shared master OTP, or keep it | A7 |
| 3 | The DIDWW wholesale API contact and credentials for the release endpoint | B1 |
| 4 | Ask DIDWW what toll-free inventory the account has and how it is billed | B7 |
| 5 | Decision: lift the hold on the main line as a routing object, or leave it | B2 |
| 6 | Product decision: per-site billing, and a maximum people per office | B4, B5 |
| 7 | Decision: are we reselling handsets, from whom, at what price | B6 |
| 8 | Confirm SCIM stays after day 10 | A10 |
| 9 | Confirm agents may create worktrees under `/root/mcm-wt` and deploy the website under the existing rule (production restarts still staged for you) | all |

## Log

(append: date, ID, state change, evidence. Newest last.)

- 15 Sep — file created. Lane A and Lane B assigned; ten proofs cross-assigned; nine owner items listed.
