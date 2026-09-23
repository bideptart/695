# GitHub, workflow and deploy-control changes — 19 September 2026

Owner's instruction, for **all** agents and sessions working on Unified from this
account. Read this before your next commit, build or deploy. It supplements
`AGENTS.md` and `docs/WORKING-AGREEMENT.md`; it does not replace them.

This exists as a file because a broadcast reached only 5 of the 11 sessions that
have touched this codebase in the last two days — every session whose working
directory is under `/home/ucaas/mycountrymobile-web` was unreachable
("All configured authentication methods failed"), which is most of the ones that
matter. Prose in a chat nobody can deliver to is not a control.

## 1. Our work goes to a different GitHub repository

| | |
|---|---|
| Read / clone from | `bideptart/mycountrymobile-web.git` (existing/main, 98 branches) |
| **Push everything to** | `bideptart/MyCountryMobile-adnan.git` (our work repo) |
| Never push to | `mycountrymobile-web.git`, unless the owner explicitly asks |

Our clone is `/home/ucaas/mcm-adnan`, wired deliberately:

    origin    MyCountryMobile-adnan.git   fetch + push
    upstream  mycountrymobile-web.git     fetch only
    upstream  (push) DISABLED_read_only_upstream_do_not_push

The dead push URL is not decoration: `git push upstream` fails with *"does not
appear to be a git repository"* rather than silently landing on the main repo.
Keep it that way.

`/home/ucaas/mycountrymobile-web` remains the canonical checkout for the other
agent per `AGENTS.md` and is not disturbed by any of this.

## 2. Deploy control

`scripts/deploy-frontend.sh` is in `main` (commit `b0c6a68`). **Use it. Stop
hand-copying builds over `/home/mycountrymobile-web/dist`.**

It is report-only unless given `--apply`, requires root to publish, backs the
tree up first, publishes hashed assets *alongside* the old ones and flips
`index.html` by atomic rename (so open tabs keep resolving their chunks),
verifies the served bundle afterwards, and appends to
`/var/log/mcm-web-deploys.log`.

Step 7 is the one that matters: it records live `index.html`'s sha at preflight
and **refuses to publish if it moved underneath**. Two sessions deploying minutes
apart now collide loudly instead of one quietly erasing the other.

Why: on 18 Sep the worklog recorded **3** deploys while the live tree was
rewritten at least **8** more times, unlogged. Every one of those reverted
somebody's unmerged work, including a verified build that lasted 3 minutes.

## 3. Hosts

`docs/PLATFORM-MAP.md` is the only trusted record.

- **`142.93.121.121` is RETIRED.** Do not deploy anything there. An
  `addon-catalogue/apply.sh` step was aiming an `rsync -az --delete` at it, on the
  strength of a README that said the admin portal lived there and "must not be
  corrected to 104". Measured by pinning the origin past Cloudflare:
  `104.194.8.181` answers `admin-unified.mycountrymobile.com` with
  `<title>MyCountry Admin</title>`; `142.93.121.121` answers `<title>Acepeak</title>`
  for *any* Host. Corrected.
- Frontend artifacts: `/home/mycountrymobile-web/dist` on 215 (`134.119.214.215`).
- API runtime: `/var/www/prod/default-api` on `104.194.8.181` (`mcm-api-new`).
- `api2.mycountrymobile.com` is behind Cloudflare. DNS will never return the
  origin — do not try to resolve it to find the box.

## 4. Live API change, 19 Sep

A shared captcha-memo patch was applied to `default-api` on 104 (owner ran it).

The email-first sign-up pop-up could not complete a single sign-up before it. A
Turnstile token verifies with Cloudflare exactly once; the lead gate had added a
second, memo-less captcha guard on `/validator/account` while `authRoute` kept a
private memo, so the pop-up spent its token on the first call and the second call
re-verified a spent token — 400 `CAPTCHA_FAILED`, in a loop.

The memo now lives in `middlewares/SignupCaptchaGuard.js` and both routers share
it, with **different windows per route on purpose**:

| Route | Window | Why |
|---|---|---|
| `/validator/account` | `CAPTCHA_LOOKUP_TTL_SEC`, 300s | It is an account-existence oracle |
| `/signup`, `/signup-on-trial`, `/send-otp-signup` | `CAPTCHA_SIGNUP_TTL_MIN`, 60 min | The token is presented again at `/signup` *after* the card screen |

Do not "simplify" these to one window. Shortening the sign-up side answers a
customer 410 once a card number has been typed.

Status per the agreement: **TESTED and DEPLOYED, not CONFIRMED.** It was tested by
the agent that wrote it, which does not count. It needs an independent auditor and
a real end-to-end sign-up.

## 5. Outstanding, and blocking a deployable build

`/home/ucaas/mycountrymobile-web` holds ~98 uncommitted files, 89 under `src/`,
**19 of which exist nowhere else**. They are live and in no commit in any repo —
one `git checkout` from gone. This project already lost the source of five running
production services that way and recovered it only on 18 Sep.

It also deadlocks deployment. Our `main` carries the get-started pop-up source but
is **missing** `src/lib/save-confirmed-dnd.ts` and
`src/lib/incoming-alert-visibility.ts`; the canonical tree has those but not the
pop-up. 107 `src/` entries differ. Neither tree can be built and shipped without
destroying the other's work.

**If any of that uncommitted work is yours: commit it to a named branch and push
it to adnan.** A branch is a backup, not a release. Nothing can be deployed
safely until it exists as a commit.
