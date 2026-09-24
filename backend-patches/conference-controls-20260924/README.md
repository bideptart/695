# Conference owner/domain scope — 24 Sep 2026

**Status: TESTED. Not applied anywhere. Not committed anywhere else either —
see below.**

## What this closes

`codex/multileg-controls-20260922` (author identity `bideptart`, an agent
session, not necessarily the human owner) rewrote esl-manager's conference
member control from a dist-only patch into TypeScript source on 23 Sep, as
`__conferenceMemberControl` / `__isConferenceOwnerUniqueId` in
`CallController.ts`. Good instinct — moving a security-relevant control from
a hand-patched bundle into real source is exactly right. The result dropped
the tenant check.

`__isConferenceOwnerUniqueId(confId, userName)` answers "is this extension
the conference's owner," by string equality against `conference.conferenceOwner`
alone. No domain, no company_uuid. Extension numbers are not globally unique
across tenants — plenty of companies both have a "100." A caller in Company A
whose own extension equals Company B's conference owner's extension passes
this check and can mute, hold, or drop Company B's call.

Same shape as the `removeCallToConf` hole CA-Q6/CA-Q9 closed on 22 Sep, one
layer up: whoever wrote this rewrite did not know the domain check was the
load-bearing part of that fix, because it lived only in a dist patch with no
source trail to learn from. That absence of a paper trail is itself worth
noting — this is the second time in two days a security property got
rebuilt without the check that made it a security property.

## The fix

Mirrors `MonitorController` — esl-manager's own, already-live, already-proven
implementation of exactly this problem (see the platform's monitor/whisper/
barge capability, confirmed live 24 Sep). Don't trust local state for the
tenant boundary; re-verify the TARGET member's domain live, off the channel
itself, via `uuid_getvar ... sip_h_X-Domain`, and refuse on any mismatch or
unresolved value. `data.domain` (the REQUESTER's domain) is already trustworthy
here — socket-api has stamped it from the verified token since 22 Sep
(`backend-patches/conference-controls/patch_socket_api_conf_member_controls.py`).
This patch is the missing half that actually reads it.

## Files

- `patch_conference_owner_domain_scope.py` — dry-run by default, anchor-count
  guarded, backup + rollback on `--apply`. `--print-snippet` prints exactly
  what gets inserted, for the test to load verbatim.
- `test_conference_owner_domain_scope.cjs` — 7 cases against the snippet
  itself, not a copy: same domain (proceeds, case-insensitive), cross-tenant
  (refused — the actual hole), unresolved/`_undef_`/`-ERR`/empty member
  domain (all refused, fails closed), no domain on the request at all
  (refused before any ESL round-trip). All 7 pass.

Verified dry-run against the real live file on 181
(`/opt/esl-manager/src/controllers/CallController.ts`, read-only): anchor
matches exactly once. Applied to a local copy only, diff inspected, brace/paren
count balanced before/after. **Nothing on 181 was written by producing this
patch.**

## Where this needs to land, and why it's not applied

This is a **source** patch, deliberately, per the working agreement's push-early
rule and the day's own lesson: a dist-only fix gets silently dropped by the
next legitimate rebuild, which is exactly what happened to CA-Q6/CA-Q9's gate
on 23 Sep. But `/opt/esl-manager` is a git repo (baseline `6dfd956`) and
confstate's own rewrite has **never been committed there, or anywhere else** —
checked the local Bitbucket clone on 215
(`/home/ucaas/UCAAS/mcm-repos/esl-manager`, branch `feat/progressive-dialer`,
no confstate branch exists), checked `/opt/esl-manager`'s own local git (shows
confstate's edit as an uncommitted modification against baseline), and checked
the `mycountrymobile-web` GitHub repo (holds only a patch-record doc under
`backend-patches/conference-controls-20260923/`, not the actual source).

So: **whoever commits confstate's rewrite should carry this diff in the same
commit**, not apply it as a separate follow-up — a plain checkout of their
source without this patch reopens the hole the same way the rebuild did the
first time. Do not deploy either piece alone.
