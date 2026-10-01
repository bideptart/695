## What this changes

<!-- One or two sentences a non-developer could follow. -->

## Which step is this?

- [ ] feature / fix → `develop`
- [ ] `develop` → `staging` (promotion: will be deployed to 695.mycountrymobile.com)
- [ ] `staging` → `main` (promotion: **main is frozen** until staging passes `docs/TESTING-695.md` and the owner approves)
- [ ] `hotfix/*` → `main` (say below why it cannot wait, and who merges it back down)

## How it was checked

<!-- Name the host every piece of evidence came from. "It builds" is not a check. -->

- [ ] CI is green on the last commit
- [ ] Tests added or updated for the behaviour that changed
- [ ] For a promotion to `main`: the staging deploy is logged `result=ok` for this tree, and the sections of `docs/TESTING-695.md` that apply were run on 695 — results below

## Risk and rollback

<!-- What breaks if this is wrong, and the exact command that undoes it. -->

- Touches the backend (`/var/www/prod/*`, a dist patch, an `.env`)? If yes, name the script and its back-out line.
- Rollback: `sudo bash scripts/deploy-release.sh staging --rollback`

## Status

<!-- Use the agreed words exactly: OPEN / CLAIMED / TESTED / CONFIRMED / MERGED / DEPLOYED / LIVE VERIFIED.
     You never mark your own work CONFIRMED. -->
