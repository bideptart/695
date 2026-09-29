# Phone systems gap analysis — resumed, part 2 — 104.131.68.96

Continues `PHONE-SYSTEMS-GAP-ANALYSIS-2026-09-29.md`. That pass paused after the
campaign-queue Mongo split-brain (since **fixed and verified live** by the
orchestrator: `.env` corrected, `fs-xml-api` restarted, log crossed cleanly —
last failure 06:19:00Z, first-ever success line 06:27:04Z) and three voicemail
findings, carried forward unchanged. This resumes the rest: ring groups,
extensions, IVR menus, the `fs-configuration-manager` dependency question, and
the cross-cutting dimensions (route probing, DB schema, file existence,
lineage-gap) for the whole module. Three parallel read-only passes; full detail
in [RING-EXT.md](phone-systems-gap-analysis-2026-09-29/RING-EXT.md),
[IVR-CONFIGMGR.md](phone-systems-gap-analysis-2026-09-29/IVR-CONFIGMGR.md),
[CROSSCUTTING.md](phone-systems-gap-analysis-2026-09-29/CROSSCUTTING.md).

Read-only throughout; nothing written, changed, restarted, or called on any host.

## Independent spot-check, before relaying — the standard held all day

Per the orchestrator's own instruction: re-derive whichever claim would change
what happens next, and watch for a permission-refused read masquerading as a
clean zero.

- **The IVR finding — the single most consequential thing in this batch —
  CONFIRMED exactly, mechanism and numbers both.** Re-read the dialplan's
  hand-off to FreeSWITCH's native `ivr` application myself (matches the cited
  lines exactly); confirmed `ivr.conf.xml` exists nowhere as a static config,
  only as a template inside the dead `fs-configuration-manager`'s own install
  directory; confirmed the `configuration` XML-curl binding points at `:9002`;
  confirmed `fs-configuration-manager` is not running and nothing listens on
  `:9012` (re-confirmed independently of the earlier pass that first found
  this); confirmed the shim's own log carries **exactly 75** not-found
  responses. **No IVR menu can play, for any tenant, on this host, today.**
- **The extension-numbering-pool finding — CONFIRMED exactly, with a
  reconciled count.** My first check (no `deleted_at` filter) got 84
  companies/112 sites against the report's 73/99; re-run with `deleted_at IS
  NULL` reproduced 73/99 precisely. Both agree: 100% NULL, platform-wide,
  either way of counting.
- **The frontend having redeployed a *second* time this morning — CONFIRMED.**
  `/var/log/mcm-web-deploys.log` on 215 shows three deploys in the relevant
  window; the live entry bundle really is `index-BcKB9qOT.js` / `4f417b84` /
  06:17:22Z, matching what two of the three agents independently re-derived
  for themselves rather than trusting an earlier pass's stale answer.
- **The WebSocket dead-contact claim — the absence half confirmed, the log
  level not resolved.** `ws-contact-reaper` is genuinely absent (no file, no
  systemd unit, no pm2 process — three independent search methods, all
  empty). Kamailio's debug setting is `debug=DBGLEVEL`, a variable I did not
  resolve to an actual numeric level — I can't independently confirm "logs at
  L_DEBUG, not INFO" one way or the other. The service-absence half of the
  claim stands on its own regardless.
- **`emergency_address`, zero hits — CONFIRMED, with a working control.**
  Zero in the dialplan and in esl-manager; `company_uuid` (a term certain to
  exist) returns 331 hits in the same file, so the search mechanism works and
  the zero is real. Consistent with the standing, already-known launch-blocker
  finding (`no-emergency-call-path`) — this is the same gap persisting on the
  new host, not a new discovery, and it now has one more concrete miss to add
  to the pile: an emergency call plus a saved emergency address still cannot
  reach dispatch with the right location.

Everything else below is relayed as CLAIMED by its own agent, each with its own
stated control — not independently re-derived a second time, per the pause
budget and the instruction to spend re-derivation on what changes the outcome.

## Combined ordered list — most user/caller-visible first, across all three passes

1. **No IVR menu can play or handle a keypress, for any tenant, on this host,
   today.** FreeSWITCH's `configuration` XML-curl binding has nowhere live to
   answer — the service that generates `ivr.conf` was never started on this
   host. 47 menus across 29 tenants; 3 live phone numbers point straight at
   one. **Independently confirmed above.**
2. **Even with that fixed, 39 of 42 distinct IVR menu greetings still could not
   play** — the audio itself is not on the switch's disk, and there is no
   fetch-from-storage path for IVR audio the way there is for queue greetings.
3. **A ring group's saved Welcome greeting and On Hold Music never play** — the
   code path that builds a ring-group call reads only name/extension/members,
   never the greeting/MOH fields an admin saves; callers get the company
   default silently.
4. **Company/office extension-numbering rules do nothing for any customer** —
   the pool-configuration columns are unset on every company (73/73) and every
   site (99/99), platform-wide. **Independently confirmed.**
5. **Browser-phone users can fail to ring at all, platform-wide, across
   extensions, ring groups and queues alike** — a dead WebSocket contact can
   sit in the registration list for up to 3 minutes and, if it lands first in
   line, block the rest of that person's registered devices from ringing too.
   The cleanup process for this does not exist on the new host.
6. **Two live companies cannot save ANY company setting at all** — business
   hours, greetings, recording policy, hold music, all of it — because their
   tenant database is missing the table entirely. (One of these two is
   `sushil`, id 82, the same company already flagged in the CA-Q33 signup
   defect and the earlier recording-gap work — three separate defects now
   converging on the same real, paying customer.)
7. **Queue trend charts show nothing anywhere in the product** (dashboard,
   Performance → Queues) — the reporting route exists in one backend service
   but is never exposed through the gateway the frontend actually calls.
8. **An emergency call with a saved emergency address still cannot use it** —
   the setting is read by no service on the switch. **Independently confirmed
   with a control; this is the standing no-emergency-call-path launch blocker
   persisting on the new host, not new.**
9. **Per-group call recording, per-group transcription, and "missed call SMS"
   on a ring group all do nothing** — none of the settings an admin can save
   are ever read by anything that acts on a call.
10. **Voicemail actions (assign/resolve/note) cannot be recorded for 51 of 84
    companies** — carried forward from the paused pass, independently
    re-measured this round and unchanged.
11. **Four specific IVR menu entries across three companies play nothing** —
    their configured greeting file has no matching row in that tenant's file
    table (212 of 216 sampled entries resolve correctly — a working control,
    so these four are real, not a measurement artefact).
12. **Nothing stops an admin creating a duplicate extension at the moment they
    save one** — the check exists as a route but the screen never calls it;
    the database's own unique constraint is the only thing that catches it, as
    a raw save error rather than a clear message.
13. **Group caller-ID/number-masking and native `mod_callcenter` queue state
    both do nothing** — the first because the switch's read of a ring group
    never includes that field; the second because the config service that
    would populate it is the same dead one from finding 1 — but this one has
    **no live effect on whether calls work**, since the actual queue-calling
    path uses a different, working service entirely. Recorded so nobody
    mistakes the dead binary for something load-bearing.
14. **The next person who restarts `fs-directory-manager` or
    `fs-configuration-manager`\* from their on-disk config would point them at
    a database that refuses the connection** — both services' `.env`/config
    files still name old external database hosts; the *running* processes
    have the correct local one in their actual environment only. Same defect
    shape as the queue-Mongo bug just fixed, not yet triggered, one restart
    away from recreating it. (\*config-manager isn't running to be restarted
    into this state, but its file carries the same stale pointer.)

## What was checked and found NOT broken, worth knowing

Ring groups' core dial-and-answer path is live and correctly migrated (the
Department↔`ring_groups` naming boundary crosses three layers cleanly, verified
end to end); `ring_groups` schema has zero drift across all 84 tenant
databases; `fs-directory-manager` reads its live environment correctly and does
**not** repeat the queue bug's mistake; per-person business-hours resolution
(the prior report's stale "zero occurrences" example) has been fixed on this
host and now works, including the personal-hours-closed rule; the queue-Mongo
fix is confirmed live and working; site-level hours exist in code and are read
correctly, just rarely configured; a queue callback's missing generic-phrase
audio has a deliberate, working fallback and is cosmetic only.

## Still not reached or not determinable — say this plainly

Whether `mod_local_stream` is actually loaded in the running switch (needs
`fs_cli`, ruled out of bounds both passes); Wasabi's actual contents for any
missing greeting or the pre-move voicemail history (absence on local disk is
proven everywhere it's cited; loss from the real storage backend is not);
whether the tenant-internal-auth marker's absence on tenant-api is a
regression or an intentional rebuild; FreeSWITCH's own runtime log (not
bind-mounted, `docker logs` is startup noise only); the exact scope of what a
real, authorised test call would surface versus what these code/config/schema
reads found. No call has been placed anywhere in this entire two-part
investigation.

## Lane

CLAIMED-as-observed, several items independently CONFIRMED above by this
session, nothing LIVE VERIFIED — every finding here needs an auditor and,
for the highest-priority ones, a real authorised call before anyone treats
it as settled beyond code/config/log/schema evidence.
