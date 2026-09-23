# Deploy handover — Section 7 in-call UI — 21 September 2026 (third and current version)

**For:** whoever publishes, as root. **From:** Claude, who built it and does not publish.
**Status:** TESTED. Not CONFIRMED, not DEPLOYED, not LIVE VERIFIED. The owner approved a deploy to the
staging site on 21 September so they can see it.

---

## 1. Deploy THIS branch — and none of the others

| | |
|---|---|
| **Deploy** | **`build/section-07-incall-on-live-20260921`** — code tip `83154196` |
| Do **not** deploy | `build/section-07-incall-on-main-20260921` — it lacks the 08:16 live work (see §2) |
| Do **not** deploy | `build/section-07-incall-20260921` — it lacks `main` |
| Do **not** publish | `/home/ucaas/sec07-push/dist.BROKEN-no-env` — built without the env file, empty API address |
| Do **not** publish | `/home/ucaas/sec07-push/dist.DO-NOT-PUBLISH-lacks-the-0816-live-work` — a good build of the wrong branch |

## 2. Why the branch changed twice today — read this, it affects every deploy

**The deploy log is not the truth about what is live.** Measured 21 September, ~10:03 UTC, from 215:

| | Entry bundle | When |
|---|---|---|
| Last line of `/var/log/mcm-web-deploys.log` | `index-DFC29hDJ.js` (commit `d744ef08`) | 06:04:51Z |
| What `https://unified.mycountrymobile.com` actually serves | **`index-BbcejTcG.js`** | `index.html` Last-Modified **08:16:05 GMT** |

Somebody published at **08:16 UTC outside `scripts/deploy-frontend.sh`**, from the side-branch lineage,
so nothing was logged — and old pricing came back with it. Another session has since reconstructed the
truth on `fix/live-merge-profile-fields-20260921`: `8b9d2fa8` snapshots the 08:16 source, `f9908c4a`
merges the logged 06:04 deploy into it, `d3ddf69d` restores `main`'s pricing.

**Deploy step 4c cannot see this.** It reads the last *logged* commit. My earlier on-main branch contained
`d744ef08`, so 4c would have **passed** it — and the publish would have stripped the 08:16 work off the
site. The branch in §1 is built on the live-merge branch instead, and contains all of:

`ce734c30` main · `d744ef08` the logged 06:04 deploy · `8b9d2fa8` the 08:16 live snapshot ·
`d3ddf69d` the live-merge tip · `45d58257` the in-call work — byte-identical to the tested code.

**The live-merge branch belongs to another session.** If it has moved past `d3ddf69d` by the time you
publish, merge it in again first. Two sessions publishing different things is how 08:16 happened.

## 3. What you are deploying

Frontend only — **nothing touches the switch, the APIs or the database.** On `/phone` and in the overlay
dialler's Add Call: a six-control bar that never moves; a transfer picker that reaches departments and
contact centres and checks the company's transfer rules; a roster of everyone on a merged call with a
Drop each; and an add-a-person screen with a visible keypad, contact matching by number, Ask first, and
an automatic join once the person answers.

## 4. Gates — on `83154196`, exit codes read directly, never through a pipe

| Gate | Result |
|---|---|
| `npx tsc -b --force` | exit 0 |
| `npm run test:core` | exit 0 |
| `npx eslint` on every changed file | exit 0 |
| Production build | **yours to run, as root — §5.** My plain `npm run build` as `ucaas` exits 0 with an **empty API address** (vite reads `/etc/mycountrymobile-web`, unreadable without the `mcmbuild` group in the shell). The deploy script's step 2 catches that; a search of the bundle for new text does not |

**What the gates do not prove:** that any of it works on a call.

## 5. Publishing — three steps, IN ORDER, each one finished before the next starts

On 21 September steps 2 and 3 were run while step 1 was still in its test stage, so both stopped at
"no dist/index.html". The script protected the site. **Wait for step 1 to print vite's "built in …" line.**

```bash
sudo -i bash -c 'cd /home/ucaas/sec07-push && git status -sb | head -1 && npm run build'
```
The first line it prints must name `build/section-07-incall-on-live-20260921`.

```bash
cd /home/ucaas/sec07-push && bash scripts/with-deploy-lock.sh --status && bash scripts/deploy-frontend.sh
```
Report only — changes nothing. **Step 2 must find all four backend origins. Step 4c must say
`yes - d744ef08 is in this build's history`.** Anything else: stop, and tell me what it printed.

```bash
cd /home/ucaas/sec07-push && bash scripts/with-deploy-lock.sh -- sudo bash scripts/deploy-frontend.sh --apply
```
Under the lock, never the bare script: four bundles went live in two hours on 18 September from unlocked
runs. The script backs the live tree up first and **prints the exact rollback command on its last line —
read it before you need it.**

Afterwards the log's last line will finally match what is live again. **Version:** MINOR, `1.3.4 → 1.4.0`,
no database change. Tag only after the deploy is verified (`docs/RELEASE-PROCEDURE.md` §3), and add the
row to `docs/RELEASE-LOG.md`.

## 6. Proving it on the phone — each with its control

Use the test number the owner names. Real calls cost real money.

| # | Do this | Pass | Control |
|---|---|---|---|
| 1 | Be on a call on `/phone` | Six controls — Mute, Hold, Transfer, Add, Keypad, More — none moves or vanishes through Add, a second call, or a merge | Before: eleven tiles that rearranged |
| 2 | **Transfer**, type a department's name | Departments and contact centres appear, labelled by kind | Transfer to a person still works |
| 3 | **Add**, key in an internal extension, **Add to call** | It rings; once answered, within ~10 s all three hear each other and the roster shows three | The old **Merge** route still works by hand |
| 4 | Repeat 3, but reject the call | "did not join"; the original call untouched | — |
| 5 | **Drop** the third person | Gone from the audio and the roster | Count goes 3 → 2 |
| 6 | Key in a saved contact's number | Their name appears under the digits | An unknown number shows no name |
| 7 | On any other page, the overlay's **Add Call** | The same screen as `/phone` | Before: the old "Add User to Call" list |

**Test 3 carries the risk** — it depends on timing between the answer and the switch reporting its call
ids. If it fails it is designed to leave **both calls up** and say so. It never hangs up for you.

## 7. Known and deliberate

Per-person mute and hold are greyed with a reason — no backend event exists (V14). Adding a queue to a
call is not offered while the five-person limit is browser-only (V14). The switch-side transfer gate is
not built (V13). The overlay's own control bar is unchanged except that Add opens the new screen.

## 8. If something is wrong after publishing

Roll back with the command the script printed. Then tell me the screen, the test number in §6, anything
in the browser console, **and the host** — I will not guess.
