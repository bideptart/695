# Handover — Section 8 phase one, 21 September 2026

> ## Audit round one, 21 Sep — read this first
> The independent auditor ran the patches against the real data on 181 and
> **refuted four of them**. Every finding was right, and none could have been
> found by the syntax checks I had relied on. What changed as a result:
>
> | | What the audit found | What was done |
> |---|---|---|
> | **D18** | `zoneForNumber` returns an object; passing it to `moment.tz` threw on every US number, so the cap silently never applied | Reads `.tz`. Phone keys normalised (10 digits -> +1). One ledger row with a TTL, not three for ever |
> | **D19** | The lookup matched a strict `company_uuid`; on 181 only 6 of 799 dispositions carry one. And upsert blanked a stored outcome when a client sent none | Resolves by the `_id` the dialpad sends, in the picker's three-way scope. `outcome` written only when sent |
> | **D14** | Clock ties: nine picks gave 7/1/1 | A counter, not the clock: 3/3/3 |
> | **D10** | The licence fallback can never fire - `companies` is empty in every Mongo DB on 181, and the engine has no MySQL | Company figure if set, else a platform default of 50. "Licences x 3" is withdrawn |
> | **Wizard** | `min(1)` + `required` refused every edit: all 117 campaigns on 181 store 0 or nothing. D12 likewise refused all 23 predictive campaigns | A legacy 0 loads as the default. D12 binds new campaigns only |
> | **D16** | My default-api branch was 33 routes behind production and its commit swept in another agent's edits. Three of the four routes were already live - I had read a `.bak` file | Branch deleted. One dist patch for the one missing route, proven on copies of the deployed files |
> | **D2** | A bare 10-digit number slipped past a STOP | Ten digits means +1. Tested |
>
> A `behaviour_test.py` now **runs** the inserted code - 18 checks - beside the
> harness. **Everything is back to CLAIMED pending re-audit. Nothing is deployed.**
>
> **Open decisions the audit raised, which are not mine to make:** whether
> `/sms/send-otp` and the two notification routes are exempt from the opt-out
> list; and that an opt-out is per (our number, their number) pair, so STOP to
> one of a company's numbers does not stop its others.

**Builder:** Claude. **Status of everything below: CLAIMED or TESTED, never
CONFIRMED.** That word belongs to the auditor, from the real system and a real
call. Every host named. No live system was changed.

Read with `docs/SECTION-08-DEVELOPER-SPEC-2026-09-21.md` (the items and their
tests) and `backend-patches/campaign-api/section8/README.md` (the patches).

---

## Where the work is

| Repository | Branch | Head | What |
|---|---|---|---|
| `bideptart/mycountrymobile-web` (GitHub) | `feat/section8-phase1-frontend` | see §4 | Frontend items, the four campaign-api patches, this handover |
| `bideptart/mycountrymobile-web` (GitHub) | `rescue/campaign-api-20260921` | `077082b1` | Full git bundles of campaign-api, sms-api and default-api, plus the 124 live modules recovered from the deployed bundle |
| `215:/home/ucaas/UCAAS/mcm-repos/sms-api` | `compliance/sms-stop-start-help-20260920` | `22db095` | STOP / START / HELP: the rescue commit plus two review commits. **Bitbucket refuses this machine's key** — the branch is on GitHub only as a bundle |
| `215:/home/ucaas/UCAAS/mcm-repos/default-api` | `feat/section8-report-gateway` | `f462031` | The four report gateway routes. Same Bitbucket problem; bundled to GitHub |
| `215:/home/ucaas/UCAAS/mcm-repos/campaign-api` | `rescue/campaign-api-worktree-20260921` | `c31a718` | The 24 uncommitted files, committed untouched |

---

## 1 · Blockers

### D1 · Recover the dialler source — DONE as far as this machine allows, with one thing only the owner can do

**Done.**
- The 24 uncommitted files committed as `c31a718`, untouched.
- A full `git bundle --all` of campaign-api (36 refs, verified) is on GitHub. So are bundles of sms-api and default-api. **Every branch that reached no remote now has an off-box copy.**
- The 124 modules of the **running** bundle recovered and committed (`backend-patches/campaign-api/rescue-20260921/live-src-20260921/`). Development-mode webpack kept the code verbatim, comments included. It is transpiled JavaScript, not TypeScript.

**Found, and it changes the plan.** The TypeScript mirror is not nine days behind — it is a different, older codebase. Against the closest branch (`fix/dialer-work-order`, 14 Sep), **93 modules differ and 31 exist only in production.**

**Correction, same day.** I first wrote that the real source "almost certainly" sat in `/root/mcm-worktrees/campaign-api-dwo`. **It does not exist.** The owner ran the command as root on 215 and it is not there; it is not on 181 either; and `git worktree list` marks that path and all thirteen other root worktrees *prunable — points to a non-existent location*. They were deleted. What is on 181 instead is `/root/patches-staged/` and `/tmp/mcm-disposition-reads/`: production is a build **plus a pile of dist patches**, which is why it matches no branch.

**So the 124 recovered modules are the only complete record of what runs**, and an anchored dist patch is not a workaround here — it is how this service has actually been shipped. Rebuilding a true TypeScript source from the recovered modules is a real project and belongs in its own brief.

**Test.** `git ls-remote` shows the rescue branches at the SHAs above. Control: the five feature names (`retry_ladder`, `retry_by_outcome`, `agentOwnedRecords`, `declineDispositions`, `preview_timeout_action`) are found in the recovered live modules (4/4/5/4/3 files); an invented name is not.

### D2 · Messaging STOP / START / HELP — TESTED (unit), not shippable until a real handset says so

**Reviewed the four rescued files. Two defects found and fixed:**
1. **Numbers were not normalised.** The webhooks store `+1555…`; the send path passes whatever the caller typed. A STOP recorded with a plus would never have blocked a send without one — a silent miss of exactly the violation the code exists to prevent. Both sides now normalise to `+digits`. (`cd31371`)
2. **The confirmation reply was discarded.** Both inbound paths recorded the keyword and threw away the reply that `handleInboundKeyword` returned. The customer heard nothing. `sendKeywordReply` now sends it from the number they texted, straight to the provider, deliberately bypassing the send guard that would otherwise refuse them. (`22db095`)

**Tests:** ten, no database — `node --experimental-strip-types --test src/helpers/optout.test.ts`. STOP blocks the next send with two controls; START keeps the row; HELP touches nothing; a lookup failure fails **closed**; a recording failure still returns the reply owed.

**Owed.** A real STOP from a real handset to a number the owner names, then D3.

---

## 2 · The proving pass — what a read could answer, answered

| | Question | Answer, with the read |
|---|---|---|
| **D6** | Are campaign calls billed? | **Yes.** A real campaign CDR on 181 (`0029b08a…`) carries `sip_h_X-Billable=Y` and `X-Billing-Owner-UUID`. Control: an ordinary outbound CDR carries the same. The A-leg is originated by esl-manager, which sets them. **No build needed.** |
| — | What does `campaign-amd.lua` do about beeps and fax? | Beep detection exists as an opt-in "improved" mode (`answering_detection_machine.mode`), using `mod_avmd` with a tone-detector fallback and a 12 s beep wait. **Fax tones are not handled.** Phase two if wanted. |
| — | What does `filterCriteria` do? | **Nothing.** Seven SMART groups are seeded on the model; no repository, controller or service reads the field. It is a data shape with no consumer. |
| — | What does a consent record store, and can it be produced? | `status`, `date`, `source` on the contact and on the campaign copy. **The leads list already shows all three** in a Consent column. The only gap is append-only history (D22, phase two). |
| **D14** | — | Correction to my own spec: **local presence by area code already existed** — the engine preferred the pool number sharing the lead's area code and fell back to random. Only the fallback was random. |
| **D15** | — | Correction: the `running-campaign-outer` folder is **live** — the layout imports all five files. The dead twin was the `/running-campaign` route and its 1,290-line page, which nothing linked to. That is what was removed. |

**Still owed, and only a real call can answer:** D4 (does the ACD route campaign calls by skill), D5 (listen / whisper / join a campaign call), D7 (the agent's controls on a campaign leg), D8 (recording lands and plays), D9 (the one-agent collision). Tests are written in the spec.

---

## 3 · What was built

### Frontend — branch `feat/section8-phase1-frontend`

| Item | What | Test (from the spec) |
|---|---|---|
| **D10** | The wizard no longer offers a line ceiling of 0. Required, minimum 1, default 20. Summary and review copy stop saying "no ceiling" | Try to save a campaign with 0 lines: refused. Control: 20 saves |
| **D11** | Billing summary states how many incoming calls the plan allows at once (licences + 1, capped 500 — the switch's rule) | A company with 5 licences reads 6. Control: 1 licence reads 2 |
| **D12** | A predictive campaign cannot be saved without the no-agent-available message | Save predictive with no message: refused with a plain reason. Control: the same campaign in preview saves |
| **D13** | The compliance page says what the abandon rate is a share OF — on screen, in the column heading, in the CSV name — and offers the "all calls" basis. The over-cap flag only speaks on the answered basis | The same campaign shows two labelled percentages under the two bases. Control: the default reproduces today's number |
| **D15** | `/running-campaign` route, prefetch entry and page removed | Build green; every campaign journey still works. Control: the live console's name is still found |
| **D17** | Wrap-up time on the agent's "today so far" cell, beside talk time | Appears for a real agent on a real campaign call. Control: an agent with no calls shows 0:00 |
| **D19 (UI)** | The disposition editor has two choices: *Finish with this person* and *Add to the do-not-call list*. Both off by default; older dispositions read as off | Tick one, save, reopen: it is still ticked |

**Gates:** core regression gate green; forced typecheck green, three times.

### campaign-api — four dist patches, `backend-patches/campaign-api/section8/`

All four proven together on a copy of the live bundle (md5 `27bb810a…`, identical to 181): anchors found once, idempotent, 124 modules re-parsed.

| Item | What | Test |
|---|---|---|
| **D14** | Rotation worn least-recently-used; area-code preference kept | A pool of three over nine calls uses each three times. Control: a pool of one uses it nine times |
| **D10** | Every campaign clamped at read time to the company ceiling: `company_queue_settings.campaign_max_lines`, else licences × 3 (cap 500), else no clamp. Fails open | Company ceiling 2, campaign 50, ten free agents: at most 2 open, board reads *At the line limit*. Control: ceiling 20 opens more |
| **D18** | A cap on calls to a **person** across campaigns. **OFF until** `cross_campaign_attempt_cap` is set on the company's `company_queue_settings` row. Window in the contact's own timezone. Ledger `contact_attempts` in the main DB. Skipped leads are named on the board with reason `ATTEMPT_CAP`. Fails open | One lead group, two campaigns, cap 2: A calls twice, B does not dial it and the reason names the cap. Control: a different number in the group IS dialled by B |
| **D19** | `outcome.endsLead` / `outcome.addsToDnc` on the disposition, accepted by the validation, written by upsert, and acted on when saved against a call: every campaign row for the number goes COMPLETED; the number goes on the do-not-call list (409 = already there, fine) | A disposition with addsToDnc chosen on a live call: the number is on the list within seconds and is not dialled again. Control: a disposition with both off leaves the lead in the retry ladder |

### default-api — branch `feat/section8-report-gateway` (`f462031`)

| Item | What | Test |
|---|---|---|
| **D16** | Four gateway routes campaign-api already served and nothing exposed: `call-script/answers-report`, `disposition/general-summary`, `disposition/general-single-summary`, `notes-disposition/summary`. Same auth and error shape as their siblings | The script-answers and disposition-logs screens return rows for a campaign that has run. Control: an invented report name still 404s |

**Not touched, on purpose:** the 155 other modified files in that working tree belong to somebody else and are not in the commit.

---

## 4 · What the developer does next

1. **Do not look for a newer source tree — there is none** (§1). The patches are the path.
2. **sms-api:** build from `compliance/sms-stop-start-help-20260920` at `22db095`, all four files together. Then the real STOP test.
3. **default-api:** build from `feat/section8-report-gateway`; the change is two files.
4. **campaign-api:** the four patches, in the README's order, with the harness first. The owner approves; you deploy; prove the process is newer than the file and the four marks are present.
5. **Frontend:** `feat/section8-phase1-frontend`, normal build.
6. **Set the company figures** that make two of the patches do anything: `campaign_max_lines` (optional — licences × 3 applies without it) and `cross_campaign_attempt_cap` + `cross_campaign_attempt_window` (nothing changes until set). Both live on `company_queue_settings` in the main DB, which the gateway already mirrors; a settings screen for them is phase two.
7. **Then the proving pass** — D4, D5, D7, D8, D9 — on the numbers the owner names.

## 5 · What only the owner can do

- Name the test numbers, in writing.
- Approve each deploy, one at a time.
- The letter to DIDWW about attestation.

## 6 · Not done, and why

- **D12 on the API side.** The wizard enforces the message; the campaign-api Joi validation does not know about greetings at all, so a direct API call could still save a predictive campaign without one. Phase two.
- **D18/D19 settings screens.** The mechanisms are live once patched; the company figures are set in the database until a screen exists.
- **The five real-call checks.** Every claim above is code and a bundle copy, not a call.
- **A true TypeScript source for campaign-api.** It no longer exists anywhere; see §1.

---

## 7 · Where things stand after the deploy (21 Sep, written 11:45 UTC)

**On 181 now** (applied by the owner about 11:04 UTC, from the audited bytes; rows in `docs/RELEASE-LOG.md`):

| Item | Status |
|---|---|
| D14 rotation · D18 attempt cap (off until set) · D19 dispositions that act | **DEPLOYED** — not live-verified; needs real campaign calls |
| D16 `notes-disposition/summary` gateway route | **LIVE VERIFIED (route)** — 401, was 404; controls 401 and 404, read through the public API from 215 |

**Not on 181:** D10 line ceiling, the settings-persistence patch, the website changes, the SMS opt-out.

**Branches.**
- `build/section-08-on-live-20260921` — the website changes re-applied on `a1c42fa`, the commit production serves. The first Section 8 branch was 125 commits away from live; publishing it would have reverted Section 7. **Audit round three on this branch was cut short by a usage limit and must be re-run before it is published.**
- `feat/section8-phase2-settings` (on top of the above) — a *Campaign limits* card on Company › Campaign timers (line ceiling; calls to one person across campaigns per day/week/month), `patch_company_campaign_limits.py` so the dialler **stores** what that card saves (it silently dropped every key but one), and D11's second half: both campaign boards read "3 up of 40 lines" once the ceiling patch is live. CLAIMED; unaudited.

**Order for the next dialler deploy, once audited:** `patch_company_line_ceiling.py` (now three anchors; default 200), then `patch_company_campaign_limits.py`. Both were proven on a copy carrying the three deployed patches first, which is how they would land.

**Two more corrections to the spec, found by looking before building:**
- **D17 was mostly already there.** The campaign summary's Preview tab already reports wrap-up per agent, per campaign, for today / 7 / 30 days, with handle time including wrap-up. What was missing was the company-wide "today" line, now added. Still absent: the distribution, and wrap-ups that never ended shown separately.
- **Three of D16's four routes were already live.**

**A standing fact about this session:** its safety gate refuses anything that looks like a production deploy from the builder — including, at times, read-only checks on 181. Deploy commands are handed to the owner, who runs them as root from 215, and the builder verifies what it is allowed to read.
