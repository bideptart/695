# How a change reaches 695

One road, three branches, every step a pull request:

```
feature/*  ──PR──▶  develop  ──PR──▶  staging  ──PR──▶  main
                                         │                │
                                         ▼                ▼
                          695.mycountrymobile.com     FROZEN
```

| Branch | What it is | Deployed to | How |
|---|---|---|---|
| `feature/*`, `fix/*` | One piece of work | nowhere | — |
| `develop` | Everything finished, integrated | nowhere | — |
| `staging` | The release candidate | https://695.mycountrymobile.com | `scripts/deploy-release.sh staging --apply` |
| `main` | What has been proved on staging | **nothing — frozen** | refused until the freeze is lifted |
| `hotfix/*` | An urgent fix cut from `main` | see "Hotfix" | — |

**`main` is frozen** (owner's instruction, 1 Oct 2026). Nothing is deployed from it until
the complete flow passes [TESTING-695.md](TESTING-695.md) on 695 and the owner lifts the
freeze in `ops/deploy/production.conf`. The production site is not named in that file yet;
naming it is part of lifting the freeze.

Commit, push, pull request, merge, deploy and live-verified are six different things.
Only *deploy* changes what people see. A green CI run means the code builds; it does not
mean it is live.

## What is enforced, and by what

| Rule | Enforced by |
|---|---|
| `develop`, `staging`, `main` move only by pull request | GitHub branch protection; `.husky/pre-push` on each machine |
| A pull request into `staging` comes from `develop`; into `main` from `staging` | CI job `promotion-guard` |
| Tests, types and build pass; no secrets or `.env` committed | CI jobs `build-and-test`, `secrets-scan` |
| The release script itself still refuses what it should | CI job `deploy-scripts` (40 sandbox checks) |
| A site is only ever built from an exact commit on its branch, in an empty directory | `scripts/deploy-release.sh` |
| `main` cannot be deployed | `DEPLOY_FROZEN` in `ops/deploy/production.conf` |
| Production takes only a source tree staging has already run | `REQUIRE_SOAK_ON=staging` (git tree hash, from the deploy log) |
| Production needs a named approver | `REQUIRE_APPROVER=1` |
| A build made without its env file is not published | `REQUIRED_ORIGINS` check |
| A build that lost pages the live site has is not published | removed-chunk check |
| One deploy at a time on the host | `flock` on `/var/lock/695-web-deploy.lock` |
| A deploy the site does not actually serve is undone | smoke check, then automatic restore |

## Day to day

**1. Do the work on your own branch, off `develop`.**

```bash
git fetch origin && git switch -c feature/short-name origin/develop
# ... work, commit ...
git push origin HEAD        # then open a pull request into develop
```

**2. Promote to staging.** Open a pull request `develop` → `staging`. Merge it with a
merge commit (not squash), so `staging` carries the same commits.

**3. Deploy staging to 695.** On the 695 server, as root:

```bash
cd /home/695-web
sudo bash scripts/deploy-release.sh staging            # plan: what would happen, changes nothing
sudo bash scripts/deploy-release.sh staging --build    # build and verify, publish nothing
sudo bash scripts/deploy-release.sh staging --apply    # publish that same build
```

`--apply` reuses the build `--build` verified. It ends by asking the public site what it
serves and stops with `DONE` only if `/version.json` names the commit.

**4. Test on 695** against [TESTING-695.md](TESTING-695.md). Record results in the
promotion pull request.

**5. Promote to main** — only once the freeze is lifted. Pull request `staging` → `main`,
merge commit. Deploying it then needs `--approved-by "<owner>"`.

## Roll back

```bash
sudo bash scripts/deploy-release.sh staging --rollback              # the release before this one
sudo bash scripts/deploy-release.sh staging --rollback <release-id> # a named one
sudo bash scripts/deploy-release.sh staging --status                # what is live, recent history
```

Old assets are never deleted by a deploy, so a rollback is one atomic `index.html`
replacement and takes about a second. The very first run records whatever is live as a
`baseline-…` release, so there is always something to go back to. Rolling the site back
does not move the `staging` branch: follow it with a revert pull request, or the next
deploy publishes the same commit again.

## Hotfix

1. `git switch -c hotfix/short-name origin/main`, fix, pull request into `main`.
2. Deploy with `--skip-soak "<why it cannot wait>"` — the reason is written to the log.
3. The same day: pull request `main` → `staging`, then `staging` → `develop`. Until that is
   done, staging's tree differs from main's and the next normal promotion is refused.

While `main` is frozen there is no production to hotfix; an urgent fix for 695 goes
`hotfix/*` → `staging` and is deployed as staging.

## Backend changes

The API services on 695 (`/var/www/prod/*`) ship compiled `dist/` with no source beside
them, so they are changed by patch scripts kept in `server/services-104/`. They follow the
same road as any other change:

- the script goes through a pull request (it reports by default and changes things only
  with `--apply`, backs up what it touches, checks the result parses, prints its back-out);
- it is applied on 695 by root, and the pull request says when and names the back-out line;
- **a patched `dist/` does not survive a rebuild or a host move** — the script in the
  repository is the record; re-run it after either.

## Where the record is

| | |
|---|---|
| Which commit is live | `https://695.mycountrymobile.com/version.json` |
| Every deploy, rollback and refusal | `/var/log/695-web-deploys.log` on the server |
| The same, on GitHub | tags `deploy/staging/<UTC time>` |
| The builds themselves | `/var/lib/695-web-deploy/staging/releases/<commit>/` |
| The log of the last build | `/var/lib/695-web-deploy/staging/last-build.log` |

## One-time setup

1. **Branch protection** (repository admin, on a machine with `gh`):
   `bash scripts/github/apply-branch-protection.sh` to preview, `--apply` to set. Then make
   `develop` the default branch. A private repository on GitHub's free plan cannot have
   branch protection; the pre-push hook and `promotion-guard` are then the only guards.
2. **Let the release script read CI results** (optional, recommended): put a fine-grained
   token with read-only *Checks* access to this repository in
   `/etc/695-web-deploy/github-token` (mode 600), then set `REQUIRE_CI=1` in
   `ops/deploy/staging.conf`. Until then the script prints "CI was NOT verified" and logs
   `ci=unverified`.
3. **Fix this checkout's remote.** `origin` is an `https://` URL with no credentials, so
   `git fetch` fails. The working route is the deploy key:
   `git remote set-url origin git@github-695:bideptart/695.git`.
4. **Stop building in the checkout.** nginx serves `/home/695-web/dist`, the build folder
   inside the checkout. `npm run build` there empties the live site while it runs.
   `deploy-release.sh` builds elsewhere and publishes into it.

## Where the source came from

The build that was live on 695 on 1 Oct 2026 (`index-Dq52RuZ1.js`) had been built from
`/home/695-web-unified`, a directory with no git history; no branch here could rebuild it.
That source was imported on 1 Oct 2026 (commit "Import the source of the build that is
live on 695"). A clean build of the import was compared with the live bundle file by file:
the same 573 assets, every script chunk identical in content. The one real difference is
the main stylesheet, which is about 67 KB smaller: Tailwind scans the whole project
directory, and the old directory also held other projects whose classes ended up in the
live CSS. None of the 805 classes that dropped out is referenced by the application's code.

From then on **this repository is the only source of the site**. `/home/695-web-unified`
is not built from again.

The first deploy from `staging` therefore changes three things for a visitor, and
[TESTING-695.md](TESTING-695.md) checks each: the smaller stylesheet (H8), the pricing
page's AI band getting its styles back (H9), and `/version.json` appearing (A4).

## Known gaps

- Lint is report-only in CI (88 findings measured 18 Sep 2026; six are real).
- CI runs the core regression gate (`scripts/test-core-regressions.mjs`). The standalone
  suites under `tests/` that it does not list, and the Playwright journeys under `e2e/`,
  are not yet part of the gate.
- 695 has one backend. Staging is a frontend environment in front of that one API and
  database, so anything that writes — payments, number purchases — is real.
- Third-party GitHub Actions are pinned by tag, not by commit hash.
- `scripts/deploy-frontend.sh` and `scripts/with-deploy-lock.sh` were written for another
  deployment (they target `/home/mycountrymobile-web/dist`, which does not exist on this
  host). They are superseded here by `deploy-release.sh`.
