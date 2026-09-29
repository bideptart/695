# tenant-api — five files copied read-only from 181, 23 Sep 2026

These are **snapshots**, not source. They were fetched with `cat` over SSH from
`/var/www/prod/tenant-api/dist/...` on `104.194.8.181` and are saved here so
they cannot be lost if 181 is lost. Before trusting any of them, re-fetch and
compare by md5 — they may have moved since.

## Why this backup exists

`tenant-api`'s own `DO-NOT-REBUILD.txt.done-20260918-045632` already says
`dist/` on 181 carries fixes that the `src/` tree (both on 181 and in
`/home/ucaas/UCAAS/mcm-repos/tenant-api` on 215) does not have. Two of these
five files are not reconciled anywhere at all — not in `dist`'s own `src/`
folder, not in the 215 checkout, not in any branch on GitHub. Until this
backup, the only copy of them existed on the one machine everything else runs
on too.

## What each file is

| File | What it is | In git anywhere before this backup? |
|---|---|---|
| `tenantVoicemailScope.js` | New. A caller's voicemail reach, resolved from `ring_groups` department membership. Narrows the voicemail list query and the per-row delete check to mailboxes the caller may hear. | **No** |
| `tenantRecordingScope.js` | New. The same idea for call recordings, but reach comes from a `queueReach` value carried on `authUser` (queue membership lives in MongoDB, which tenant-api cannot read, so this trusts a header from upstream instead of querying for itself). | **No** |
| `CallListRepository.js` | The compiled call-list repository. Contains the `MCM_VOICEMAIL_SCOPE_V1` and `MCM_RECORDING_SCOPE_V1` hook points that call the two files above, three call sites each. This is `dist` — there is no `.ts` source for these hooks anywhere. | Compiled output only — the corresponding `.ts` in the 215 checkout does **not** contain these hooks |
| `callHistoryFilter.js` | Compiled companion filter file, referenced from the same patch. | Compiled output only |
| `TenantAuthMiddleware.js` | Not part of the patch. Saved for context because `tenantVoicemailScope.js`'s own header comment explains its trust model by naming this file: it takes company/uuid/extension/role straight from request headers, no token check. Worth reading before trusting anything scoped by it. | Unknown — not checked |

## The state of the voicemail-scope patch, checked 23 Sep 2026

- **Not currently enforcing anything.** `VOICEMAIL_SCOPE_ENFORCE` is absent
  from `/var/www/prod/tenant-api/.env` (checked by name only, grep found zero
  matches). Absent means the code's own fallback path runs: log what it would
  have narrowed, change nothing.
- **The running process has never loaded this code.** `pm2` reports the
  `tenant-api` process started 2026-09-22 11:55:43 UTC. The patched files on
  disk are dated 2026-09-22 15:46:55 UTC — **almost four hours later**. Compare
  file time to process start time before assuming any of this is active; right
  now, it is not.
- **Its own referenced test is missing.** The file's header comment says "See
  tests/voicemail-access-test.cjs." That file does not exist anywhere on 181,
  nor anywhere searched on 215, nor in any git history.
- Read the full header comment inside `tenantVoicemailScope.js` before
  changing it — it explains a specific, deliberate design decision (why
  voicemail reach is resolved from the database and not from a trusted header,
  unlike the recording-scope file's `queueReach`) that is easy to undo by
  accident if you don't know it was intentional.

## What this backup is not

This is not a review, and nothing here has been verified against real data,
audited, tested, or switched on. See the developer handover / audit process in
`docs/WORKING-AGREEMENT.md` before either of the two SCOPE files goes from
"on disk" to "enforced."
