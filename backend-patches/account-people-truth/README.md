# My Account and People: the server half

**NOT DEPLOYED.** Nothing here has been run against 104.194.8.181 or any other
host. It has been run against a local copy of the real bytes fetched from 181,
which is a different and much weaker claim. Items MA-1, MA-5, MA-6 and PE-4 of
the customer-account programme.

## Why one package and not four

Four changes, and three of them land in the same two files
(`controllers/UserController.js`, the routers). Four patchers would each take
their own backup of the same file, and the third one's "restore the original"
would put back the second one's output. One patcher, four independently
selectable steps, one backup directory per run, one rollback.

Run a single step with `--only <name>`:

| step | what | item |
|---|---|---|
| `revoke` | `POST /api/invite/revoke`, scoped and audited | PE-4 |
| `pending` | no role change while an invite is outstanding | PE-4 |
| `version` | optional `if_updated_at` on the saving routes | MA-5 |
| `pronouns` | `users.pronouns` in the people list | MA-6 |

## What is already true on 181, and what is not

Read-only, from the running dist and the `.env` the running process loaded,
21 September 2026. Each of these was checked with a control of the same shape.

| Already there | Evidence |
|---|---|
| `/api/invite` with inspect, accept, resend, pending | `dist/routers/inviteRoute.js`, mounted at `app.js:192` |
| `addMember` writes `status: PENDING` for an invite-only add | `dist/controllers/UserController.js:1116` |
| `users.pronouns` and `users.interface_language` columns | `SHOW COLUMNS FROM users` |
| `/api/profile/self` and `/api/profile/update-self` | `dist/routers/profileSelfRoute.js`, mounted at `app.js:205` |
| `updateUserSetting` takes the person from `req.auth`, never the body | `dist/controllers/AuthController.js:4048` onwards — all three `User.update` calls are `{ where: { uuid: user?.uuid } }` |

The last row is MA-1's real answer and it needs its control, because a zero
from a search proves nothing. **The control is `AuthController.logOutUser`,
thirty lines further down the same file**, which destructures `user_uuid` out
of the body and uses it as the `where`. So a handler in this file that trusts
the body looks like that, and `updateUserSetting` does not. (That handler is
MA-4 and belongs to another lane.) **No backend change was needed for MA-1.**

| Not there | Evidence |
|---|---|
| `/api/invite/revoke` | not in `inviteRoute.js`; `resend` IS, which is the control |
| any check on changing an invited person's role | no guard on `/user/update/:uuid?` or `/assign-role-bulk-users` reads `status` |
| `updated_at` from `/api/user/info` | the `User.findOne` in `info` lists 22 attributes and that is not one |
| `pronouns` from `/api/user/list` | same, in `findAndCountAll` |

## The three new files

| file | what it is |
|---|---|
| `dist/services/inviteRevoke.js` | the revoke decision, the write, the audit line and the route handler |
| `dist/middlewares/PendingRoleGuard.js` | refuses a role change while an invite is outstanding |
| `dist/middlewares/IfUpdatedAt.js` | the optional version check |

New files rather than edits to `UserInviteService.js` and `InviteController.js`
on purpose: both are live, both carry the whole invite flow, and an anchored
insertion into a class body there would put accept and resend at risk to add
revoke.

Each file keeps its decision in a **pure exported function** —
`decideRevoke`, `wouldChangeRole`, `targetsOf`, `sameVersion`, `versionSent` —
so `tests/decisions.test.cjs` can drive every branch without MySQL. A decision
nobody can test without a database is a decision nobody tests.

## `if_updated_at` is additive, and that is the whole design

A body **with no `if_updated_at` behaves exactly as it does today**. Every
existing caller — the mobile app, the admin screens, the presence writer, any
integration nobody on this lane has read — is unaffected and needs no release.
`tests/decisions.test.cjs` §V.1–V.4 tests that promise rather than asserting it
in prose.

Two limits, stated rather than discovered later:

* `users.updated_at` is a DATETIME with **no fractional seconds**, so two
  writes inside the same second are indistinguishable and the second is not
  refused. This is not a lock and must never be described as one. The window it
  closes is the one that bites — a screen loaded minutes ago — and the browser
  half (`src/lib/account-concurrency.ts`) closes that window with no server at
  all. `users.profile_version` is a bigint and is the right column the day
  anything writes it monotonically; the browser already prefers it.
* The check reads the person from the **token or the path**, never the body.

## There is ONE thing left by hand, and it is the restart (MA-5-c)

The first version of this package left the joi key and three route lines to a
person. The audit was right that this was the most dangerous thing in the lane,
and worse than the README admitted:

* `middlewares/validator.js` on 181 answers **422**, not 400.
* `src/lib/account-concurrency.ts` recognised only **409** as a conflict, so a
  422 surfaced as a generic error toast and the save was lost.
* The validator runs **first** on the live route —
  `authRoute.post("/update-user-setting", validate(updateUserSettingValidation), AuthMiddleware, …)`
  — so it fires ahead of anything the patcher mounts.
* Therefore applying the `version` step **alone** was enough to break every
  preferences and notifications save for **every user**: `/api/user/info` starts
  returning a version, the browser starts sending `if_updated_at`, and the
  validator rejects it before any of it is read.

All of it is automated now, in ONE atomic step:

| file | what `version` does to it |
|---|---|
| `validators/AuthValidator.js` | `if_updated_at` accepted as an optional key |
| `routers/authRoute.js` | `IfUpdatedAt` on `/update-user-setting` |
| `routers/userRoute.js` | `IfUpdatedAt` on `/update/:uuid?` |
| `controllers/UserController.js` | `"updated_at"` in `info`, **and** the capability flag |

and the patcher **refuses** to run `version` at all unless the validator will
accept the key — before it writes anything. `tests/patcher.test.cjs` §8b drives
that refusal and asserts nothing was written.

`pending` mounts `PendingRoleGuard` on `/update/:uuid?` and
`/assign-role-bulk-users` the same way.

### The browser half: feature detection, not inference

`version` adds `response["supports_if_updated_at"] = true` to `/api/user/info`.
The website sends `if_updated_at` **only** when it sees that flag
(`sendableRecordVersion`), so on an unpatched host the request body is
byte-identical to the one on `origin/main`.

The obvious test — "did the record come back with `updated_at`?" — is the trap:
the attribute appears the moment the info edit lands, whether or not anything can
accept it back. The flag is added by the same atomic step as the validator key
and the guard, so it cannot be present unless all of them are.

As a second line, a **422 mentioning `if_updated_at`** is treated as "this
server does not do versions": the same body is sent once more without the field.
Both server states are tested in `tests/account-concurrency-test.cjs` §10.g–h.

### The only hand step

3. **`pm2 restart default-api`.** A patch on disk is not a patch in the running
   process — compare the file mtime to the process start time.

## Apply, and roll back

```
bash apply-dist.sh /var/www/prod/default-api                  # --check, the default
bash apply-dist.sh /var/www/prod/default-api --apply
bash apply-dist.sh /var/www/prod/default-api --only pronouns --apply
bash apply-dist.sh /var/www/prod/default-api --rollback
```

`--check` writes nothing and takes no backup.

`--apply` is **two-phase**. Every edit is made to a private copy of the tree,
every copy is `node --check`ed and marker-verified, and only when all of them
pass is anything moved into `dist`. A run that refuses half way leaves the live
tree untouched and takes no backup at all, rather than leaving it half patched.
`tests/patcher.test.cjs` §11 breaks the last edit's anchor and asserts all five
files are byte-identical afterwards.

`--rollback` is two-phase for the same reason, and this was **PATCH-a**: the old
version checked each backup's md5 *as it restored it*, so a tampered backup part
way down the manifest left the tree with some files original and the rest
patched — and rollback is exactly what runs when something is already wrong.
Now every manifest entry is verified **before the first file is touched**, and a
single bad one means nothing is restored. §9 tampers with the **last** entry (the
one the old code would have reached last) and asserts every file is still in its
patched state, with a control that an untampered rollback restores completely.

Each edit is also **md5-pinned to the line it changes**. Block scoping picks the
right line; the pin proves its contents are the bytes this patch was written
for, so a line somebody else has edited since is refused rather than edited
again. Both guards are needed: two `"job_title",` lines in `UserController.js`
share an md5, and only the block scope tells them apart.

Every step is idempotent: a second `--apply` says "nothing to do".

## The anchors are scoped, and here is why that matters

The first draft anchored `"updated_at"` on the line `"uuid",` and `"pronouns"`
on `"job_title",`. Both matched. Both matched the **wrong block** — the version
landed in the Company attribute list four hundred lines earlier and the pronoun
landed in `info` rather than in the people list — and the script reported
success for all of it. Every attribute edit now names the block it belongs to,
the block string is checked to appear **exactly once**, and
`tests/patcher.test.cjs` §3.8–3.13 asserts each inserted line sits inside its
own block and appears exactly once in the file.

## Tests

Both are in `npm run test:core`.

| suite | what it proves | what it does not |
|---|---|---|
| `tests/decisions.test.cjs` | 56 checks over the three refusals and the audit line, each with its pair — the refusal AND the permission | the database reads around them |
| `tests/patcher.test.cjs` | 105 checks: the fixtures are the live bytes by md5, `--check` writes nothing, each line lands in the right block, the md5 pin refuses a line somebody else edited, `version` refuses without the validator edit, a late refusal writes nothing at all, idempotency, and a tampered backup rolls back nothing | that any of it runs on 181 |
| `tests/express.test.cjs` | 31 checks with the three middlewares MOUNTED on a real app and driven over a loopback socket — ordering, `req.auth` population, the JSON body, the real status codes, and every pair both ways | that any of it runs on 181, or that the models are real: they are in-memory fakes |

`tests/express.test.cjs` closes the audit's second declared gap. It uses
`node:http` and `node:assert` only; express is taken from the default-api repo
when it resolves and a small chain runner is used when it does not. The mode is
printed on every run, and `MCM_HTTP_RUNNER=1` forces the fallback so both paths
are exercised rather than only the one this machine happens to take. 31 checks
pass in both.

The TypeScript source for the three new files, with a `git bundle` whose
`verify` reports a complete history and a `.patch`, is in `source/` — the
audit's first declared gap.

`tests/fixtures/` holds the four files copied out of
`/var/www/prod/default-api/dist` on 181 on 21 Sep 2026 with their md5 sums in
`MD5SUMS`. §1 asserts those sums before anything else runs: a patcher tested
against bytes that have drifted proves nothing about the box.

## Who may revoke, and where it is written down (PE-4-b)

The revoke route carries `RequireInScope` as well as `RequireAdminRole`, exactly
as `/api/user/restore/:uuid` does. Without it an office-scoped admin could take
back an invite for somebody outside their offices — every other people verb is
scoped and this one was not. The target uuid comes from the **body** here rather
than the path, so the guard is given a reader for it and reads nothing else.

Scope runs on `ADMIN_SCOPE_ENFORCE`, which on 181 was `report` on 21 Sep 2026.
So today it **writes down** what it would have refused and lets it through, the
same as every other scoped verb. Mounting it now means that when the switch
moves, this route moves with the others instead of being found later.

Every revoke is recorded through `AuditLogService` as `people.invite.revoke`,
beside `people.restore` and `people.remove`. `AuditLogService.record` never
throws, so a slow audit table cannot make revoke look broken. The event is built
by a pure `auditEventFor`, so `tests/decisions.test.cjs` §A checks its shape —
action, entity and summary — without a database.

## What an auditor should run after a deploy

Against the live host, with the control beside each:

1. `POST /api/invite/revoke {}` signed in as an admin → 400 "user_uuid is
   required". *Control: a path that is not mounted answers 404, so a 400 proves
   the route exists.*
2. Invite somebody, do not accept, revoke, then open the link → "not valid".
   *Control: a second person's un-revoked link still works.*
3. Change an invited person's role → 409 with the "not accepted their invite
   yet" sentence. *Control: the same change on somebody who has signed in works.*
4. Rename an invited person without touching their role → **succeeds**. This is
   the one most likely to have been broken by the guard.
5. `POST /api/update-user-setting` with no `if_updated_at` → saves, exactly as
   before. *Control: the same body with a deliberately old `if_updated_at` → 409.*
5b. `GET /api/user/info` → the body carries `supports_if_updated_at: true`.
   *Control: before the restart it does not, and the website sends no version.*
   A 422 here instead of a 200 means the validator edit did not land — but the
   patcher refuses to apply `version` without it, so this should be impossible.
7. Revoke as an office-scoped admin for somebody in ANOTHER office. Today, with
   `ADMIN_SCOPE_ENFORCE=report`, it SUCCEEDS and writes
   `permissionGuard: report mode, would have refused` with `reason: "scope"`.
   *Control: the same admin revoking inside their own office logs nothing.*
   That log line is the whole evidence that the guard is mounted; without it the
   guard being absent and the guard being in report mode look identical.
8. `SELECT action, entity_uuid, summary FROM company_audit_logs WHERE action =
   'people.invite.revoke' ORDER BY created_at DESC LIMIT 1` → the revoke just
   made. *Control: the same query for `people.restore` returns older rows, so an
   empty result is a real empty result.*
6. A person with pronouns set appears with them on the directory card.
   *Control: a person with none shows no brackets, not an empty pair.*

Nothing above has been done. The next word belongs to an auditor.
