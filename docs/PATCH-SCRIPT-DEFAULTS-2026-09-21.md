# What every patch script did when you typed its name — S0-6

**21 September 2026. Status: TESTED. Not confirmed, not merged, not deployed.**
Branch `build/ci-and-browser-tests-20260921`.

No script in this document was executed against any host to produce it. Every
line was read as text. The one thing that WAS run is `bash -n` over all 62, and
the static test in `tests/patch-script-defaults-test.cjs`, which parses them.

---

## The problem, in one line

Stage 0 item S0-6 says *"two deploy scripts in this repo have opposite
defaults"*. Counted properly it is worse than two: **60 of the 62
`backend-patches/**/apply*.sh` applied when you typed their name with no flag,
and 50 of those reach a live host.** Two required `--apply` already.

A correction to my own first commit message on this branch (`da36dcd6`, "S0-6:
every backend patch script dry-runs with no flag"): it says forty-seven applied
and thirteen dry-ran. That is wrong, and the mistake is worth naming because it
is the same mistake the scripts themselves invited. Fourteen scripts *have* a
`--check` flag — but having one and defaulting to it are different things, and
all fourteen applied unless you typed it. The real split is 60 / 2. The code and
the test are right; that sentence in the commit message is not, and it cannot be
corrected in place because the commit is pushed and this project does not
force-push.

## What changed

One shared guard, `backend-patches/patch-guard.sh`, sourced by all 62. Each
script declares one variable on the line above it:

| Declaration | Meaning | With no flag, now |
|---|---|---|
| `MCM_PATCH_DRY='--check'` | the script has its own dry-run flag | the guard supplies `--check` |
| `MCM_PATCH_DRY=''` | it has no dry-run mode | the guard stops before the body |
| `MCM_PATCH_DRY='native'` | it already gates itself on `--apply` | unchanged |

`--apply` is the guard's own flag and is removed before the script body sees it,
except for the two `native` scripts whose own parser is the gate.

**Behaviour with `--apply` is unchanged in all 62.** The guard is inserted
directly after each script's `set -` line — before its first real command, after
nothing but the shebang, comments and `set`. Nothing else in any file moved.

## How to read a "no" from this

- `bash -n` passes on all 62 and on the guard.
- Running the inserter a second time changed 0 of 62, so it is idempotent.
- `tests/patch-guard-test.cjs` drives the guard with synthetic scripts: stop
  without `--apply`, `--check` injected and not doubled, `--apply` stripped,
  positional arguments kept in order, and an undeclared script exiting 2.
- `tests/patch-script-defaults-test.cjs` parses all 62 and fails if applying is
  the default. **Its zero carries a control:** the same function audits
  `tests/fixtures/patch-defaults/known-bad-applies-by-default.sh`, which must be
  flagged, and `known-good-guarded.sh`, which must pass. If the known-bad
  fixture ever stops being flagged the test fails on that, not on the repository.

Both run inside `npm run test:core`, and as their own CI job so a red pull
request says which one it was.

---

## The 62, one row each

"host" means the script contains `ssh`, `scp`, `rsync`, `pm2`, `systemctl` or
`docker` outside a comment. "source tree" means it edits a checkout on the
machine you run it from.

| Script (under `backend-patches/`) | Reaches | With no flag, BEFORE | With no flag, NOW |
|---|---|---|---|
| `addon-catalogue/apply.sh` | host | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `admin-scope/apply.sh` | source tree | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `campaign-api/apply-outbound-dialer.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `campaign-api/apply-queue-settings.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `central-identity/apply-dispatcher.sh` | source tree | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `central-identity/apply.sh` | source tree | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `central-office-policy/apply.sh` | source tree | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `company-self/apply.sh` | source tree | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `company-settings/apply.sh` | host | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `default-api/apply-direct-media-auth.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `default-api/apply-ip-allowlist.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `default-api/apply-leads.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `esl-manager/apply-route-api-url.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `esl-manager/apply.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fax-hardening/apply-failure-email.sh` | host | dry run. It already required `--apply`. | report only, as before |
| `freeswitch/apply-callcenter-load.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `freeswitch/apply-position-announce.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-business-hours.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-call-recording.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-caller-id.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-campaign-context.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-closed-hours-destination.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-company-settings.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-hold-music.sh` | source tree | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-holidays.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-ivr-route.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-ivr-transfers.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-licence-channels.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-line-availability.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-line-hours.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-outbound-recording.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-person-rules.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-position-announce.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-recording-announcement-and-coverage.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-recording-default-off.sh` | source tree | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-site-caller-id.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-transfer-context.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/apply-voicemail-email.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `fs-xml-api/group-routing/apply-group-routing.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `invite-template/apply.sh` | source tree | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `invites/apply-dist-app.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `invites/apply.sh` | source tree | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `notifications-media/apply.sh` | source tree | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `own-plan-visibility/apply.sh` | host | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `people-roles/apply.sh` | source tree | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `permissions/apply.sh` | source tree | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `person-states/fs-xml-api/apply-person-states-switch.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `plan-status-default/apply.sh` | host | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `plans-billing/addons/apply_addons.sh` | host | APPLIED. `--check` existed but you had to type it. | runs its own `--check` |
| `plans-billing/apply.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `plans-billing/apply_guard.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `plans-billing/apply_meter.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `queue-agent-service/apply-disconnected-state.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `queue-agent-service/apply-escalation-settings.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `queue-agent-service/apply-pending-duty.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `queue-agent-service/apply-skill-categories.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `queue-agent-service/apply-talk-last-agent-rating.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `queue-agent-service/apply.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `signup-v2/apply-lead-gate.sh` | host | dry run. It already required `--apply`. | report only, as before |
| `suspend-followups/esl-manager/apply.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `tenant-api/apply.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |
| `trusted-devices-profile/apply.sh` | host | APPLIED. It had no dry-run mode at all. | stops, changes nothing |

---

## The Python patchers — audited, NOT changed, and this is an OPEN item

The shell scripts above are the documented entry points, and they are what S0-6
names. Underneath them are Python patchers, and they were audited the same way:

- **382** `.py` files under `backend-patches/`
- **289** of those are command-line patchers (they read `sys.argv` or use `argparse`)
- **190** of the 289 contain no `--check` or `--dry` string of any kind

**Those 190 still apply when you type their name.** They are not guarded by this
change, and pretending otherwise would be the exact dishonesty this programme
exists to stop. The reason they were left alone is not that they are safe:

> Every one of them is invoked by a shell script as `python3 patch_x.py $DIST`,
> with the target as a bare positional. Requiring `--apply` inside the Python
> would break all 62 call sites at once, and the brief for this lane says the
> behaviour of the scripts must otherwise stay byte-identical. Changing the
> callers and the patchers together is a second, larger change with its own
> testing, and it should be its own item.

The 190, by area:

| Area | Python CLIs with no dry-run flag |
|---|---|
| `backend-patches/fs-xml-api/` | 37 |
| `backend-patches/default-api/` | 26 |
| `backend-patches/queue-agent-service/` | 19 |
| `backend-patches/signup-v2/` | 14 |
| `backend-patches/campaign-api/` | 11 |
| `backend-patches/cdr-ingest/` | 9 |
| `backend-patches/freeswitch/` | 7 |
| `backend-patches/plans-billing/` | 7 |
| `backend-patches/company-settings-enforcement/` | 6 |
| `backend-patches/switch/` | 6 |
| `backend-patches/tenant-api/` | 6 |
| `backend-patches/person-states/` | 5 |
| `backend-patches/suspend-followups/` | 5 |
| `backend-patches/switch-live/` | 5 |
| `backend-patches/voicemail-light/` | 5 |
| `backend-patches/blocked-numbers/` | 4 |
| `backend-patches/call-transcribe/` | 4 |
| `backend-patches/dnd-call-verification/` | 3 |
| `backend-patches/desk-phones/` | 2 |
| the remaining nine areas, one each | 9 |

**What protects them today:** all 62 shell entry points now refuse without
`--apply`, so the ordinary way in is closed. **What does not:** running a Python
patcher directly.

**Suggested next item (OPEN):** give the Python patchers the same treatment — a
shared `patch_guard.py` requiring `--apply`, with the 62 call sites updated in
the same commit, and a static test of the same shape as this one.

---

## What an auditor should retest

1. `node tests/patch-script-defaults-test.cjs` — expect exit 0 and the sentence
   naming 62 scripts and the control.
2. Break it on purpose: delete the two guard lines from any one apply script and
   run it again. Expect exit 1 naming that file. Put them back.
3. `node tests/patch-guard-test.cjs` — expect exit 0 and 11 assertions.
4. Pick any apply script, run it with no arguments **on a machine with no
   access to any host**, and read what it prints. Expect either "DRY RUN" and
   nothing else, or its own `--check` output. Do not run one with `--apply`.
5. Count for yourself: `git ls-files 'backend-patches/**/apply*.sh' | wc -l`
   should be 62, and `git grep -l patch-guard.sh -- 'backend-patches/**/apply*.sh' | wc -l`
   should also be 62.
