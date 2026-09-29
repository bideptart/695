# Working on this branch

`developer-changes` is the branch to make changes on. Branch from it, and open
a pull request back into it.

It is cut from **`main`**, so it has everything main has.

## One thing to know before you deploy anything

The live website is **not** built from `main`. It is built from
`docs/campaign-module-audit-build-20260921`, and `main` is roughly 770 commits
ahead of it, with about 1,900 files different.

That does not affect writing code here - build on this branch normally. It does
mean **a change on this branch cannot be deployed on its own yet**: deploying it
would carry all of main's commits to customers at the same time. Reconciling
main and live is a separate job that has not been done. Ask before assuming
your change can go live by itself.

## Before you start

```
git fetch origin
git checkout developer-changes
git pull
git checkout -b your-name/what-you-are-changing
```

One branch per piece of work. Push it on your first commit - do not wait until
it is finished. Work that exists only on your laptop is work that can be lost,
and this project has lost the source of running services that way.

## Checks that must pass

```
npx tsc -p tsconfig.app.json --noEmit
npx vite build
```

**Use `tsconfig.app.json`, not `tsconfig.json`.** The plain `tsconfig.json`
reports zero errors no matter what is wrong with the code. If you want to be
sure the check is really running, put a deliberate error in a file and confirm
it is caught before you trust a clean result.

**A green typecheck and a clean build do not mean it works.** Both have passed
here on a sidebar entry that was nested in the wrong array, where the menu would
never have appeared. If you add a screen, open it.

## Build-time settings are not in this repository

Anything named `VITE_*` is read **at build time** from
`/etc/mycountrymobile-web/` on the server, not from a file here. Setting one
after a build does nothing. If your change needs a new `VITE_` variable, say so
in the pull request - somebody has to add it on the server, or the screen will
build fine and then talk to nothing.

## Things that will waste your day

- **Two files are CRLF** (`jitsi-context.tsx`, `config.ts`). Scripted edits
  strip the line endings and produce a huge false diff.
- **`default-api` cannot be rebuilt from source.** Five of its modules exist
  only as compiled JavaScript, so backend changes there are patches to the built
  files, not edits to source.
- **Never force-push a shared branch.** A backup script did exactly that to
  `main` on 28 September and discarded 7 commits, two of them other people's.

## What is already here from the Captain server

Channels (inbox wizard), Teams, Broadcast (RCS and Cascade) and the public CSAT
survey page. Broadcasting's **SMS, WhatsApp and Email rows are deliberately
disabled** - they need templates screens that have not been ported yet, so
enabling them would put dead items in the menu.

## What to put in a pull request

- What changed and why, in plain words.
- How you tested it - what you actually opened or ran, not "it builds".
- Anything you did not do, or are unsure about. That is more useful than a
  confident summary that turns out to be wrong.
