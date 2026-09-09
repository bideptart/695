# People · Roles · Admin scope — three-vendor audit, 9 September 2026

Workbook: `people-roles-admin-scope-audit.xlsx` (index + 3 sheets, 45 rows, 17 columns:
what exists in MCM, backend, switch, Genesys, Dialpad, Five9, industry standard, what is missing,
how to fix, who can do it, evidence, priority, sources). Rebuild with `python3 build_audit.py`.
Evidence appendices: `appendix-a-delta.md` (what changed in our code since 3 Sep, file:line),
`appendix-b-genesys-dialpad.md` (696 lines, every claim cites an article or an operationId),
`appendix-c-five9.md` (about 110 Five9 topics read from the documentation back end).

Vendor names appear in this folder because it is internal research. They never go into product
copy, code comments or commit messages.

---

## Counts, including the honest ones

| | |
|---|---|
| Rows | 45 (People 21, Roles 15, Admin scope 9) |
| Working / Present / Ahead | 8 / 4 / 1 |
| Partial | 15 |
| Missing | 10 |
| Untrue copy on a live screen | 2 |
| Broken (process risk) | 1 |
| Not determined | 4 |
| P1 / P2 / P3 | 4 / 18 / 23 |
| I can ship now (website) | 13 rows |
| I can build, deploy needs your go-ahead (API or switch) | 20 rows |
| Your decision first | 7 rows |
| Needs a person with phones | 4 rows |

Cells marked NOT DOCUMENTED or NOT VERIFIED on the vendor side: Genesys UI behaviour for the
People grid, delete/deactivate help pages (did not render); Dialpad manual suspend (no article);
Five9 skill-level range, CSV user import, admin scoping in the legacy console, and what happens to
skills on delete.

---

## What changed since the 3 September audit (so nobody re-reports it)

Most of the 3 Sep findings are closed, and closed in the running build:

- **Role self-escalation** — closed. `roleGuard.ts` + `RoleResolverService` in source, in dist,
  and in the process started 9 Sep 16:16. Not exercised live.
- **Custom-role name copied into `users.role`** — closed for new writes; production now holds
  exactly four role strings across 60 live people.
- **Permission tree never read by the server** — partly closed: `PermissionGuard` in enforce
  mode on the People routes and seven other routers (8 of 68 files).
- **Delete fan-out, no restore** — closed: one-target removal, Removed tab, 72-hour restore.
- **No suspend, no pending** — closed: Suspend/Reactivate on the row, PENDING on invite, and the
  switch refuses every non-active state.
- **Admin scope read by nothing** — closed by a different design: scope now lives on the person
  and is enforced on delete / edit / role / restore / suspend.
- **Role vocabulary** — one map on the live screens: Account owner, Location admin, Group admin,
  Agent.
- Still open from 3 Sep: notifications shape (P9), the cross-tenant e-mail check (not rechecked),
  the two drawer toggles (not retested).

---

## The findings that change a decision, ranked

1. **The guard code that production depends on is not committed.** `/root/UCAAS/mcm-repos/default-api`
   has 26 modified and 86 untracked files, including PermissionGuard, RoleGuard,
   WorkdayPermissionGuard, roleGuard, adminScope, removalRouting, the invite and person-state
   controllers and their migrations. This is exactly how the 29 Aug guard was lost on 31 Aug.
   campaign-api's duty guard is worse: it exists only as a hand-patched bundle on the live box,
   zero hits in source. **Commit on a branch today, by file name, never `git add -A`.**

2. **Invited people show as Active.** All five invites in production (3–8 Sep) were created
   ACTIVE with a password, never accepted, never logged in, and the pill says Active. Every
   reference refuses grants until the invite is accepted. Fix: PENDING whenever a link is sent,
   ACTIVE on first accepted login, no role change while PENDING, label it "Invited".

3. **Supervisor duty powers are company-wide.** `duty.others` is on for every Location and Group
   admin with no scope check (0 references to scope in WorkdayPermissionGuard). Dialpad switches
   it per contact centre, off by default for supervisors; Five9 limits it to the supervisor's own
   agent groups; Genesys checks the target's division. Fix: `checkScope` on the target before
   the duty write, and a per-group switch.

4. **Group admin has identity powers.** Our Group admin can delete, re-role and suspend members
   of their group. In all three references a group-level admin owns membership, Active/duty and
   skills, and never e-mail, licence, location, role or delete. **Product decision:** narrow the
   Group scope to membership verbs.

5. **The permission guard covers 8 of 68 routers, and roles management has no key at all.**
   tenant-api still narrows departments on the raw `X-User-role` header. Widen router by router
   using the report-mode log; add a "manage roles" key; forward the resolved role.

6. **Three screens say the opposite of what the server does.** Admin scope says "coming soon,
   report mode" while production runs enforce. Roles and People say "the server checks only
   whether someone is the Account owner" while it now reads the tree. Invite says "send it again
   from the People list" and there is no such button. All website fixes.

7. **"ACD skills" shows queues.** The real Skills feature (ratings per person) exists and is
   hidden in the drawer. Rename the column today; add a Skills column next.

8. **No supervisor role.** MANAGER and SUB-ADMIN double as supervisors. All three references have
   a supervisor who watches and nudges people and configures nothing, with people-writes as
   switches. **Product decision:** add SUPERVISOR (parent Agent) with per-group switches.

Where the references are ahead of each other, and of us: Genesys has optimistic locking on every
person write (`version` required) and division-aware reads; Dialpad has the cleanest four-state
lifecycle with a 72-hour grace and a reserved-number pool; Five9 has the best audit story
(configuration events with pre/post values, security events, and a log of who played each
recording) and tag-based admin scope that covers numbers and queues, not only people. We are
ahead of Dialpad on custom roles and manual suspend, and ahead of Five9 on restore.

---

## Decisions, made by industry standard (owner's instruction, 9 Sep evening)

| Question | Standard across the three references | Decision |
|---|---|---|
| Group admin: membership or identity powers? | Membership and duty only; identity belongs to the location admin or owner | Membership only. Built (6d1d2f5). |
| Add a Supervisor role? | All three: live-ops on the groups they belong to, no configuration, people-writes as a switch that ships off | Yes. SUPERVISOR system role, reach = groups they belong to, company switch "Supervisors may change an agent's duty" default off. In build. |
| Scope model | Reach derived from the role; whole-company reach explicit | Built (b7811db). |
| Group admins who run no group | A department admin with no department is not an admin; staff default is Agent | Reversible migration to Agent, undo table kept. In build. |
| Licence model | Two of three keep the licence separate from the role | Keep per-person licences; clamp a role's tree to the plan on save. |
| Proxy login | One of three | Not built. |
| Manager / reports-to field | One of three | Deferred. |
| Admin may rename a person | Two of three allow it | Kept. |

## Sources and how they were reached

- Dialpad: local mirror `/root/dialpad-kb/articles` (918 articles), grep only.
- Genesys: local mirror `/root/genesys-kb/articles` (83 articles) and the Platform API swagger at
  `/tmp/swagger.json` (22.9 MB; each operation carries `x-inin-requires-permissions`). Live
  help pages mostly return a loading shell.
- Five9: `documentation.five9.com` renders nothing to a fetch, but its Zoomin back end
  `https://documentation-be.five9.com/bundle/<bundle>/raw/resource/enus/<topic>` returns raw topic
  HTML and `/bundle/<bundle>/toc` the table of contents. Bundles read: basic-admin, admin-console,
  supervisor-plus, agent-desktop-plus, identity-service, reports-dashboards; five9.com/pricing.
  The Config Web Services bundle is 401 and the WSDLs 403; enums come from a third-party WSDL
  rendering and are flagged as such.
- Ours: code on `main` plus the uncommitted working tree the live site is built from; the
  running API build on mcm-new (mtimes vs process start); production DB read-only; live screens
  signed in as the Sushil Company owner.

## Not verified

- No refusal was exercised live: not the role guard, not the scope guard, not suspend against a
  registered phone. Four rows carry the exact retest with its control.
- The two drawer toggles, the cross-tenant e-mail check and the notifications consumer were
  not re-read since 3 Sep.
- Whether the users.role clean-up migration ran is inferred from the data (four values, no
  uuids), not from a migration log.
