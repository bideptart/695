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
| `revoke` | `POST /api/invite/revoke` | PE-4 |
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
| `dist/services/inviteRevoke.js` | the revoke decision, the write, and the route handler |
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

## Three things the patcher deliberately does NOT do

Each needs a judgement a script should not make on its own, and each is printed
at the end of an `--apply` run:

1. **`validators/AuthValidator.js`.** `updateUserSettingValidation` is a joi
   object with no `allowUnknown`, so it will **reject `if_updated_at` as an
   unknown key**. Add
   `if_updated_at: joi_1.default.string().allow(null, "").optional(),`
   beside `value:`. Without this, the `version` step turns every opted-in save
   into a 400 — worse than not applying it at all.
2. **The three route lines.** `/update/:uuid?`, `/assign-role-bulk-users` and
   `/update-user-setting` are long lines carrying live permission guards; an
   anchored edit inside one of them should be read by a person first.
3. **`pm2 restart default-api`.**

## Apply, and roll back

```
bash apply-dist.sh /var/www/prod/default-api                  # --check, the default
bash apply-dist.sh /var/www/prod/default-api --apply
bash apply-dist.sh /var/www/prod/default-api --only pronouns --apply
bash apply-dist.sh /var/www/prod/default-api --rollback
```

`--check` writes nothing and takes no backup. `--apply` backs every file up
**before** touching it, records each backup's md5 in a `MANIFEST`, runs
`node --check` after every edit, and refuses if a marker it just inserted is
not there afterwards. `--rollback` verifies each backup's md5 against that
manifest before restoring it and refuses to restore blind.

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
| `tests/decisions.test.cjs` | 46 checks over the three refusals, each with its pair — the refusal AND the permission | the database reads around them; the middlewares have never been mounted on a running Express |
| `tests/patcher.test.cjs` | 50 checks: the fixtures are the live bytes by md5, `--check` writes nothing, each line lands in the right block, idempotency, rollback restores the live bytes byte-for-byte, a missing anchor refuses | that any of it runs on 181 |

`tests/fixtures/` holds the four files copied out of
`/var/www/prod/default-api/dist` on 181 on 21 Sep 2026 with their md5 sums in
`MD5SUMS`. §1 asserts those sums before anything else runs: a patcher tested
against bytes that have drifted proves nothing about the box.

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
6. A person with pronouns set appears with them on the directory card.
   *Control: a person with none shows no brackets, not an empty pair.*

Nothing above has been done. The next word belongs to an auditor.
