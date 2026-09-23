# Part 4 — Testing and quality assurance

**Team profile:** QA automation, 2–3 people
**Starts:** Day 1. Nothing here can start on Day 8 and be useful.
**This part produces the proof every other part is judged by.**

Read `docs/SECURITY-AND-TESTING-CHECKLIST.md` first. The nine ground rules in
section 6 of `docs/LAUNCH-PLAN-2026-10-01.md` apply to every item.

---

## The goal in one sentence

On 1 October, before we deploy, one command tells us whether the twenty things a
customer actually does still work — and after we deploy, a second command tells
us whether they still work on the real website.

---

## What exists today — measured, not assumed

Honest state, from the checklist (18 Sep) re-checked against the repo today:

| Gate | State |
|---|---|
| Core regression — `npm run test:core` → `scripts/test-core-regressions.mjs` | ✅ Exists. 9 pass, 0 fail |
| TypeScript — `tsc -b` | ✅ Passes. **Slow: 3m46s** |
| Lint — `eslint .` | ⚠️ 88 errors, but **82 are a config gap** (test and config files sit outside every tsconfig project, so the parser refuses them). **Only 6 are real rule violations:** `no-empty` ×2, `no-unused-expressions` ×2, `rules-of-hooks` ×1, `no-constant-condition` ×1. Report-only in CI. Board CI-1 |
| Secrets scan in CI | ✅ Exists, clean. Refuses private keys, committed `.env` files, build artifacts and macOS resource forks |
| Unit tests | **81 `*.test.*` files under `src/`**, plus ~100 hand-rolled `.cjs` harnesses under `tests/`. **No single command runs them all** |
| **Browser / end-to-end tests** | ❌ **NONE.** No Playwright, no Cypress, nothing |
| Automatic GitHub checks | ✅ `.github/workflows/ci.yml`, added 18 Sep. There were none before |

**The `tests/` directory is unusual and you must understand it before changing
anything.** It is not a standard test runner. It is roughly 100 pairs of files —
`<feature>.build.cjs` and `<feature>-test.cjs` — that compile a slice of the app
and assert against it. Several carry large assertion counts recorded on the
board: 172 for company/locations, 69 for foundations, 56 for integration health,
25 for holiday attribution, 23 for the deploy lock. **These are real and they
work. Do not replace them with a framework in ten days.** Wrap them.

---

## Items to build

| ID | What is wrong today | What to build | Where | The test that proves it |
|---|---|---|---|---|
| **T1** | No single command runs the test suite | One runner that executes all 81 `src` tests **and** every `tests/*-test.cjs`, reports pass/fail counts, and exits non-zero on any failure | `package.json`, `scripts/` | `npm run test:all` prints a total. Control: deliberately break one assertion → the command **exits non-zero**. This control is the whole point; run it. |
| **T2** | 82 of 88 lint errors are a config gap, hiding the 6 real ones | Add the test and config files to a tsconfig project so the parser accepts them. Fix the 6 real violations. Flip CI's lint step from `continue-on-error` to blocking | `tsconfig*.json`, `.github/workflows/ci.yml` | `npx eslint .` → **0 errors**. Control: the count today is 88. Board row CI-1 closes. |
| **T3** | No browser tests exist at all | **Playwright**, and the first suite is the twenty journeys in the list below. Headless, runnable against a local build **and** against the live site with a flag | new `e2e/` directory | All twenty pass against a local build. Control: point one test at a deliberately wrong URL → it fails rather than silently passing. |
| **T4** | Sign-up is the money path and has a known failure | An end-to-end sign-up test, all the way to a created company. **There is a known failure at the final step from a stale one-use captcha token** — reproduce it first, then it is Part 5's to fix | `e2e/` | The test fails today for the captcha reason, and the failure message names it. After Part 5's fix, it passes. |
| **T5** | We cannot tell whether a deploy worked | A **post-deploy smoke suite**: six checks that run against the real website within two minutes of a deploy — site loads, build SHA matches the tag deployed, sign-in works, an API call returns 200, a test call connects, a recording is retrievable | `e2e/smoke/` | Run it against the live site today and record which checks fail. That is the baseline. |
| **T6** | Nobody knows how to test a phone system by hand | A written manual test script for the things a browser cannot do: a real inbound call to a real number, a desk-phone registration, a queue with two agents, an outbound campaign call, a recording played back, a voicemail left and emailed | `docs/` | Run it end to end on Day 8 and record the result per step, naming the host and the phone number used. |
| **T7** | Load is unknown | A modest load test: 50 concurrent calls and 200 concurrent signed-in users. **We are not trying to find the ceiling**, only to find out whether ten customers break it | — | A recorded number for calls-in-parallel before quality degrades. Measured on 181, named as such. |
| **T8** | The `tsc -b` gate takes 3m46s and will slow every PR | Split types from the fast checks so a pull request gets feedback in under a minute, with the slow gate still blocking merge | `.github/workflows/ci.yml` | Median PR feedback under 60s. Control: the current time, measured on a real PR. |

---

## The twenty journeys (T3)

These are version one. If a journey is not on this list, it is not a launch
blocker.

**Sign-up and money** — 1. Sign up a new company end to end. 2. Add a card.
3. Buy a plan. 4. Buy a phone number. 5. See an invoice.

**Calling** — 6. Sign in and register a softphone. 7. Make an outbound call.
8. Receive an inbound call. 9. Transfer a call. 10. Leave and retrieve a
voicemail. 11. Play back a recording.

**Contact centre** — 12. Create a queue and add an agent. 13. Agent goes on
duty, takes a queue call, wraps up with a disposition. 14. Supervisor sees the
agent's status. 15. Create and run an outbound campaign.

**Administration** — 16. Invite a user and assign a role. 17. Create a location
and set its hours. 18. Build an IVR menu that answers. 19. See a report with
non-zero numbers in it. 20. Change a company setting and prove the switch obeyed
it.

**Journey 20 is the important one** and it is the one that has repeatedly caught
this project out: a setting that saves but nothing acts on. Every feature team
owes one of these.

---

## Must land by Day 4

T1, T3 (at least journeys 1–11), T5. Those three make Day 6 integration
possible.

## Must land by Day 9

T2, T4, T6, T8. T7 if there is time.

---

## What this team must NOT do

- **Do not replace the `tests/*.cjs` harnesses.** They carry hundreds of real
  assertions written by people who understood the features. Wrap them in T1's
  runner and leave them alone.
- **Do not remove an "honesty label" from a screen** because a test now passes.
  Roughly 25 files carry "coming soon" / "not in effect" labels. That labelling
  is deliberate and load-bearing. A label is removed only after an independent
  auditor confirms the behaviour, and in a separate change from the fix.
- Do not mark another team's work confirmed. You provide the evidence; the
  auditor decides.

## What I did not verify

I did not run the test suite for this brief. The 9-pass/0-fail and the 88-error
lint counts are from 18 September and are quoted, not re-measured. The file
counts (81 in `src`, ~100 harnesses in `tests/`) I did count today. Re-run
everything on Day 1 and publish the real baseline — half this brief's value is
in that first honest number.
