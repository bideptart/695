# Call Park, round 4 — kit

Prepared 15 Oct 2026 against the live 695 files of that day. **Nothing here has been installed.**
The reference for every point is `docs/CALL-PARK-SPEC.md` (sections c.2, c.3, d.2, g, h.1, h.1b, h.2, h.3, h.4).

```
bash server/services-104/apply-park-round4.sh --check  [--star70=facts|remove]   # copies only, changes nothing
bash server/services-104/apply-park-round4.sh --apply  [--star70=facts|remove]   # backs up, installs, restarts, self-checks
bash server/services-104/apply-park-round4.sh --restore <STAMP>                  # puts the *.bak-park4-<STAMP> files back
```

`--apply` runs the whole `--check` first, on fresh copies of the live files, and stops before touching anything if a step fails. It asks before installing (skip the question with `--yes`). It restarts **esl-manager** only. It restarts **fs-xml-api** only when `--star70` is given. Self-check after the restart:

- pm2 shows the service `online`;
- the esl-manager log shows `Park: leg index rebuilt`;
- `callcenter.park.lots` answers, checked with `test/nats_park_lots_probe.cjs` against a made-up tenant;
- with `--star70`, fs-xml-api logs `Dialplan service listening`.

If any check fails, every file is restored from this run's backups and the services are restarted.

## What changes

### 1. esl-manager (`/opt/esl-manager`, pm2 `esl-manager`)

| Marker | What | Spec |
|---|---|---|
| `MCM_PARK_ROUND4_BASELINE` | Writes two fixes that exist only in the running `lib/index.js` into `src/`: the merge of a received call (`MCM_MERGE_INCOMING_V1`, 7 Oct) and the conference room domain order (5 Oct). Without this, any rebuild from source would silently undo them. | — |
| `MCM_PARK_ROUND4_LEG_INDEX` | New `src/controllers/LegIndex.ts`. It maps every live leg's own `sip_call_id` (with `@host` removed) to the leg, and `sip_h_X-cid` to every leg that carries it. It is fed by CHANNEL_CREATE/ANSWER/CALLSTATE/BRIDGE. CHANNEL_DESTROY removes the leg (it is added to the ESL subscription). Only a `sofia/` leg's own Call-ID is indexed: loopback legs copy their parent's variables. | h.1 fix 1-3 |
| `MCM_PARK_ROUND4_RECONNECT` | After every ESL connect (start and reconnect), the index is rebuilt from `show channels as json` + `uuid_getvar sip_call_id / sip_h_X-cid`, and the ring-back timers are rebuilt. | h.1, c.3 |
| `MCM_PARK_ROUND4_RESOLVE` | Park's own resolver. Order: the index (own Call-ID, then X-cid), the bridge record with the side test `/<ext>(_web\|_hw\|_pN)?@`, then `.invalid`, then **refuse**. If the index knows nothing it is rebuilt once (at most every 3 s). The blind "either side of the bridge" fallback is no longer used by Park. | h.1b 1-4 |
| `MCM_PARK_ROUND4_OWNER` | The owner check is mandatory. A request without `token_stamped`, or without an owner, is refused. Ownership is judged from the leg's **own** identity (`LegIndex.ownIdentity`). On a leg the phone opened (switch `direction=inbound`) that is the From user. On a leg the switch opened towards the phone (`outbound`) it is `dialed_user`, then `presence_id`, then `cc_agent`/`agent_extension` (the last two only on a user-facing channel). `sip_from_user` is **never** read there, because on that leg it names the caller. | h.1b 5-6, g.15-16 |
| `MCM_PARK_ROUND4_SUFFIX` | A single normaliser for `_web`, `_hw` and `_pN`. `__normalizeUser` now uses it, so it also strips `_pN`. | h.1b 7, g.17 |
| (in RESOLVE) | The tenant compare is normalised on both sides (lower case, `:port`, trailing dot). The tenant is read from the agent's own leg: `sip_h_X-Domain` → `domain_name` → host of `presence_id` → bridge record. The lot name is unchanged: `park-<X-Domain as written>`. | h.2 |
| `MCM_PARK_ROUND4_RINGBACK_REBUILD` | Runs on connect and then every `PARK_SWEEP_SECONDS` (default 30; 0 = off). It reads `valet_info` for all lots. For each parked leg with `park_parked_by` + `park_log` that this process has not scheduled, it schedules the next ring-back for the time left (`LegIndex.returnPlan`). A leg with no facts, or one past its last resort, is skipped. The run is idempotent: a call with a timer, or one already scheduled once, is left alone. The sweep is also what gives a `*70` park with facts its ring-back. | c.3, g.1, h.3.2 |

**Not changed:** `__resolveLocalLegBySipCallId`, the resolver that Merge (`__createConferenceFromBridgedCalls`) uses, still has its blind fallback. Changing it would change Merge. Park now has its own resolver. `ParkController` is not changed.

**Build proof** (`module_compare.cjs`): each webpack module of the new build is compared with the running build. Each module is re-minified on its own with the same terser settings, comments removed and module ids masked, so two builds of the same code compare equal whatever names the minifier picked. On 15 Oct:

- the unpatched source vs the running build: CallController differs (the two build-only fixes);
- the source + baseline vs the running build: **35/35 modules identical**;
- the round 4 build: only CallController, ESLController and the new LegIndex differ; the other **33** are identical.

Type check (`tsc --noEmit`): 50 errors before and 50 after. All of them existed already; none are new.

### 2. CDR loader (`/opt/cdr_park.py`, `/opt/cdr-ingest.py`; run each minute by `cdr-ingest.timer`)

- `MCM_PARK_ROUND4_FIELDS` adds `fields(root, name)` to cdr-ingest, which returns every element with that name. Only the park hook uses it. `field()` and its other callers behave as before.
- `MCM_PARK_ROUND4_LOADER` changes `park_facts(g, ga=None)` to read **every** `transfer_history` / `transfer_source`. This catches a park after an earlier bridge or transfer, and a re-park.
  - A `*70` park with facts is recognised from `park_log` (`<epoch>:auto:<ext>`) on a leg that dialled or was transferred to `*70`.
  - A plain `*70` with no facts is still not recorded, because nobody is known to have parked it.
  - Backfill gains `--offline`, `--dir` and `--ingest`, so it can be dry-run on copies.
- On copies of the real park CDRs (32 files, 15 Oct), the old loader finds 15 parks and the new one 16. The extra one is a park after an earlier bridge, picked up after 27 s. The new loader loses none.
- **Backfill is not run by the kit.** To run it:

  ```
  python3 /opt/cdr_park.py --backfill          # dry run
  python3 /opt/cdr_park.py --backfill --apply
  ```

### 3. `*70`: opt-in, the owner chooses (`/opt/fs-xml-api-1.2.5/dialplan_service.py`)

- `--star70=facts` (`MCM_PARK_ROUND4_STAR70_FACTS`) makes `*70` a full park. It sets:
  - `park_parked_by`: the transferor from Referred-By, or the dialler;
  - `park_log += ${strepoch}:auto:<ext>`;
  - `park_caller_number` / `park_caller_name` from the leg's caller ID;
  - `valet_parking_timeout=430` (the console's last resort with the default timings; keep it in step if `PARK_*` env values are ever set in esl-manager);
  - the orbit back to the parker's extension.

  esl-manager's sweep schedules the ring-backs, and the loader records the park.
- `--star70=remove` (`MCM_PARK_ROUND4_STAR70_REMOVED`) withdraws `*70`. The caller hears "I'm sorry… the call cannot be completed as dialled" and is hung up. **On a blind transfer to `*70`, that caller is the customer, so the customer is cut off.**
- With neither option, `*70` is left exactly as it is today. `*71`-`*79` pickup is unchanged in every case.

### 4. Portal (normal `src/` change in the same branch, not part of the kit)

`src/pages/phone/console/parked-calls-strip.tsx` gets `HELD_CALLS_FEED = false`:

- the strip no longer sends `held-calls` every 5 s (nothing on 695 answers it; about 2,000-3,000 socket-api timeouts a day);
- the held cards and their Take button are hidden.

`e2e/26-call-park-placement.spec.ts` now checks that `park-lots` is still sent while `held-calls` is never sent, and that no held card or Take button appears.

## Tests (all run by `--check`)

| File | What | 15 Oct result |
|---|---|---|
| `test/legindex.test.cjs` | Normaliser, side test, own identity (shapes of real CDRs), tenant normaliser, ring-back plan, lot parser, index add/remove/rebuild | 13/13 |
| `test/park_harness.cjs` | Loads a **built bundle** with a fake switch and a fake NATS, and sends real `park-call` messages: PSTN, inbound DID, internal by caller/callee, the wrong-party guard, campaign, queue, missing token, cross-tenant, normalised tenant, someone else's leg, index from events, DESTROY, ring-back rebuild at start, and reconnect without double scheduling | new build 17/17; **running build 5/17** |
| `test/test_loader.py` | Synthetic CDRs: park after a bridge, re-park, console park (regression), `*70` with facts (dialled, and blind transfer), plain `*70`, pickup leg, `field()` unchanged, `park_facts(g)` without the accessor | 9/9 |
| `test/compare_real_cdrs.py` | Old vs new loader on copies of real park CDRs | 15 → 16, none lost |
| `test/test_dialplan_star70.py` | Both `*70` options on a copy of the dialplan service, imported with the DB helpers stubbed; `*71` unchanged | 13/13 |
| `test/nats_park_lots_probe.cjs` | Self-check used by `--apply` (read-only request, made-up tenant) | answered `ok=true` |

What the harness shows about the **running** esl-manager:

- **S3c, wrong party:** an internal call where the callee is on a desk phone (`_p1`) and asks to park with the caller's Call-ID. The running code parks the **callee himself**: the blind fallback takes the caller's leg, and the optional owner check accepts it because that leg carries the callee's `dialed_user`.
- **S4, campaign calls:** these are refused, because the owner check reads only `sip_from_user`, `dialed_user` and `presence_id`, and a queue leg has none of the last two.
- **S6:** a request without `token_stamped` is acted on.

Round 4 fixes all three.

## Known limits and risks

- None of this has been tried on a real call. The test plan is `TEST-PLAN.md`.
- On a leg the switch places, the SIP Call-ID is not yet known at CHANNEL_CREATE. The index takes it from the CHANNEL_ANSWER / CALLSTATE / BRIDGE events. If those are missed, a park request that finds nothing rebuilds the index from the switch once. With many live calls that rebuild costs two `uuid_getvar` calls per channel, at most once every 3 s and only when a park found nothing.
- Subscribing to CHANNEL_DESTROY adds one ESL event per leg, plus esl-manager's existing per-event debug log line.
- `__normalizeUser` now also strips `_pN` everywhere it is used: conference owner and merge comparisons, not only Park. This is intended by the spec (one normaliser), but it is a small behaviour change outside Park.
- Merge keeps the old resolver with its blind fallback (see above). It is a candidate for its own round.
- The sweep reads `valet_info` every 30 s.
- `*70` facts: the 430 s value is a constant in the dialplan patch.
- Undo: `--restore <STAMP>` restores `lib/index.js`, the whole `src/` (including removing `LegIndex.ts`), both loader files, and the dialplan if it was changed. It then restarts what was restarted.
