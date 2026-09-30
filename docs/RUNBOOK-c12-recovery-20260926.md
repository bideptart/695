# Making default-api buildable again, and shipping C12 — 26 September 2026

`default-api` could not be built at all. Any source change — a security fix, a
bug fix, C12 — was unshippable, and the only way anything reached the live
system was hand-editing compiled JavaScript. That is how the live tree came to
carry hundreds of hand-patches with no source behind them.

This records how the build was restored and how C12 was gated, on
`104.131.68.96`.

## Why the build was dead

Twenty-two modules the code imports exist **only as compiled JavaScript**. Their
TypeScript was on server 181 and went with it. `npm run build` stopped at 47
`Cannot find module` errors.

Rewriting 22 modules from their compiled output would have been guesswork, and
every guess would have *replaced working live code* with a reconstruction.

**What was done instead:** for each module, a `.d.ts` declaration generated from
the exports of the compiled file that is actually running. The compiler is
satisfied; the running JavaScript is never touched. The real TypeScript can be
restored later and the declaration deleted, with nothing else changing.

`scripts/c12-resolve.sh` does this in a loop: read the next missing module out
of the build log, find its compiled `.js` in the live tree, write the `.d.ts`,
rebuild, repeat.

Two other classes of error had to be fixed properly, because they were real:

- **`super` inside an async arrow property.** `C12StructureController` used
  `super.sendSuccess` / `super.sendError` in 28 places. TypeScript compiles an
  async arrow class property to `__awaiter(..., function*(){})`, and `super` is
  illegal inside that generator. The other 22 controllers all use `this.` —
  changed to match.
- **Interfaces behind the database.** `ICompany`, `IDid`, `ISite` and `IPlan`
  were missing 19 columns the live database has.

## The gate before touching the live tree

A patch that parses is not a patch that runs. The rehearsal is a full copy of
the live tree, booted for real:

1. Build in a worktree — never in `/var/www/prod`.
2. Assemble `/root/c12-transplant-rehearse`: the live `dist` plus the new files,
   with `vendor`, `public`, `storage`, `config`, `swagger-output.json` and the
   rest symlinked from the live tree. Forty entries — miss one and the app dies
   for a reason that has nothing to do with your change.
3. Boot it on a spare port and **read the log**, not the exit code.
4. Only then transplant.

**The listen port is `APP_PORT`, not `PORT`.** `app.js` reads
`process.env.APP_PORT || 3000`. Setting `PORT` does nothing, the app binds 3000,
and you get `EADDRINUSE` against the live service — which looks like a crash in
your own change and is not.

## What proved C12 works

Three results, and none of them is "the file is there":

| Check | Result |
|---|---|
| 7 C12 GET routes, rehearsal | **401** — mounted, and behind authentication |
| The same 7 routes, live | **404** — not present, so 401 is really new |
| A route that exists nowhere | **404** on both — the probe can still say no |
| All 72 existing GET routes | **identical** status on rehearsal and live |

That last row is the one that matters. The app's routes were extracted from
`app.js`'s own mount table rather than guessed, and the 72 answers span
`200`, `401`, `403`, `404`, `406`, `422` and `500`. A sweep that returns only
404s proves nothing, because a broken server returns 404 for everything too.

**Check the spread of codes before believing a comparison.** A first attempt
here compared 16 hand-written paths, got "16 identical", and was worthless —
almost all of them were `404 = 404` because a `GET` on a `POST` route is a 404.

## Pushing from the backend server

`104.131.68.96` **cannot reach either git remote**: no GitHub credential, and
Bitbucket's host key is unverified. `git ls-remote` fails, and it fails by
printing `fatal:` while still exiting 0 — so a bare ref count comes back as
zero and reads exactly like "the branch is not there".

Route commits out through 215 with a bundle:

```
# on the backend
git bundle create /root/x.bundle <remote-tracking-ref>..HEAD
# on 215, which has the credentials
git fetch /path/to/x.bundle 'HEAD:refs/heads/incoming'
git push origin incoming:refs/heads/default-api/<branch>
```

Note the **`default-api/` prefix**: `bideptart/mcm-backend` holds every backend
service, so the branch there is `default-api/build/...`, not `build/...`.
Confirm the parent commit is the remote's current tip before pushing, so the
push is a fast-forward and cannot move anyone else's work backwards.

## Still to do

- The transplant into `/var/www/prod/default-api/dist` needs the owner's word.
  Nothing has been installed on the live system.
- The 22 `.d.ts` files are scaffolding, not source. The modules behind them are
  still in no repository, and a clean rebuild of that tree would still lose
  them.
