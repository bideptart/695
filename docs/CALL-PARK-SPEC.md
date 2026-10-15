# Call Park on 695: reference spec

What this is: a description of how Call Park works on 695 today, written so another team (Unified, Acepeak) can build the same feature on their own stack. Nothing here needs 695 at runtime.

Written 15 Oct 2026 by reading the code and data only. Nothing live was changed.

Placeholders: `<tenant>` is a tenant schema, `<tenant-domain>` is a tenant SIP domain (`<company-id>.<base-domain>`), `<ext>` is an extension, `<number>` is a phone number and `<uuid>` is a channel UUID.

## Where the line numbers come from

| Area | Source the line numbers refer to |
|---|---|
| Front end | Portal repo, `origin/staging` at **7cf67f3a** (15 Oct 2026). This is the code serving 695.mycountrymobile.com. |
| Server kits | Portal repo, `origin/staging` at 7cf67f3a, under `server/services-104/` (the same files are on `origin/develop` and `origin/feat/call-park-round3`). |
| Call manager | Live `/opt/esl-manager/src/controllers/*.ts`, as of 15 Oct 2026. `CallController.ts` mtime 15 Oct 03:35; `ParkController.ts` 2 Oct 13:01, byte-identical to the kit copy. The running code is the bundle `lib/index.js` (15 Oct 03:35). |
| Socket hub | Live `/var/www/prod/socket-api/dist/src/index.js` (3 Oct 06:12), a webpack bundle: all of the app code is one `eval` string on line 49. Readable source is `/root/UCAAS/mcm-repos/socket-api/src/…`, which matches the live build except for the park lock (see §b.2). |
| Dialplan | Live `/opt/fs-xml-api-1.2.5/dialplan_service.py`, mtime 15 Oct 09:15 (pm2 `fs-xml-api`). |
| Call records loader | Live `/opt/cdr_park.py` (3 Oct 05:35, identical to the kit copy) and `/opt/cdr-ingest.py` (7 Oct 08:02), run by `cdr-ingest.timer` about once a minute. |
| Report service | Live `/opt/park-report/park_report.py` (identical to the kit copy, pm2 `park-report`), behind nginx `/etc/nginx/sites-available/695-api.conf`. |

---

## 0. The feature in one picture

```
Browser (agent A on a call)                socket-api                 NATS                 esl-manager                     FreeSWITCH (mod_valet_parking)
  Park → panel → "Park Call"  ──emit park-call──▶ stamps tenant+ext ──▶ callfsevents ──▶ parkCall(): checks, sets vars,  ──▶ uuid_transfer <A-leg> -bleg
                                                  from JWT                                 uuid_transfer -bleg valet_park       'valet_park:park-<tenant-domain> 7x'
                                                                                           kills A's leg after 0.8 s            customer hears hold music in slot 7x
  every 5 s: emit park-lots ──ack──▶ request ─────────────▶ callcenter.park.lots ──▶ ParkController.parkLots(): valet_info + uuid_getvar
  ◀────────── {ok, lot, rows[]} ◀──────────────────────────────────────────────────────┘

Browser (agent B) "Pick up" = dial *7x ──SIP INVITE──▶ Kamailio ──▶ FreeSWITCH ──xml_curl──▶ dialplan_service.py: *7x → valet_park park-<tenant-domain> 7x → bridged to the caller

Nobody picks up: esl-manager timer (120 s) rings A's registered phones → uuid_bridge. Unanswered: retry every 60 s, 4 attempts in all.
Last resort (430 s): the switch's valet timeout sends the caller to <ext>@context "extension" (A's ring / voicemail).

Every minute: cdr-ingest.py + cdr_park.py read the CDR XML → <tenant>.call_park_events + call_history.park_* ; GET /api/park/report reads those.
```

The switch holds the slots. Neither esl-manager nor socket-api stores a park-lot table; the live lot is always read from `valet_info`.

---

## a) Front end

### a.1 Components and where they show

| Piece | File (origin/staging 7cf67f3a) | Role |
|---|---|---|
| `CallParkPanel` | `src/pages/phone/console/call-park-panel.tsx` | The Park dialog: Park ID field, 9-slot grid, Park Call button |
| `ParkedCallsStrip` | `src/pages/phone/console/parked-calls-strip.tsx` | Polls the lot, lists parked (and held) calls with Pick up / Take |
| `ParkedCallsList` | `src/pages/phone/console/parked-calls-list.tsx` | The /phone **Parked** tab: the strip with empty text plus a link to /call-park |
| Phone tabs | `src/pages/phone/console/index.tsx` | Adds the 6th tab `parked` and reads `?view=parked` |
| Stage (live call) | `src/pages/phone/console/stage-column.tsx` | Park button, `parkCall()`, confirmation logic, strip on every stage view |
| `CallParkEmbed` | `src/pages/phone/console/call-park-embed.tsx` | The same panel lent to the campaign call screen (`src/components/dialpad/components/dialpad-connected-screen.tsx` L34, L813-821) |
| `CallParkBoard` | `src/components/call-park-board/index.tsx` | Full 9-tile board used by /call-park |
| /call-park page | `src/pages/call-park/index.tsx` | Board, plus links back to Phone and to the report |
| Report | `src/pages/call-park/park-report.tsx`, wrapped by `src/pages/reports/call-logs/call-park/index.tsx` | /reports/call-park |
| Routes | `src/router/index.tsx` L114 + L507-510 (`/call-park`), L282 + L2423-2425 (`/reports/call-park`) | |
| Reports menu entry | `src/pages/reports/sidebar/index.tsx` L58-63 | "Call Park", icon `ParkIcon` |
| Nav lighting | `src/components/custom/nav-areas.ts` L217-218, `src/components/custom/sidebar.tsx` L223 | /call-park lights Phone |

### a.2 Slots and the Park dialog (`call-park-panel.tsx`)

- `PARK_SLOTS = ['71' … '79']` (L13). The board and the embed import it too.
- `parkSlotFromInput(value)` (L17-22): an empty value returns `''`, which means auto-assign. `*7x` or `7x` returns `'7x'`. Anything else returns `null`, which is invalid.
- Props (L24-43): `parkedRows`, `rowsReady`, `pending`, `error`, `onPark(slot)` and `onCancel`, plus caller label, number, duration, the agent's extension and direction for the call card.
- Validation (L89-98):
  - An invalid ID shows "Enter a park ID from *71 to *79…".
  - An occupied slot shows "*7x already holds a call".
  - When all nine slots are taken, the heading reads "Every park slot is in use" and Park is disabled.
  - `canPark = rowsReady && !pending && !fieldError && !isLotFull`.
- Grid (L187-213): each button is `is-taken` (disabled, with the caller and wait time), `is-selected` or available. Clicking a selected tile clears it back to auto. The legend (L182-186) reads Available / In use / Selected, and the counter reads "N of 9 available" (L179).
- Submit (L227-230) reads "Park Call", "Park on *7x" or "Parking…". Escape closes the dialog unless a park is pending (L81-87).
- **Why occupied slots are blocked** (comment L6-8): on the switch, `valet_park <lot> <slot>` into an occupied slot *picks that call up*. The result would be two customers joined to each other.

### a.3 Parking from the stage (`stage-column.tsx`)

- **Call ID** (L45-53): `getSessionSipCallId` takes `liveCallData.sip_call_id`, falling back to the SIP header `x-cid`, then `call-id`. This is the only call identifier sent. Which value that is for each call type, and why only browser-placed calls resolve on 695, is in §h.1.
- **State** (L624-640): `parkPending {sessionId, caller, remoteNumberKey, slot, baselineRows[], expiresAt}`, `parkPanelOpen`, `parkError`, `observedParkedRows` and `parkRowsReady`. The strip fills them through `onRowsChange`.
- **Park button** (L1751-1764) is disabled unless all of these hold:
  - the call is connected and the socket is connected;
  - the lot has loaded;
  - exactly one live session is up (`liveSessions.length === 1`);
  - the call is not a conference;
  - no park is pending.

  Each case has its own tooltip. The button opens the panel (L1815-1835, overlay `pc-park-layer`).
- **`parkCall(slot)`** (L1082-1126):
  - Guards: the lot has loaded, the socket is connected, the SIP call ID is known, and the chosen slot is not in `observedParkedRows`.
  - It then emits, **fire-and-forget (no ack)**:
    ```js
    socket.emit('park-call', { data: { type: 'park-call', sipCallId, conferenceOwner: '<own ext>', slot?: '7x' } })
    ```
    `slot` is left out for auto-assign. `conferenceOwner` is overwritten server-side (§b.2).
- **Confirmation** (L728-764): the server never replies, so success is inferred from the lot.
  - Within **12 s**, a row must appear that was not in the baseline. With a chosen slot, the row must be in that slot.
  - On auto-assign, the row must carry the caller's digits, *or* the local session must be gone or terminal. Number matching alone is unreliable: on an outbound call the switch reports the company's caller ID.
  - Success shows the toast "<caller> is parked on *7x…" and closes the panel. On timeout the user sees "The call service did not confirm Park…".
  - The panel closes when the call stops being active (L766-768).
- **Strip on the stage** (L1128-1141) is rendered on every stage view (L1147, 1188, 1261, 1536, 1668, 1898). Its `onPickup` calls `dialpad.makeCall(code)`.

### a.4 The lot feed and pick-up (`parked-calls-strip.tsx`)

- Row shape `ParkedCall` (L22-31): `{slot, uuid, caller_number, caller_name, seconds, pickup:'*7x', parked_by}`.
- **Polling, no push**: `PARK_POLL_MS = 5000` (L33). The effect at L139-163 emits `park-lots` with `{data:{}}` and an ack callback straight away and then every 5 s. In the same tick it emits `held-calls` (L150). Polling stops on unmount. Between polls the wait times tick locally every 1 s (L166-170).
- `parkedRowsFrom(resp)` (L63-76) turns anything that is not `{ok:true, rows:[…]}` into `[]`.
- **Pick up** (L230-241) calls `claimPickup(row.pickup)` (L81-89: one dial per code per 4 s, against double-clicks) and then `onPickup('*7x')`. That is a normal outbound SIP call from the browser softphone to `*7x`. **No special API exists for pick-up.**
- "Parked by" shows a name from the user directory, or "You" (L120-137).
- Empty lot (L190-202): the strip renders nothing, unless `emptyText` is set (the Parked tab sets it).
- Held calls (`held-calls`, "Take" through `call-monitor` takeover) are shown in the same strip. They are a separate feature, and on 695 their feed is not answered (§g).

### a.5 The Parked tab on /phone

- `index.tsx` L22-34: `LEFT_TABS` gains `{id:'parked', label:'Parked', icon:'park'}` as the 6th tab.
- L67-73: the initial tab is `parked` when `?view=parked` is in the URL.
- L204-211: the tab mounts `<ParkedCallsList socketEventsManager ownExtension>` only while it is visible, so polling runs only on that tab.
- `parked-calls-list.tsx` L15-40: the strip plus a note ("Anyone in the company can pick these up… *71 to *79"). Its `onPickup` uses `useConsoleDialer().dial(code)`. The empty text is "No calls are parked right now…" and the link reads "Open the full park board" → `/call-park`.

### a.6 /call-park board

- `call-park/index.tsx` L12-30: the "Call Park report" link shows only when `features.plan_features.reports.IS_SHOW`. Help text at L23-27.
- `call-park-board/index.tsx`:
  - It polls `park-lots` itself (L57-78, the same 5 s interval).
  - `ready` is `null` until the first answer, then `false`/`true` (the status line is at L106-112).
  - All 9 tiles are always drawn; empty slots read "Empty".
  - Tapping a tile (L93-104) checks `dialpad.isRegistered`, navigates to `/phone`, applies `claimPickup` and then calls `dialpad.makeCall('*7x')`.

### a.7 /reports/call-park

- `park-report.tsx` L65-90: `GET ${VITE_API_BASE_URL}/api/park/report?days=1|7|30` with `Authorization: Bearer <session JWT>` (from `localStorage[SESSION_NAME]`).
- A 404 or 502 shows "not switched on for this server yet".
- Outcome labels (L44-49):

  | Outcome | Label |
  |---|---|
  | `picked_up` | Picked up |
  | `timed_out` | Returned to parker |
  | `abandoned` | Caller hung up |
  | `ended` | Ended |

- Layout:
  - Tiles: parked, picked up (with %), returned to parker, hung up, average wait, longest wait.
  - Tables: by person, by day, and the 50 most recent parks.
  - Times are UTC.
- The route itself carries no feature guard (router L2423-2425). Only the links to it are gated.

### a.8 Tests in the repo

`e2e/26-call-park-placement.spec.ts` has 7 Playwright checks covering placement, the Parked tab, empty text, the /call-park links and report gating (L81-148). The tests use a mocked socket. No automated test parks a real call.

---

## b) Backend: socket events, NATS, the report API

### b.1 Transport and auth

- The browser connects with socket.io to `VITE_NOTIFICATION_SOCKET_URL`. The session JWT goes in both `auth` and `query`, as `{token, company_uuid?}` (`src/lib/utils.ts` L592-611).
- socket-api checks the token on the HTTP upgrade by calling main-api `socket-verify` (source `socket-api/src/server.ts` ~L369-395). It then sets `socket.user` (L406-430). That object carries `domain` (the tenant SIP domain), `extension` and `uuid`.
- One special case: a token equal to `PRIVATE_CALL_SECRET` is an internal client (`{type:'transcribe'}`).
- **Tenant scoping rule used everywhere:** the tenant and extension always come from `socket.user`. Whatever the browser sends for them is ignored or overwritten.

### b.2 `park-call` (browser → socket-api → NATS `callfsevents` → esl-manager)

| | |
|---|---|
| Socket event | `park-call`, payload `{data:{type, sipCallId, conferenceOwner, slot?}}`. **No ack.** |
| socket-api | The generic relay loop (source `SocketController.ts` L636-675; live bundle line 49) sets `data.type`. Then **MCM_PARK_LOCK** runs (live bundle only; kit `server/services-104/esl-park/patch_socket_src_park_lock.py` L58-75). It overwrites `data.domain = socket.user.domain` and `data.conferenceOwner = socket.user.extension`, and sets `data.requested_by = user uuid` and `data.token_stamped = true`. If the token has no extension or domain, the request is dropped with a log line. Otherwise it logs `[park] <tenant-domain> ext <ext> parks <sipCallId> slot <7x|auto>` and publishes to NATS subject **`callfsevents`** (`NatsController.eslPublishConfernceEvents`, source `NatsController.ts` L89-94). |
| esl-manager | `NatsController.ts` L145-163: subscribes to `callfsevents` and routes `type === 'park-call'` to `CallController.parkCall(jsn)`. |
| Reply | **None.** A refusal is only written to the esl-manager log. The browser learns the result only by watching the lot (§a.3). |

What the browser sends today, after server-side stamping (from the log, redacted):

```json
{"type":"park-call","sipCallId":"<sip-call-id>","conferenceOwner":"<ext>","slot":"71",
 "domain":"<tenant-domain>","requested_by":"<uuid>","token_stamped":true}
```

### b.3 `park-lots` (list the slots)

| | |
|---|---|
| Socket event | `park-lots`, payload `{data:{}}`, ack callback |
| socket-api | Source `SocketController.ts` L705-720 (same in the live bundle). It builds `{type:'park-lots', domain: socket.user.domain, requested_by}` and makes a **NATS request** to `callcenter.park.lots` with an **8 s timeout**. It unwraps `.response` (`NatsController.publishEvent`, L145-174). |
| esl-manager | `NatsController.ts` L182-199 subscribes to `callcenter.park.lots` and calls `ParkController.parkLots({domain, fsServer})`. It replies `{response: …}`. |
| Ack to browser | `{status: 200\|422, ok, lot, rows[], error?}`. When esl-manager is silent: `{status:422, ok:false, rows:[], error:'call manager did not answer'}`. |

`rows[]` element (built in `ParkController.ts` L134-142):

```json
{"slot":"71","uuid":"<uuid>","caller_number":"<number>","caller_name":"…",
 "seconds":42,"pickup":"*71","parked_by":"<ext>"}
```

How esl-manager builds it (`ParkController.ts` L103-146):
- The lot name is `park-<domain>` (L99).
- It sends `api valet_info park-<domain>` and parses the reply (L61-80). The reply XML looks like `<lots><lot name="park-…"><extension uuid="<uuid>">71</extension></lot></lots>`. A `name="71"` attribute form is also accepted.
- For each slot it reads 7 channel variables with `uuid_getvar`: `caller_id_number`, `caller_id_name`, `created_time`, `park_caller_number`, `park_caller_name`, `park_log` and `park_parked_by`.
- The `park_caller_*` values (stamped at park time) win over the leg's own caller ID. On an outbound call, the leg's own caller ID is the company's number.
- `seconds` is counted from the last `park_log` epoch, falling back to `created_time`.
- Login suffixes `_web`, `_pN` and `_hw` are stripped to give the extension.
- The function is read-only and only reads the token's tenant lot.

### b.4 Pick up

There is no API for pick-up. Any phone in the tenant (browser softphone, desk phone, mobile) dials `*71`–`*79`, and the dialplan does the rest (§c.1). The front end only adds a 4 s double-tap guard.

### b.5 Timeout and ring-back

Ring-back is handled inside esl-manager by in-process timers, not by any API. See §c.3.

### b.6 Park report API

| | |
|---|---|
| Route | `GET https://<api-host>/api/park/report?days=N`, where N is 1–92 (default 7; 1 means today so far, UTC) |
| nginx | `695-api.conf` L23-29: `location /api/park/` → `proxy_pass http://127.0.0.1:9101` |
| Service | `/opt/park-report/park_report.py` (pm2 `park-report`, python `ThreadingHTTPServer` on 127.0.0.1:9101) |
| Auth | `Authorization: Bearer <login JWT>`, HS256-verified with `JWT_SECRET` read from default-api's `.env`, plus an `exp` check (L56-68). There is no session-revocation check. |
| Tenant | The user UUID from the token is looked up as `users.uuid → companies.db_name` (L82-99). The DB name must match `^[A-Za-z0-9_]{1,64}$`. The request never names the tenant. |
| Response 200 | `{success:true, days, from, to, totals:{parked, picked_up, timed_out, abandoned, other, avg_wait_seconds, max_wait_seconds, pickup_rate}, by_day:[{day, parked, picked_up, abandoned, timed_out, avg_wait_seconds}], by_agent:[{extension, parked, picked_up}], by_slot:[{slot, parked, avg_wait_seconds}], recent:[{parked_at, slot, parked_by, caller_number, wait_seconds, outcome, picked_up_by}] (max 50)}` |
| Errors | 401 `unauthorized`, 403 `no company for this login`, 503 company lookup failed, 500 read failed, 404 any other path. A tenant without the table gets all zeros (L127-132). |
| SQL | SELECTs only, with bound parameters (L135-174) |

default-api has **no** park routes (`grep -rn park /var/www/prod/default-api/dist` matches nothing related).

---

## c) Switch: FreeSWITCH, Kamailio, ESL, NATS

### c.1 Dialplan for `*70`–`*79`

The dialplan is served by `mod_xml_curl` → `dialplan_service.py`, in `build_user_dialplan()` (L4128). The park block is L4204-4238. It applies to calls from a registered user of the tenant (`domain`, `company_uuid` and `user_uuid` are already resolved).

```
dest matches ^\*7([0-9])$
lot  = park-<domain>
common actions: set sip_h_X-Domain=<domain>; set company_uuid; set user_uuid;
                set local_call_flag=Y; set valet_announce_slot=true; answer
*70     → valet_park park-<domain> auto in 71 79            (park yourself / the transferred caller; the slot is read out)
*71..79 → park_slot_state(lot, slot) via ESL valet_info:
            "empty"    → playback ivr-im_sorry.wav + ivr-no_calls_waiting_in_queue.wav, hangup NORMAL_CLEARING
            occupied / unknown → valet_park park-<domain> 7x  (= retrieve: bridges the dialler to the parked call)
```

- `park_slot_state` and `parse_valet_slots` are at L5012-5052. The ESL client is `esl_api()` in `/opt/fs-xml-api-1.2.5/call_waiting.py` L40 (localhost:8021, 1.5 s timeout).
- Empty slots get special handling because a bare `valet_park` on an empty slot would park the *dialler*.
- `*70` is a code for desk phones and blind transfers. The portal UI never sends it. It stamps no park facts and no timeout, and the loader does not record it (§h.3).
- Hold music: the switch default `hold_music=local_stream://moh` (container `vars.xml` L13). No valet-specific config file exists. `mod_valet_parking` is loaded (`autoload_configs/modules.conf.xml` L25).

**Kamailio:** `/etc/kamailio` has no park or `*7` rules. `*7x` INVITEs are relayed to FreeSWITCH like any other internal dial.

### c.2 Parking a live call from the portal (`CallController.parkCall`, L558-731)

Steps, in order:

1. **Find the agent's leg** (L559-572, resolver L829-859). Normalise `conferenceOwner` (strip `_web`/`_hw`). Find the `sipCallId` among tracked `bridgeCalls` (`sipCallId`, `xCid`, `callerUniqueId`, `calledUniqueId`). The local leg is the one whose channel name contains `.invalid` (a WebRTC leg) or `/<owner>@`. The fallback is `aLegMap`. If no leg is found, it logs `Park: cannot resolve leg or domain …` and **returns silently**. This lookup only works for calls the browser placed itself (§h.1).
2. **Tenant lock** (L582-590): `legDomain = uuid_getvar <leg> sip_h_X-Domain`. The lot is always `park-<legDomain>`. If the request's `domain` differs, the park is refused.
3. **Owner lock** (L595-612; only when `token_stamped`): the leg's `sip_from_user`, `dialed_user`, `presence_id` or channel-name user (suffix stripped) must equal the token's extension. Otherwise the park is refused.
4. **Partner**: `signal_bond`, falling back to `bridge_uuid` (L613-617). If there is none, the park is refused.
5. **Slot** (L618-655):
   - It asks `valet_info <lot>` first.
   - A requested slot must match `^7[1-9]$` and be **verified free**. An occupied slot is refused, and so is one it could not verify.
   - Auto picks the **lowest free** slot from 71. If all are full, the park is refused.
   - If `valet_info` failed and no slot was requested, `slot=''` and the switch auto-picks.
6. **Who is parked** (L657-667): when the agent placed the call (agent leg `direction=inbound` on the switch), the number is the agent leg's `destination_number` and the name is `callee_id_name`. Otherwise the partner's caller ID is used.
7. **Stamp facts on the partner leg** with one `uuid_setvar_multi <partner> a=b;c=d…` (L668-688):
   - `park_origin_leg` (the first parker's leg, kept across re-parks)
   - `park_log` (appends `<epoch>:<slot|auto>:<ext>` and is `|`-separated)
   - `park_parked_by`, `park_caller_number`, `park_caller_name`
   - `valet_parking_timeout=<PARK_LAST_RESORT_SECONDS>` (430 with defaults)
   - `valet_parking_orbit_exten=<ext>`, `valet_parking_orbit_dialplan=XML`, `valet_parking_orbit_context=extension`

   Values are sanitised to drop `;,'"\` and newlines and are cut to 64 characters.
8. **Recording carry-over** (L690-709): when `/opt/call-recordings/tmp/<leg>.wav` exists:
   - `uuid_record <leg> stop <file>`, then clear the leg's `api_hangup_hook`;
   - on the partner, set `RECORD_APPEND=true` and the hook;
   - `uuid_record <partner> start <same file>`.
9. **Park** (L711-715):
   ```
   api uuid_transfer <agentLeg> -bleg 'valet_park:park-<domain> 7x' inline
   (auto with no verified lot: 'valet_park:park-<domain> auto in 71 79')
   ```
   `-bleg` moves the party the agent is talking to, whatever the call direction. (The very first version ran `valet_park` on the agent's own leg, which put the *agent* on hold music.)
10. On `+OK`: when the owner is known, schedule the ring-back (L721-726). **Kill the agent's leg 800 ms later** (`uuid_kill <leg> NORMAL_CLEARING`, L728-730).
11. Log line (L716-719): `Park: partner <uuid> of <uuid> -> lot=… slot=… owner=… timeout=…s recording=carried|none reply=+OK`.

`__nextParkSlot` (L208-237, a round-robin picker) is **dead code**: it is never called, and its regex expects `<extension>71</extension>` without attributes, so it would never match the real reply. Don't port it.

### c.3 Timeout, ring-back, last resort (`MCM_PARK_RETURN`, L87-206)

| Setting (env) | Default | Clamp |
|---|---|---|
| `PARK_TIMEOUT_SECONDS` | 120 | 30-900 |
| `PARK_RETRY_SECONDS` | 60 | 20-600 |
| `PARK_RETURN_ATTEMPTS` | 4 | 1-10 |
| `PARK_RING_SECONDS` (constant) | 25 | |
| `PARK_LAST_RESORT_SECONDS` (derived) | 120 + 3×60 + 4×25 + 30 = **430** | |

None of these env names is set on 695, so the defaults apply. Live logs confirm `timeout=430s`.

How the flow runs:
1. An in-memory `setTimeout`, keyed by the partner UUID, fires after `PARK_TIMEOUT_SECONDS` and calls `__returnParkedCall` (L156-206).
2. `__stillParked`: `valet_info` is checked again. If the caller is gone (picked up or hung up), it stops.
3. The parker's devices come from `show registrations as json`, filtered on `realm == domain` and `reg_user ~ ^<ext>(_web|_hw|_pN)?$` (L116-132). With none registered, the caller **stays parked** and the next attempt is scheduled after `PARK_RETRY_SECONDS`.
4. Otherwise it runs `bgapi`-style `originate`:
   ```
   {ignore_early_media=true,originate_timeout=25,origination_caller_id_name='Parked: <label>',origination_caller_id_number=<digits>,sip_h_X-Domain=<domain>,park_return_for=<partner>}user/<dev1>@<domain>,user/<dev2>@<domain> &park()
   ```
   This rings all of the parker's devices at once.
5. When the parker answers (`+OK <uuid>`), `valet_info` is checked again. If someone else took the caller meanwhile, the parker's leg is killed. Otherwise `uuid_bridge <parkerLeg> <partner>` runs. If the bridge fails, the parker's leg is killed and a retry is scheduled.
6. With no answer, the caller stays in the slot and the attempt is retried, up to `PARK_RETURN_ATTEMPTS`.
7. **Last resort**: the switch's own `valet_parking_timeout` (430 s) transfers the caller to `<ext>` in XML context `extension`. The dialplan treats that as a call to the parker, which rings them and then goes to voicemail.

**When the parker hangs up:** in the portal flow, the parker's leg is *always* killed by esl-manager 0.8 s after the park succeeds. The parked caller is independent from then on. If the **caller** hangs up while parked, the loader records the outcome `abandoned`.

**Ring-back timers live in esl-manager memory.** A restart of esl-manager (last restart 15 Oct 03:35 UTC) drops every pending ring-back. Calls parked at that moment get only the 430 s switch fallback.

### c.4 ESL commands used (complete list)

| Command | Purpose |
|---|---|
| `valet_info park-<domain>` | Read the lot; check free slots; check whether a caller is still parked |
| `uuid_getvar <uuid> <var>` | Read caller ID, `created_time`, `sip_h_X-Domain`, `signal_bond`, `bridge_uuid`, `direction`, `destination_number`, `callee_id_name`, `sip_from_user`, `dialed_user`, `presence_id`, `channel_name`, `park_*`, `api_hangup_hook` |
| `uuid_setvar_multi <partner> k=v;…` | Stamp park facts and valet orbit settings |
| `uuid_setvar <leg> api_hangup_hook` | Clear the hook on the leg that is about to die |
| `uuid_record <uuid> stop\|start <file>` | Move the recording to the parked leg |
| `uuid_transfer <leg> -bleg 'valet_park:<lot> <slot>' inline` | Park the far party |
| `uuid_kill <uuid> NORMAL_CLEARING` | Drop the agent's leg; drop a stale ring-back leg |
| `show registrations as json` | Find the parker's devices |
| `originate {vars}user/…@<domain> &park()` (event API) | Ring-back |
| `uuid_bridge <parkerLeg> <partner>` | Join the parker to the caller |

### c.5 NATS subjects

| Subject | Pattern | Publisher → consumer | Payload |
|---|---|---|---|
| `callfsevents` | publish (fire-and-forget) | socket-api → esl-manager | `park-call` as in §b.2 (also carries the other call-control types) |
| `callcenter.park.lots` | request/reply | socket-api → esl-manager | req `{type:'park-lots', domain, requested_by}`; reply `{response:{ok, lot, rows[], error?}}` |
| `callcenter.held.calls` | request/reply | socket-api → (nobody on 695) | used by the same strip; times out (§g) |

The full list of subjects, including the other unanswered ones, is in §h.4.

NATS URL env name: `SERVER` in both esl-manager and socket-api.

---

## d) Data

### d.1 `<tenant>.call_park_events` (MySQL, one table per tenant schema `mcm_<company-id>`)

DDL from `SHOW CREATE TABLE` (it matches `cdr_park.py` L37-57):

```sql
CREATE TABLE `call_park_events` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `call_uuid` varchar(36) NOT NULL,          -- the PARKED leg's uuid (its CDR)
  `origin_uuid` varchar(36) DEFAULT NULL,    -- park_origin_leg: the call's other original leg
  `seq` smallint unsigned NOT NULL,          -- 1st, 2nd … park of this leg
  `slot` varchar(4) DEFAULT NULL,            -- '71'..'79'
  `parked_by` varchar(16) DEFAULT NULL,      -- extension, from park_log
  `caller_number` varchar(32) DEFAULT NULL,  -- park_caller_number
  `parked_at` datetime NOT NULL,             -- server local time (server TZ is UTC)
  `ended_at` datetime DEFAULT NULL,
  `park_seconds` int unsigned NOT NULL DEFAULT '0',
  `outcome` varchar(16) NOT NULL,            -- picked_up | timed_out | abandoned | ended
  `picked_up_by` varchar(16) DEFAULT NULL,   -- extension of the *7x dialler
  `picked_up_leg` varchar(36) DEFAULT NULL,  -- uuid of the *7x leg
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_call_seq` (`call_uuid`,`seq`),
  KEY `idx_parked_at` (`parked_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

The table is created lazily, the first time the loader sees a park for that tenant (`ensure_schema`, L185-202). A tenant that has never parked has no table.

### d.2 How rows are derived (`/opt/cdr_park.py`, called from `/opt/cdr-ingest.py`)

The source is the **parked leg's FreeSWITCH XML CDR** (`/opt/call-recordings/cdr/*.cdr.xml`, moved to `processed/` once loaded). The loader reads these variables:

| CDR variable | Meaning |
|---|---|
| `transfer_history` / `transfer_source` entries | `<epoch>:<uuid>:bl_xfer:valet_park:<lot> <slot>/xfer/inline` = parked; `<epoch>:<uuid>:uuid_br:<leg uuid>` = picked up (bridged to the `*7x` leg or the ring-back leg); `<epoch>:<uuid>:bl_xfer:<ext>/extension/XML` = timed out to the parker |
| `park_log` | `epoch:slot:ext\|…`, written by esl-manager; matched to a park within ±5 s to get the slot and who parked |
| `park_origin_leg`, `park_caller_number` | Set by esl-manager |
| `last_app == valet_park` at hangup | The caller hung up in the slot → `abandoned` |
| `valet_lot_extension` | Slot fallback |

`park_facts()` (L104-167) walks those entries in time order and emits one event per park. `summary()` (L170-174) gives `(count, seconds, last outcome)`.

What the loader writes:

1. `record()` (L205-224): an upsert keyed on `(call_uuid, seq)`, so repeated loads are safe. `picked_up_by` is the extension from the pickup leg's CDR (`sip_from_user` / `caller_id_number` / `username`, with suffixes stripped, L289-304). If that CDR arrives later, `name_picker()` (L265-277) fills it in.
2. **`call_history` additions** (L31-35, added by `ALTER TABLE` when missing): `park_count smallint unsigned NULL`, `park_seconds int unsigned NULL` and `park_outcome varchar(16) NULL`. `stamp_call_row()` (L227-262) writes them on **one** row only: the call's non-voicemail row keyed by the original leg. Any other rows of the same call get NULLs.
3. **Pickup legs** (`destination_number ~ ^\*7[1-9]$`, `is_pickup_leg` L95-101) are never merged into a call. They are inserted with `is_deleted='Y'` (cdr-ingest.py L1773-1775), so reports and the call list skip them.

Hooks in `/opt/cdr-ingest.py`:
- L70-76: import, which fails soft.
- L876-879 and L935-943: `_park`, `_park_pickup` and the correlation UUID.
- L1611 and L1645-1657: write events.
- L1815-1822: stamp call rows after insert.
- The variable accessor `field()` (L274-279) returns the **first** XML element with that name. See §g.

`call_history` columns read by Park: `xml_cdr_uuid`, `b_leg_uuid`, `is_voicemail`, `is_deleted`, `destination_number`, `start_stamp` and `park_*`. Parked time is reported in `park_seconds`, separate from `billsec`.

Backfill: `python3 /opt/cdr_park.py --backfill [--apply]` (L307-364) re-reads processed CDRs.

**MongoDB is not used by Call Park.** esl-manager keeps call tracking in memory (`store.bridgeCalls`, `aLegMap`).

---

## e) Config (names only)

| Where | Name | Used for |
|---|---|---|
| esl-manager `.env` | `FSSERVER`, `ESLHOST`, `ESLPORT`, `ESLPASSWORD` | ESL connection (`ESLController.ts` L7-10) |
| esl-manager `.env` | `SERVER` | NATS URL |
| esl-manager env (optional, unset on 695) | `PARK_TIMEOUT_SECONDS`, `PARK_RETRY_SECONDS`, `PARK_RETURN_ATTEMPTS` | Ring-back timing (§c.3) |
| esl-manager (hardcoded) | `/opt/call-recordings/tmp/<leg>.wav` | Recording carry-over path |
| socket-api `.env` | `SERVER` (NATS), `MAIN_API_URL` (token verification), `PRIVATE_CALL_SECRET` (internal clients) | |
| park-report | reads default-api `.env`: `JWT_SECRET`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Auth + DB; listens on 127.0.0.1:9101 (hardcoded) |
| cdr-ingest | its own env file (`ENV_FILE` in cdr-ingest.py); `CDR_DIR=/opt/call-recordings/cdr` | Loader |
| dialplan service | `call_waiting.py` L30-35: ESL host/port/password/timeout **hardcoded** (localhost) | `park_slot_state` |
| Front end | `VITE_NOTIFICATION_SOCKET_URL` (socket hub), `VITE_API_BASE_URL` (report), `SESSION_NAME` (localStorage key of the JWT) | |
| Front end feature flag | `plan_features.reports.IS_SHOW` | Shows the report links only |
| Fixed in code | Slots 71-79, lot name `park-<domain>`, poll 5 s, confirm window 12 s, pickup guard 4 s | Not configurable |

There is **no** per-tenant Call Park setting: no on/off, no slot range and no timeout per company.

---

## f) Proof it works (data read 15 Oct 2026 ~12:10 UTC)

### f.1 `call_park_events`, all tenants

Three tenant schemas have the table.

| Outcome | Rows | First | Last |
|---|---|---|---|
| picked_up | **11** (T1 8, T2 1, T3 2) | 2 Oct 08:04 | **10 Oct 13:58** |
| abandoned | 3 (all T1) | 2 Oct 08:05 | 13 Oct 08:29 |
| timed_out | 1 (T1) | 2 Oct 13:03 | 2 Oct 13:03 |
| **Total** | **15** | | |

Detail:
- **Slots used**: 71 (11), 72 (3) and 79 (1, a manual choice in a second tenant, 10 Oct). This proves manual slot choice is live.
- **Cross-agent pickup** (`picked_up_by ≠ parked_by`): 5 rows. **Self pickup**: 2 rows.
- **Average wait** when picked up: 24 s (T1), 7 s (T2) and 63 s (T3).
- `parked_by` is NULL on the 5 rows parked on 2 Oct before 13:00 (two tenants). Those were parked before round 2 started stamping `park_log`.
- **`call_history`**: 15 rows carry `park_count` (one per event).
- **Hidden pickup legs**: every `*7x` leg since 2 Oct 13:00 is stored with `is_deleted='Y'` (8 rows). 20 older `*7x` rows from 5 Sep–2 Oct are still visible (§g).

### f.2 Live services (pm2, 15 Oct)

| Service | Running file | Started (UTC) | Park code present |
|---|---|---|---|
| esl-manager | `/opt/esl-manager/lib/index.js` | 15 Oct 03:35 | yes: `callcenter.park`, `valet_park:`, `PARK_TIMEOUT_SECONDS`, `park_return_for`, `token_stamped` in the bundle |
| socket-api | `/var/www/prod/socket-api/dist/src/index.js` | 3 Oct 06:12 | yes: `MCM_PARK_LOCK` in the bundle |
| park-report | `/opt/park-report/park_report.py` | 3 Oct 06:12 | yes, identical to the kit |
| cdr-ingest | `cdr-ingest.timer` (~1 min) | | yes: `MCM_CDR_PARK` hooks |

**Round 3 is installed**, contrary to the older memory note:
- Backups `*.bak-park3-20261003-061209` exist for esl-manager `src/` and socket-api `index.js`.
- park-report has been online since 3 Oct 06:12.
- Every park since 5 Oct logs `token_stamped:true` and `timeout=430s`, which is v3's derived last-resort value.

### f.3 One park → pickup, end to end (7 Oct 2026, redacted)

```
06:02:53 socket-api  [park] <tenant-domain> ext <ext-A> parks <sip-call-id> slot 71
06:02:53 esl-manager NatsController callfsevents: park-call
06:02:53 esl-manager payload {"type":"park-call","sipCallId":"<sip-call-id>","conferenceOwner":"<ext-A>","slot":"71",
                              "domain":"<tenant-domain>","requested_by":"<uuid>","token_stamped":true}
06:02:54 esl-manager Park: partner <uuid> of <uuid> -> lot=park-<tenant-domain> slot=71 owner=<ext-A>
                     timeout=430s recording=none reply=+OK
         (agent A's leg killed 0.8 s later; the strip shows *71 on the next 5 s poll)
06:03:07 fs-xml-api  {"msg":"park pickup","src":"<ext-B>","lot":"park-<tenant-domain>","slot":"71","slot_state":"occupied"}
         loader → call_park_events: slot 71, parked_at 06:02:54, ended_at 06:03:07, park_seconds 13,
                  outcome picked_up, parked_by <ext-A>, picked_up_by <ext-B>; the *71 leg row is_deleted='Y'
```

Logs: `~/.pm2/logs/socket-api-out.log-20261011`, `esl-manager-out.log-20261011` and `fs-xml-api-out.log-20261011`.

### f.4 Proven live vs not proven

| Behaviour | Status | Evidence |
|---|---|---|
| Park from the /phone panel, auto and manual slot | **Proven** | logs and events, 2-13 Oct |
| Lot listing (`park-lots`) and strip/board | **Proven** | parks confirmed in the UI; only 2 `park.lots` timeouts since 4 Oct |
| Pickup by `*7x`, cross-agent | **Proven** | 5 cross-agent rows |
| Empty-slot pickup message | **Proven** once | dialplan L4225-4234; `park pickup: nothing parked on that slot` logged 2 Oct 13:24 (a second `*71` tap) |
| Tenant lock (lot from `sip_h_X-Domain`) | **Proven** (positive path) | every park lot equals the token's tenant |
| Owner lock (`token_stamped`), refusal path | **Not proven**: no refusal seen | positive path passes on every park |
| Occupied-slot refusal on the server | **Not proven** live | the UI blocks it first |
| Switch last-resort timeout → parker | **Proven 2 Oct** (v2: `timed_out`, 120 s) | before v3 moved it to 430 s |
| **v3 ring-back** (originate + `uuid_bridge`, retries) | **Not proven** | zero `ring-back` log lines 3-15 Oct; no park since 3 Oct waited ≥ 120 s (longest 117 s) |
| Recording carry-over | **Partly**: `uuid_record … start` returned `+OK Success` on 10 Oct 10:06 | resulting audio file not checked |
| Park report endpoint | Service up; SQL verified on 3 Oct | no browser test in this pass |
| Park of a call the browser placed (PSTN) | **Proven** | all 16 successful parks |
| Park of an extension-to-extension call | **Not proven** | never attempted |
| Park of a call that rang the browser (inbound DID, queue, internal) | **Not proven; expected to fail** without X-cid | §h.1 |
| Park of a campaign call | **Not proven**; expected to work through X-cid | §h.1 |

---

## g) Known gaps and faults (honest list)

1. **Ring-back and owner-lock refusal are unproven live** (§f.4). The ring-back timers are in-memory, so an esl-manager restart drops them.
2. **The loader misses some parks.** `cdr-ingest.field()` reads only the *first* `<transfer_history>` element, but FreeSWITCH writes one element per entry.
   - When the parked leg was bridged or transferred before the park, the park entry is not first, and `park_facts()` returns nothing.
   - Seen on 10 Oct 10:06 in a fourth tenant: the park was logged `reply=+OK`, the recording was carried, and the caller was picked up. That tenant has no `call_park_events` table and no `park_*` columns.
   - A re-park (park → pickup → park again) is lost the same way.
   - **Fix when porting:** read *all* `transfer_history` / `transfer_source` elements.
3. **Park requests have no reply.** A refusal (slot taken, leg not found, owner mismatch, lot full) shows up only as a 12 s "did not confirm Park" in the browser. 5 Oct 10:30 is a real case: `Park: cannot resolve leg … leg=none`.
4. **`held-calls` is unanswered on 695.** Nothing subscribes to `callcenter.held.calls`, so the Parked strip's held half is always empty. socket-api has logged about 10,000 TIMEOUTs since 11 Oct, roughly 2,000-3,000 a day (8 s each), and every open strip triggers one every 5 s.
5. **`*70` parks have no timeout and no ring-back, and are not recorded.** A caller parked by feature code stays until someone picks up or they hang up. The lot shows `parked_by` empty, and the loader writes no `call_park_events` row (§h.3).
6. **Old pickup rows are still visible.** 20 `*7x` rows from before 2 Oct 13:00 still show in call lists, and a few early picked-up calls keep merged rows with destination `*71`. The `--backfill --apply` step appears not to have been run.
7. **Slots are not configurable.** 71-79 and a single lot per tenant are fixed. There are no per-tenant settings, no per-slot announcement, and the hold music is the global default.
8. **Polling, not push.** Each open strip, board or tab sends two NATS requests every 5 s.
9. **The report route has no guard of its own.** `/reports/call-park` is reachable by URL without `reports.IS_SHOW`. The API still scopes to the caller's own company. park-report checks JWT signature and expiry but not logout or revocation.
10. **Dead or misleading code:** `__nextParkSlot` in CallController.ts (L208-237) and the comment at L87-89 describe round-robin, but auto is lowest-free.
11. **The source of truth is split.** socket-api's park lock exists only in the live bundle and the kit patch. `/root/UCAAS/mcm-repos/socket-api` does not contain it, so a rebuild from that source would drop the lock.
12. **Hardcoded ESL credentials.** The dialplan helper's ESL connection details are hardcoded in `call_waiting.py` (stock defaults, localhost-only).
13. **Calls the switch placed to the browser cannot be parked.** The leg resolver can only find calls the browser placed itself, or calls that carry an X-cid. Inbound DID calls, internal calls received and inbound queue calls fail with `cannot resolve leg` (§h.1).
14. **The side test misses `_web` legs, and a blind fallback picks a side anyway** (§h.1b). `isLocalLeg` (`CallController.ts` L835-838) matches `/<ext>@` but not `/<ext>_web@`, `_hw` or `_pN`. When neither side matches, L850 returns `callerUniqueId || calledUniqueId`, which can be the other party's leg. On 695 browser legs are almost always named with the bare extension (`_web` in 7 of 879 CDRs), so this rarely triggers here. On a platform whose browser legs are `<ext>_web@`, it triggers on every park (Unified, 15 Oct: the other company's leg was picked and the tenant lock refused it).
15. **The owner check can accept the wrong leg on an internal call** (§h.1b). It accepts the leg if `sip_from_user`, `dialed_user` or `presence_id` names the asker (L595-612). On an internal call, the caller's leg may carry the callee's `dialed_user` / presence, so a wrongly picked leg can still pass. The result could be a wrong-party park inside one company. Not proven on 695 (no extension-to-extension park was ever tried).
16. **The owner check is optional.** It runs only when `token_stamped` is set (L595). A message published on `callfsevents` without the flag skips it. Make it mandatory.
17. **Suffix handling is inconsistent.** `__normalizeUser` (L3020-3023) strips `_web` and `_hw` but not `_pN`; the owner check's `login()` (L599) strips all three. Normalise in one place.

---

## h) Answers for porting teams

Added 15 Oct 2026, from the same live files as above. `CC` means `/opt/esl-manager/src/controllers/CallController.ts`; `DP` means `/opt/fs-xml-api-1.2.5/dialplan_service.py`. CDR statistics come from the 874 parsed files in `/opt/call-recordings/cdr/processed/` on 15 Oct.

### h.1 How the agent's leg is found from the browser's `sipCallId`

**What esl-manager keeps.** There are two in-memory indexes. Neither one records the browser leg's own SIP Call-ID when the switch placed that leg.

- **`store.bridgeCalls`** (`store.ts` L19, L44-56; also mirrored to a JSON file DB).
  - One row is added on every `CHANNEL_BRIDGE` (`CC` L261-262 → `__onChannelBridge` L4014, `dispatch(addCalls)` L4381-4398). The row is removed on `CHANNEL_UNBRIDGE` (L4408-4417).
  - Fields come from `__getEventInfo` (`CC` L5947-6001), reading the event of the channel that **executed** the bridge (the A-leg):
    - `callerUniqueId` = `Unique-ID`, `callerchannelName` = `Channel-Name`
    - `calledUniqueId` = `Other-Leg-Unique-ID`, `calledchannelName` = `Other-Leg-Channel-Name`
    - `xCid` = `variable_sip_h_X-cid`
    - `sipCallId` = `variable_sip_h_X-cid`, falling back to `variable_sip_call_id`, with any `@host` removed (L5971-5976, `__sipCallId` L6205-6215)
    - `domain` = `__resolveEventDomain` (L1394-1408)
- **`aLegMap`** (`CC` L1275). It is filled on `CHANNEL_CREATE` for **A-legs only**: carrier inbound (L3540-3566) and outbound/originated A-legs (L3925-3950). It stores `sipCallId` (X-cid preferred, else the A-leg's own Call-ID) and `xCid`. B-legs are tracked only under an X-cid key (e.g. L3737, L5309), never under their own Call-ID.

**The resolver** (`CC` L829-859):
1. It matches the sent ID against `bridgeCalls[].{sipCallId, xCid, callerUniqueId, calledUniqueId}`.
2. On a hit, it picks the side whose channel name contains `.invalid` (a browser contact) or `/<owner>@`.
3. On a miss, it tries `aLegMap[].{sipCallId, xCid}`.
4. Otherwise it returns `""`, and `parkCall` logs `Park: cannot resolve leg or domain` (L569-571).

**What the browser sends** (`stage-column.tsx` L45-53; the campaign screen uses the same order in `src/components/dialpad/utils/transcription-request.ts` L89-98):
1. `liveCallData.sip_call_id`;
2. otherwise the SIP header `X-CID` of the session;
3. otherwise the `Call-ID` header.

`liveCallData` is a row of the socket hub's live-calls feed (`useSocketEvents().liveCalls`). It is matched to the session in `src/context/dialpad-context.tsx` L3792-3816: incoming sessions by their **X-CID header**, outgoing sessions by **Call-ID**, and queue rows by `call_uuid`. An incoming session with no X-CID never gets `liveCallData`.

**What a switch-placed browser leg looks like.** When FreeSWITCH calls the browser (a leg towards `…@<random>.invalid`), its Call-ID is generated by FreeSWITCH and is UUID-shaped. In 0 of 165 such CDRs did that Call-ID equal the leg's own UUID or the A-leg's UUID. So the resolver cannot reach it through `callerUniqueId`/`calledUniqueId`.

| Case | Browser leg | Browser sends | Matching record field | 695 result |
|---|---|---|---|---|
| **(a)** browser-placed outbound (PSTN or extension) | A-leg (`sofia/internal/<ext>@<domain>`, JsSIP Call-ID) | its own Call-ID (or the identical `liveCallData.sip_call_id`) | `sipCallId` (the A-leg's Call-ID; no X-cid on these legs); local side = caller via `/<owner>@` | **Proven**: all 16 successful parks (2-13 Oct; 15 recorded events plus the one the loader missed) were this case. The 6 whose agent-leg CDR is still on disk were PSTN calls. Two requests of this shape still failed with `leg=none` (2 Oct 08:04:49, 5 Oct 10:30); cause not found. An extension-to-extension park was never tried. |
| **(b)** inbound DID or internal call ringing the browser, no X-cid | B-leg, FreeSWITCH Call-ID | the FreeSWITCH Call-ID | none: the record holds the caller leg's Call-ID and the two UUIDs | **Not proven; expected to FAIL.** Never attempted: all 23 park requests in the logs (1-13 Oct) carried a 20-char browser Call-ID. 83 of the 165 switch-placed browser legs had no X-cid. |
| **(c)** originate that calls the agent first (click-to-call) | A-leg created by `originate` | the FreeSWITCH Call-ID (or X-cid if set) | works **only if** the agent leg executes the bridge (dialplan `bridge` / `&bridge()`), because then the bridge event's `variable_sip_call_id` is that same Call-ID. It fails if the bridge is done from the other leg or by `uuid_bridge`. | **Not on 695.** `CampaignController.originateCallInternal` (L346-353) dials `group/user_<ext>@<domain>` but nothing calls it. NATS L271 only calls the campaign originate. |
| **(d1)** campaign call (customer dialled first, then queue → agent) | B-leg | `liveCallData.sip_call_id` or the X-CID header = the campaign's call ID | `sipCallId` (X-cid preferred). The campaign originate sets `sip_h_X-cid` and `sip_call_id` (`CampaignController.ts` L50-56), and the X-cid reaches the agent's INVITE (61 of 66 queue browser legs had it). The local side is the `.invalid` leg. | **Not proven** (no campaign park logged); expected to work. |
| **(d2)** inbound queue call (callcenter, no X-cid) | B-leg | FreeSWITCH Call-ID | none | **Not proven; expected to FAIL** (5 of 66 queue browser legs had no X-cid) |

**Plainly:** 695 has the same weakness Unified hit. Park works on 695 only because every real park so far was a call the browser placed itself. A switch-placed browser leg without X-cid is never resolvable.

**Fix** (do this in the port; 695 needs it too; see also §h.1b for the side test, the blind fallback and the owner check):
1. On `CHANNEL_CREATE` for **every** leg, index `variable_sip_call_id` (with `@host` stripped) → `Unique-ID`, and also `variable_sip_h_X-cid` → every leg carrying it. Remove entries on `CHANNEL_DESTROY`.
2. Resolve `sipCallId` against that index first. It gives the browser's own leg directly, with no bridge record or side-guessing needed.
3. If the index misses (for example after a restart), ask the switch: from `show channels as json`, take rows whose `presence_id` is `<ext>@<domain>` or `<ext>_web@<domain>` (or whose `name` holds the user's contact), and keep the one where `uuid_getvar <uuid> sip_call_id` equals the sent ID.
4. Keep the ownership check (`sip_from_user` / `dialed_user` / `presence_id`, `CC` L595-612) after resolution.
5. Simplest browser-side rule: always send the session's **own `Call-ID`** header for park. An X-cid can be shared by the customer leg and the agent leg.

### h.1b The side test, the blind fallback and the owner check (added after the Unified/Acepeak cross-check, 15 Oct)

**Side test** (`CC` L835-838):

```ts
const isLocalLeg = (channelName) => name.includes(".invalid") || (!!owner && name.includes(`/${owner}@`));
```

`owner` is normalised by `__normalizeUser` (L3020-3023, strips `_web` and `_hw`, not `_pN`). A browser leg named `sofia/internal/<ext>_web@<domain>` therefore never matches `/<ext>@`. On 695, the browser's own outgoing leg is almost always `sofia/internal/<ext>@<domain>` (`_web` appears in 7 of 879 processed CDRs), so 695 rarely hits this. On Unified every browser leg is `<ext>_web@`.

**Blind fallback** (`CC` L850): when neither side matches, the resolver returns `hit.callerUniqueId || hit.calledUniqueId`, effectively an arbitrary side of the bridge. This is how a park request can land on the other party's leg (on Unified, 15 Oct 11:41, the other company's leg; the tenant lock refused it). Inside one company the tenant lock cannot catch it.

**Owner check caveat** (`CC` L595-612): the leg passes if any of `sip_from_user`, `dialed_user`, `presence_id` or the channel-name user equals the asker (all with `_web|_hw|_pN` stripped, L599). On an internal call the *caller's* leg may carry the callee's `dialed_user` and presence. So a wrongly picked leg can still pass, and the park would move the wrong party. Not proven on 695.

**Owner check is optional:** it runs only `if (data?.token_stamped)` (L595).

**Fix (for 695 and the ports):**
1. Resolve with the h.1 leg index first.
2. Then the side test with `/<ext>(_web|_hw|_p\d+)?@`.
3. Then `.invalid`.
4. Then **refuse**. Delete the blind fallback.
5. Make `token_stamped` mandatory (refuse without it).
6. Judge ownership from the leg's **own** identity: for a leg the browser opened, its `sip_from_user`; for a leg the switch opened towards the browser, its `dialed_user` / contact user. Not from variables that describe the other party.
7. Normalise suffixes (`_web`, `_hw`, `_pN`) in one helper used everywhere.

### h.2 Tenant resolution and the tenant lock

**Where `sip_h_X-Domain` comes from.**

- **Kamailio** adds `X-Domain: $fd` (the From domain) to every out-of-dialog request from an authorised user device (`/etc/kamailio/include/routing.cfg` L139). So the A-leg a phone or browser opens always carries it.
- **The dialplan sets it again on every route:**

  | Route | Where | How |
  |---|---|---|
  | extension to extension | `DP` L4351 | `set` |
  | park codes | L4214 | `set` |
  | voicemail / special codes | L4176, L4259 | `set` |
  | group / queue / room routes | L4320, L4415 | `set` |
  | PSTN outbound | L4553 | `export`, but `set` when on-net |
  | on-net loopback B-leg | L778 | stamped with the **destination** tenant's domain |
  | inbound DIDs | L5803, L5866, L6021 (`export`), L6044 | |
  | queue callback | L6311 | |
  | campaign | L6493 | |

  The campaign and park-ring-back originates set it themselves (`CampaignController.ts` L54; `CC` L177).
- **Evidence:** every CDR in the sample has `sip_h_X-Domain`, including all switch-placed browser legs (B-legs created by `bridge`). So on 695 the agent leg always carries it.

**What the lock compares** (`CC` L582-590):
- `legDomain` = `uuid_getvar <agentLeg> sip_h_X-Domain`, falling back to the bridge record's `domain`. That fallback (`__resolveEventDomain` L1394-1408) is the bridging channel's `variable_sip_h_X-Domain`, then `variable_domain_name`, then the domain in `Channel-Name` / `Other-Leg-Channel-Name`, and must pass `__isAllowedTrackedDomain` (L1378).
- It is compared, as an **exact string**, with `data.domain`. socket-api stamps that from the login token (`socket.user.domain`).
- The lot is always `park-<legDomain>`, never taken from the request.

**When the agent leg has no X-Domain.** The value falls back to the A-leg's domain from the bridge record. For an internal call that is the same tenant, so it passes.

A refusal ("leg belongs to X, not Y") happens when either:
- the fallback yields something that is not the token's domain string (an IP host, another tenant's domain on a cross-tenant on-net call, or a different spelling: case, port, trailing dot); or
- the resolver picked the wrong leg (h.1), so the domain read is the other party's.

695 never hit this in practice.

**For the port:**
- Normalise both sides (lower-case, strip `:port`) before comparing.
- Read the tenant from the **agent's own leg** after the h.1 resolution, preferring that leg's `sip_h_X-Domain`, then `domain_name`, then `presence_id`'s host.
- Make sure every B-leg towards a user gets the header (FreeSWITCH copies `sip_h_*` from the A-leg onto the B-leg's INVITE; `export` it if your legs lack it).

### h.3 `*70` (feature-code park)

**What it sets** (`DP` L4204-4224): `sip_h_X-Domain`, `company_uuid`, `user_uuid`, `local_call_flag=Y`, `valet_announce_slot=true`, then `answer` and `valet_park park-<domain> auto in 71 79`.

It does **not** set:
- `park_parked_by`, `park_log`, `park_caller_number`, `park_caller_name`, `park_origin_leg`;
- `valet_parking_timeout`, or any `valet_parking_orbit_*`.

No ring-back is scheduled, because esl-manager never hears of the park.

**Timeout.** With `valet_parking_timeout` unset, mod_valet_parking puts **no time limit** on the slot (its timeout defaults to 0, meaning wait until retrieved or hung up). That reading comes from the module source; it was not tested on 695. The caller waits until someone dials `*7x` or hangs up.

**Who is parked.** The channel that runs the route: the person who dialled `*70` themselves, or the transferee when a desk phone blind-transfers a caller to `*70`.

**How it shows up:**
- **Lot feed:** `parked_by` is `''`, the caller shown is the leg's own caller ID, and `seconds` counts from `created_time` (`ParkController.ts` L126-139).
- **Loader:** **not recorded at all.** `park_facts()` keys on a `bl_xfer:valet_park:` transfer record (`cdr_park.py` L60, L114-116). A direct `*70` runs `valet_park` as a dialplan app with no transfer record, and a blind transfer leaves `bl_xfer:*70/…`. Either way there is no `call_park_events` row. This corrects §g.5, which said only that `parked_by` was empty.
- **Usage:** no `*70` use appears in the dialplan logs since late September. Only two September `call_history` rows show `*70`.

**Recommendation for the port:**
1. In the `*70` route set:
   - `park_parked_by` = the transferor (from `Referred-By` / `transfer_source`), or the dialler;
   - `park_log` = `${strepoch}:auto:<ext>`;
   - `park_caller_number` / `park_caller_name`;
   - `valet_parking_timeout` = the same last-resort value as the console path;
   - `valet_parking_orbit_exten=<parker ext>`, `valet_parking_orbit_context=extension`, `valet_parking_orbit_dialplan=XML`.
2. Notify the call manager so it schedules the same ring-back.
3. Make the loader also accept a `valet_park` `last_app` / `current_application` with no transfer record.
4. If you cannot do 1-3, do not offer `*70`.

### h.4 NATS subjects on the live 695 call manager

Sources: `src/controllers/NatsController.ts` (L141-330, L373-519), the live `lib/index.js`, and the NATS monitor (`127.0.0.1:8222/subsz`, `/connz`) on 15 Oct.

**esl-manager subscribes to exactly five subjects:**

| Subject | Pattern | Socket-api events that feed it | What esl-manager does |
|---|---|---|---|
| `callfsevents` | publish, no reply | `add-call-conf`, `remove-call-conf`, `call-seperate`, `merge-call`, `presence`, `call-hangup`, `park-call`, `call-transfer`, `conf-member-control` (relay loop) | L145-180: dispatch by `type` |
| `callcenter.park.lots` | request/reply, reply `{response}` | `park-lots` | L182-199 |
| `cacheevents` | publish | queue add/update/remove (cache events) | L201-224 |
| `transcript.request` | publish | transcription start/stop/restart | L226-255 |
| `campaign-system-events-response` | request/reply | the campaign service's originate requests | L257-300 (replies; also skips its own published results) |

**esl-manager publishes** (no subscriptions):
- `fsevents` (L388);
- `transcript.events`, `transcript.transcript-event`, `transcript.transcript-sentiment` (L395-407);
- `transcript-upload` (L382);
- `campaign-system-events-response` (originate results, L373);
- `callcenter.*` events (L411-519), for example `callcenter.call-bridge`, `callcenter.queue-call-bridge`, `callcenter.call-hold` / `call-unhold`, `callcenter.call-ringing`, `callcenter.conference-update`, `callcenter.call-end`, `callcenter.conference-end`, `callcenter.events`.

**Requests socket-api sends that nobody answers on 695** (live bundle; timeouts counted in `socket-api-error.log*`):

| Subject | Socket event | Timeout | Answered? | Timeouts logged |
|---|---|---|---|---|
| `callcenter.held.calls` | `held-calls` (Parked strip, every 5 s) | 8 s | **No** | 23,346 (4-10 Oct log), 10,182 (11-15 Oct) |
| `callcenter.live.snapshot` | live dashboard rows (`emitSwitchLiveCalls`) | 4 s | **No** | 1,092 and 649 |
| `callcenter.monitor` | `call-monitor` (listen / whisper / barge / takeover; also the strip's "Take") | 10 s | **No** responder | 0, because nobody used it since 4 Oct |
| `callcenter.park.lots` | `park-lots` | 8 s | **Yes**, esl-manager | 2 (5 and 9 Oct) |

The only other subscriber under `callcenter.` is campaign-api, on the wildcard `callcenter.>`. It consumes the published events and never replies (no `held.calls`, `monitor` or `live.snapshot` handler in its bundle).

The `callcampaign.*`, `user.*` and `chat.*` requests that socket-api sends are answered by other services and play no part in Park.

**For the port:** answer `park.lots` (request/reply) and accept `park-call` (fire-and-forget today; better as request/reply with `{ok, slot, error}`). Only build `held.calls`, `monitor` and `live.snapshot` if you ship those features. Otherwise remove the `held-calls` poll from the strip.

---

## How to rebuild on another stack (checklist)

**Switch**
- [ ] Load `mod_valet_parking`. Use one lot per tenant, named `park-<tenant-domain>` or equivalent, never shared.
- [ ] Dialplan for internal users: `*71`–`*79` → check `valet_info` first. Empty → play "no call parked" and hang up. Occupied → `valet_park <lot> <slot>`. Set the tenant header and `answer` first. `*70` is optional (`valet_park <lot> auto in 71 79`).
- [ ] Make sure your SIP proxy passes `*7x` through unchanged.

**Call manager (ESL + message bus)**
- [ ] `park-lots(tenant)` → `valet_info`, then per slot `uuid_getvar` the caller and `park_*` vars. Reply `{ok, lot, rows:[{slot, uuid, caller_number, caller_name, seconds, pickup, parked_by}]}`.
- [ ] `park-call(sipCallId, ext, tenant, slot?)`:
  - find the agent's own leg by **that leg's own SIP Call-ID**, indexed for every leg at CHANNEL_CREATE (§h.1), with a `show channels` fallback;
  - check `sip_h_X-Domain` against the tenant and the leg owner against the extension;
  - find the partner (`signal_bond`/`bridge_uuid`);
  - check the slot is free (never `valet_park` into an occupied slot);
  - `uuid_setvar_multi` the `park_*` facts and `valet_parking_timeout`/`orbit_*` on the partner;
  - optionally move the recording;
  - `uuid_transfer <agent> -bleg 'valet_park:<lot> <slot>' inline`;
  - kill the agent's leg.
- [ ] **Return a result** (ok, slot or error) to the browser. 695 does not, and its UI has to guess.
- [ ] Ring-back:
  - a timer (default 120 s) checks the caller is still parked, rings the parker's registered devices with `originate … &park()` and `uuid_bridge`s them to the caller;
  - retries every 60 s, 4 times in all;
  - keeps the switch's own valet timeout as the last resort.
  - Persist the timers, or rebuild them from `park_log` on restart.

**Hub / API**
- [ ] Authenticated socket (or HTTP) endpoints `park-call` and `park-lots`. Take tenant and extension **from the verified token only**.
- [ ] Report endpoint `GET /park/report?days=N`, tenant from the token, response shape as in §b.6.

**Records**
- [ ] Table `call_park_events` (§d.1), one row per park, keyed `(call_uuid, seq)`.
- [ ] Derive the rows from the parked leg's CDR: **all** `transfer_history` entries plus `park_log`. Outcomes: `uuid_br` → picked_up, `bl_xfer:<ext>/extension` → timed_out, still in `valet_park` at hangup → abandoned, otherwise ended.
- [ ] Add `park_count`, `park_seconds` and `park_outcome` on the call row. Hide the `*7x` pickup legs from call lists.

**Front end**
- [ ] Park dialog: an auto/`*71`-`*79` field, a 9-tile grid (available / in use / selected), occupied tiles disabled, a Park Call button.
- [ ] Park button enabled only for one connected, non-conference call.
- [ ] Parked list (/phone `?view=parked`), full board and report page. Poll the lot every 5 s, or better, push changes. Pick up = dial `*7x` from the user's own phone, with a 4 s double-tap guard.

**Test before calling it done**
- [ ] Park of each call type: browser-placed PSTN, browser-placed extension, inbound DID ringing the browser, internal call received, inbound queue call, campaign call, click-to-call (§h.1).
- [ ] Auto park, manual slot, occupied-slot refusal, pickup by a colleague, self pickup, and caller hang-up while parked.
- [ ] Ring-back answered, ring-back unanswered (the caller stays parked), and the last-resort timeout.
- [ ] A park after an earlier transfer (the case 695's loader misses).
- [ ] An inbound queue call parked.
- [ ] A cross-tenant attempt refused.
- [ ] Recording audio continuous across the park.
