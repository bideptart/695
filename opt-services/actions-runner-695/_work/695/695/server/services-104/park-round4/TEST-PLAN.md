# Call Park, round 4 — live test plan (written, NOT run)

Run this after `apply-park-round4.sh --apply` and after the portal build with `HELD_CALLS_FEED = false` is on staging. You need:

- two people in one company (here **A** = ext 1000, **B** = ext 5806), each signed in to `/phone` in a browser;
- a desk phone or softphone on B (`_p1`) for case 4;
- one person in a second company (**C**) for case 9;
- a mobile phone for the PSTN legs.

Write down the start time of each case (UTC) so the logs and rows can be matched.

**Watch the logs while testing** (on the server):

```
tail -F /root/.pm2/logs/esl-manager-out.log | grep -a --line-buffered 'Park:'
tail -F /root/.pm2/logs/fs-xml-api-out.log  | grep -a --line-buffered 'park'      # *70 cases only
```

**Rows.** The loader runs every minute (`cdr-ingest.timer`) and needs the call's CDRs, so check about 1-2 minutes **after the call has ended**. Replace `<db>` with the company's schema (`mcm_<company id>`):

```sql
SELECT id, seq, slot, parked_by, caller_number, parked_at, park_seconds, outcome, picked_up_by
FROM <db>.call_park_events WHERE parked_at > UTC_TIMESTAMP() - INTERVAL 30 MINUTE ORDER BY id DESC LIMIT 10;
SELECT id, destination_number, park_count, park_seconds, park_outcome, is_deleted
FROM <db>.call_history WHERE start_stamp > UTC_TIMESTAMP() - INTERVAL 30 MINUTE ORDER BY id DESC LIMIT 10;
```

**Log lines.** In the lines below, `<leg>` and `<partner>` are uuids. Every successful park logs the following, in this order:

```
Park: leg <leg> is <ext>'s own (<how found>, owner by <field>)
Park: partner <partner> of <leg> -> lot=park-<domain> slot=7x owner=<ext> timeout=430s recording=<carried|none> reply=+OK
```

`<how found>` is one of:

- `index:call-id+owner`
- `index:call-id+.invalid`
- `index:x-cid+.invalid`
- `bridge+owner`
- `bridge+.invalid`

**Picking up.** A colleague picks up from the Parked tab or by dialling `*7x`.

**Pass rule for every case.** A case passes only if all of these hold:

- the expected party hears hold music;
- the parker's call ends;
- the right lines are logged;
- the `call_park_events` row is exactly as listed.

---

### 1. A PSTN call placed from the browser

**Steps**

1. A dials the mobile from `/phone`. The mobile answers.
2. A presses Park and chooses auto.
3. B picks it up from the Parked tab.

**Expected log**

- `is 1000's own (index:call-id+owner, owner by sip_from_user)`;
- then `partner … slot=71 owner=1000 … reply=+OK`.

**Expected row**

- `seq=1 slot=71 parked_by=1000 caller_number=<mobile> outcome=picked_up picked_up_by=5806`;
- `park_seconds` is about the time it waited.
- The call's `call_history` row has `park_count=1 park_outcome=picked_up`.

**Fail if** the mobile is not on hold music, or nothing is logged within 12 s ("did not confirm Park").

### 2. Extension to extension, parked by the CALLER

**Steps**

1. A calls B (ext 5806) from `/phone`. B answers in the browser.
2. A presses Park.
3. Someone picks up.

**Expected log**

- `is 1000's own (index:call-id+owner, owner by sip_from_user)`;
- `partner <B's leg> of <A's leg> … owner=1000`.

**Expected row:** `parked_by=1000`, `caller_number` = 5806 (the person parked is B), `outcome=picked_up`.

**Fail if** A is the one who hears hold music.

### 3. Extension to extension, parked by the CALLEE (new in round 4)

**Steps**

1. A calls B. B answers in the browser.
2. **B** presses Park.

**Expected log**

- `is 5806's own (index:call-id+.invalid, owner by dialed_user)`;
- `partner <A's leg> of <B's leg> … owner=5806`.

**Expected row:** `parked_by=5806`, `caller_number` = 1000, then the outcome of the pickup.

**Fail if** you see `Park: cannot resolve leg` (round 3 behaviour), or if B ends up parked.

### 4. Wrong-party guard: internal call, park by the callee on a desk phone

**Steps**

1. A calls B. B answers on the **desk phone** (`5806_p1`) and also has `/phone` open.
2. B presses Park in the browser on that call, if the browser shows it. The point is that a request naming A's call must never park B.

**Expected:** one of two outcomes.

- **A is parked.** The log says `partner <A's leg>` and `owner by dialed_user`.
- **Nothing is parked.** The log says `Park: refused, no leg of <id> is 5806's own: …`, listing each leg tried with its owner. The browser shows "did not confirm Park" after 12 s.

**Fail if** B (the asker) is parked. That is what the round 3 code did in the harness (scenario S3c).

**Row:** in the first outcome, as in case 3; otherwise none.

### 5. Campaign call

**Steps**

1. Start a progressive or predictive campaign with A as the agent.
2. When a lead answers and reaches A, A presses Park.

**Expected log**

- `is 1000's own (index:x-cid+.invalid, owner by cc_agent)`. If the browser sent its own Call-ID, the log says `index:call-id+.invalid`.
- `partner <lead leg> … owner=1000`.

**Expected row:** `parked_by=1000`, `caller_number` = the lead's number.

**Fail if** you see `Park: refused, leg … belongs to +1…, not 1000`. That is the round 3 refusal (scenario S4).

### 6. Internal queue call

**Steps**

1. From a third phone in the company, call a queue that rings A.
2. A answers in the browser and presses Park.

**Expected log:** `is 1000's own (index:call-id+.invalid, owner by cc_agent)`.

**Expected row:** `parked_by=1000`, `caller_number` = the calling extension.

**Fail if** you see `cannot resolve leg`.

### 7. Park after a transfer (the loader fix)

**Steps**

1. The mobile calls the company DID and reaches A, **or** A calls the mobile.
2. A transfers the call to B (attended or blind). B answers.
3. B presses Park.
4. A picks it up.

**Expected log:** B's park, as in case 3 or case 1.

**Expected row:** one row, `parked_by=5806`, `outcome=picked_up`. Round 3 wrote **no row** here, because the park was not the first `transfer_history` entry.

**Also:** the call's `call_history` row has `park_count=1`.

### 8. esl-manager restart while a call is parked (ring-back rebuilt)

**Steps**

1. Park a call as in case 1. Leave it parked.
2. About 30 s later, run `pm2 restart esl-manager`.
3. Leave A's browser signed in and do not pick up.

**Expected log after the restart**

```
Park: leg index rebuilt (N legs, M call-ids)
Park: ring-back for <partner> (slot 71, 1000) scheduled by connect: attempt 1 in ~90s
Park: ring-back timers rebuilt (connect): 1 parked, 1 scheduled, 0 skipped
```

About 120 s after the park:

```
Park: ring-back 1/4 for <partner> -> 1000_web
```

A's phone rings with "Parked: <caller>". Answer it.

**Expected row:** `outcome=picked_up`. The pickup is by the ring-back, so `picked_up_by` is the parker or empty.

**Fail if** nothing rings at about 120 s. Round 3 dropped the timer on restart, and only the 430 s switch fallback remained.

### 9. Cross-tenant refusal

**What it checks:** the browser cannot name another company's call. socket-api stamps the tenant from the token. This test proves the call manager refuses on its own.

**Steps**

1. While C (company 2) is on a call, take C's call ID from the esl-manager log line `CHANNEL_CREATE … ` or from the `Park:` lines of a park attempt.
2. On the server, publish a park request for that call ID as company 1's A. Use the same message socket-api sends, with A's domain:

   ```
   node -e 'const {connect,JSONCodec}=require("/opt/esl-manager/node_modules/nats");(async()=>{const nc=await connect({servers:process.env.NATS});nc.publish("callfsevents",JSONCodec().encode({type:"park-call",sipCallId:process.argv[1],conferenceOwner:"1000",domain:process.argv[2],token_stamped:true}));await nc.flush();await nc.close()})()' '<C call id>' '<company 1 domain>'
   ```

   Run it with `NATS` set to the `SERVER` value from `/opt/esl-manager/.env`. **Do not paste the value into notes.**

**Expected log:** either of these.

- `Park: refused, no leg of <id> is 1000's own: …`
- `Park: refused, leg <uuid> belongs to <company 2 domain>, not <company 1 domain>`

**Expected row:** none. C's call carries on untouched.

**Same command, without the token:** send it again without `token_stamped`. The log must show `Park: refused, the request names nobody from a login (token_stamped=no …)`.

**Fail if** C's call is parked.

### 10. `*70` according to the option chosen

**`--star70=facts`**

1. On a desk phone, B blind-transfers a mobile call to `*70`. The mobile hears the slot number and then hold music.
2. Check the fs-xml-api log: `park … parked_by=5806 … facts=yes`.
3. Within 30 s the esl-manager log shows `Park: ring-back for <uuid> (slot 7x, 5806) scheduled by sweep: attempt 1 in ~120s`.
4. The Parked tab shows `Parked by: <B>`.
5. Do not pick up. B's devices ring at about 120 s.
6. Either answer, or let all 4 attempts pass. After 430 s the caller goes to B's extension or voicemail.

**Expected row:** `slot=7x parked_by=5806`, outcome `picked_up` or `timed_out`.

**Fail if** there is no row, no ring-back, or the call stays parked beyond 430 s.

**`--star70=remove`**

1. A dials `*70` (or transfers a test call to it).
2. The caller hears "I'm sorry… the call cannot be completed as dialled" and is hung up.
3. Check the fs-xml-api log: `park by *70 refused: feature code withdrawn`.

**Expected row:** none.

**Fail if** anyone is parked.

**Neither option:** `*70` behaves exactly as before. Both options leave `*71` pickup working. Check `*71` on an empty slot: you hear the "no calls waiting" prompts.

### 11. Parked strip no longer asks for held calls (portal)

**Steps**

1. With the new portal build on staging, open `/phone` → Parked for 2 minutes.
2. Run: `grep -c 'callcenter.held.calls' /root/.pm2/logs/socket-api-error.log` before and after.

**Expected**

- The count does not grow because of this browser. It falls overall once every browser has reloaded (Ctrl+Shift+R).
- No "On hold" card and no Take button appear in the strip.

### 12. Regressions to re-check once

These two fixes were written into the source by the baseline step.

**Merge of a received call**

1. A receives a call and places a second one.
2. A presses Merge.

**Expected:** the log shows `[merge-incoming] SIP Call-ID … is leg …` (when needed) and `Creating conference …`, and the conference appears on `/phone`.

**Conference room**

1. Merge a PSTN call and an internal call.
2. The merged conference must appear on `/phone` with its members. This is the 5 Oct fix.

---

**If any case fails:** run `bash server/services-104/apply-park-round4.sh --restore <STAMP>`. The STAMP was printed by `--apply`. Then keep the esl-manager log lines of the failed case for the report.
