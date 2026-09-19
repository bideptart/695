# AI central-command verification consumer

This localhost-only service closes the final deferred propagation target for
central user profiles, company profiles, and office transcription/AI policy.

It does not copy editable names or policy values. Before accepting an event it:

- verifies the dispatcher's HMAC signature and `ai` consumer header;
- validates tenant, aggregate, event and monotonic version contracts;
- reads the authoritative SQL owner and rejects an event if the owner is behind
  or disagrees at the same version;
- stores only a version/integrity receipt; and
- refuses to start unless live call and voicemail transcription controllers
  still contain their central hierarchy readers.

The service binds to `127.0.0.1:3035`. `configure-production.js` is dry-run by
default and registers the same generated secret with identity, company-profile
and office-policy dispatchers only when called with `--apply`.

## Production rollout — 18 September 2026

- `ai-central-consumer` is online in PM2 with zero restarts and is saved for
  reboot recovery.
- Its health endpoint confirms both live AI runtime contracts:
  call transcription uses the central hierarchy and voicemail transcription
  uses central office policy.
- Identity backfill: 150/150 delivery rows published, zero pending/failed.
  Two historical deleted users are recorded as valid `deleted` receipts; they
  are not resolvable by live AI paths.
- Company profile: 1/1 published, zero pending/failed.
- There were no historical office-policy events; the office dispatcher has a
  fresh AI heartbeat and future transcription/monitoring events are required.
- The live propagation dashboard service reports AI connected for identity,
  company and office events, zero pending/failed/coverage gaps for the sampled
  tenant, and no deferred systems.
- Tests: 19 passed; all service files passed syntax checks.

Configuration backups:

- `/etc/unified/identity-outbox.env.bak-before-ai-20260918134737`
- `/etc/unified/company-profile-outbox.env.bak-before-ai-20260918134737`
- `/etc/unified/office-policy-outbox.env.bak-before-ai-20260918134737`

The prior consumer server/logic are backed up beside their live files with the
suffix `.bak-before-deleted-replay-20260918`. Exact deployed hashes are listed
in `SHA256SUMS`.
