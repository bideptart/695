# Call recordings not reaching storage — diagnosis

**Date:** 2026-09-18
**Author:** VoIP Engineer
**Row:** F7 / B-NEW-1
**Status:** diagnosed, **no change applied anywhere**. Proposal only.

---

## Which host every piece of evidence came from

All switch-side and uploader evidence in this document was gathered on
**`104.194.8.181`**, `hostname` = **`reliablesite`**, over SSH as root.

Identified behaviourally, not by name, per the ground rules:

```
hostname                                   -> reliablesite
hostname -I                                -> 104.194.8.181 172.17.0.1 172.18.0.1
docker ps                                  -> mcm-freeswitch (safarov/freeswitch) Up 8 days (healthy)
fs_cli -x 'show registrations' | tail -1   -> 1 total.
fs_cli -x 'show channels'      | tail -1   -> 16 total.      <- live calls in progress
```

`142.93.121.121` (the `mcm-new` ssh alias) was **not touched and not used as
evidence for anything**. The API-side evidence (`/var/www/prod/default-api`) also
came from `104.194.8.181`, which is where the ground rules place the API runtime.

Everything below is read-only: `ls`, `stat`, `find`, `grep`, `df`, `journalctl`,
`systemctl status`, `docker exec … cat/grep`, `/proc/<pid>/environ`. No file was
written, moved or deleted; no service restarted; no recording setting changed; no
test call placed.

---

## TASK 1 — How bad is it right now

### Headline: this is **not** an incident. It is a partial, ~2% data-loss defect.

The auditor's B-NEW-1 premise — "recorded calls are not reaching object storage"
— **is false as a general statement, and I am contradicting it with evidence.**
Recordings *are* uploading, in volume, today. A minority strand.

### The numbers

| Measure | Value | How |
|---|---|---|
| Call recordings on disk, `/opt/call-recordings/tmp` | **16** `.wav` | `find … -name '*.wav'` |
| …plus `tmp/unresolved/` | **5** `.wav` | same |
| Total stranded | **21** | |
| Size of the whole `tmp` tree | **14 MB** | `du -sh` |
| Oldest stranded | 2026-09-01 11:57 (in `unresolved/`) | `find -printf '%T+'` |
| Newest stranded | **2026-09-18 10:41** | same |
| `.uploaded` markers in `tmp` | **0** | `find … -name '*.uploaded'` |
| **Recordings uploaded AND linked, last 14 days** | **666 distinct call uuids** | `journalctl -u recording-upload.service` |
| Uploaded and linked **today** (18 Sep) | **124** | same, grouped by day |
| New strandings per day | 9 (16 Sep), 4 (17 Sep), 3 (18 Sep) | `tmp` mtimes |
| **Effective loss rate** | **~16 of 682 ≈ 2.3%** | 16 stranded vs 666 linked |

Per-day uploads for the last 8 days: 25, 3, 2, 93, 57, 211, 151, 124.

### Disk — no pressure of any kind

```
/dev/mapper/vg0-root   935G   63G   826G   8%  /          <- /opt is on this fs
inodes                 61,011,072 total, 599,781 used (1%)
```

`/opt/call-recordings` in total is **1.1 GB** (cdr 359 MB, storage/voicemail
750 MB, tmp 14 MB). The stranded set grows at roughly **3–9 files, ≈1–3 MB per
day**. At the worst observed rate, 826 GB is **hundreds of years** of headroom.

F7's "mcm-new has only ~20 G free" figure is from a different, retired machine and
does not apply to this host. The auditor was right about that.

**No calls are failing from disk pressure.**

```
grep -ci 'no space left' freeswitch.log freeswitch.log.1   -> 0  and  0
   control: grep -c 'New Channel' freeswitch.log          -> 5,915   (log and grep work)
dmesg | grep -iE 'no space|I/O error'                     -> 4 hits, all
   "pci 0000:01:00.0: VF BAR 0 … can't assign; no space" at boot — PCI BAR
   allocation, nothing to do with the filesystem
systemctl --failed                                        -> 1 unit (see below)
```

### Has anything already been lost?

**Nothing has been rotated, truncated or zero-byte.**

- `find /opt/call-recordings/tmp -name '*.wav' -size -1k` → **no results**. No
  truncated or empty files.
- The uploader is explicitly written never to delete on failure — `rm -f "$path"`
  appears only after `"success":true`, and `upload_recording.lua` contains no
  `os.remove` at all. Re-read both today; that is still true.
- Failures that did upload but could not link (8 distinct uuids in 14 days, cause
  `"No call with that id was found yet"`, a race with the call-log writer) were
  **kept** and **all 8 later linked successfully**. Zero orphans on disk.

**One real deletion path does exist, and it is by design:**
`/opt/recording-upload.sh` lines 90–95 delete any recording under
`MIN_SIZE=4096` bytes as silence. In 14 days that discarded **107 distinct call
recordings**. At the recorder's rate (~32 kB/s for a two-channel 8 kHz wav)
4096 bytes is about **0.13 seconds** — a WAV header and essentially no audio. I
judge this to be correct behaviour, but it is a deletion of customer data and
the owner should know it happens.

**One stranded file is a duplicate, three are the only copy.** For
`e8f27d09-…`, the A-leg of the same call (`65acd2dd-…`) *did* upload and link
successfully, so that audio is safe and the stranded file is a second copy. For
`51ea6d8b-…`, `827a6ec5-…` and `f957dda9-…` the parent never uploaded — those are
the only copy. The other twelve have no sibling upload either.

### Secondary finding, unrelated to the strandings

```
systemctl --failed  ->  cdr-ingest.path  failed (Result: unit-start-limit-hit)
                        since Fri 2026-09-18 05:49:13 UTC
```

The *path* unit (fire-on-CDR-close) is dead. The **timer is healthy** —
`cdr-ingest.timer` active since 10 Sep, firing every 10 s, and the last
`cdr-ingest.service` run at 18:36:40 completed with `failed (retry): 0`. So CDRs
are still being ingested; the box simply lost its low-latency trigger and is
running on the 10-second poll. Worth a separate row; it is **not** the cause of
the strandings (see below — the missing CDRs are missing from the *filesystem*,
not merely un-ingested).

### Verdict on Task 1

**Do not treat this as an incident.** No disk risk, no ongoing loss of live
calls, no rotation, no truncation. It is a correctness and retention defect
affecting roughly 2% of recorded calls, with ~3 new cases a day. It can wait for
a normal change window.

---

## TASK 2 — Root cause

### First: the F7 lead is **confirmed as a fact and refuted as a cause**

The tracker's lead was that `upload.lua` reads an undefined `fs_upload_url`, and
that `fs_put_call_logs` is undefined so the write-back cannot run.

Tested against the config **inside the running container**, not a file on the
repo host:

```
docker exec mcm-freeswitch grep -c fs_upload_url      /etc/freeswitch/scripts/config.lua  -> 0
docker exec mcm-freeswitch grep -c fs_put_call_logs   /etc/freeswitch/scripts/config.lua  -> 0

CONTROLS, same file, same command:
  grep -n fs_media_api_addr   -> 4:fs_media_api_addr = "http://127.0.0.1:3000/api/media";
  grep -c fs_internal_key     -> 1
  grep -c zzz_bogus_marker    -> 0        (a name I invented; proves 0 is reachable)
```

So the two zeros are real absences, not a mis-aimed grep. **The variables are
genuinely undefined.**

**But they are undefined in a code path that is deliberately dead.** The
in-container Lua uploader was retired on 13 Sep and replaced by a host-side
sweeper. `upload_recording.lua`'s own header says why, and the switch container
proves the first reason:

```
docker exec mcm-freeswitch command -v curl   -> (nothing)   "NO CURL"
   control, same shell:  command -v sh -> /usr/bin/sh ; /usr/bin/fs_cli present
```

The container has no `curl` and no CA bundle, so it cannot upload at all. The
files that read `fs_upload_url` / `fs_put_call_logs` are `upload.lua` and
`functions.lua` — **neither is invoked by the live dialplan or appears in the
switch log.** The script the dialplan actually registers is
`upload_recording.lua`, which does no network I/O whatsoever.

**Conclusion: gaps 1 and 3 in row F7 are true statements about dead code. Fixing
them would change nothing. They should be closed as WONTFIX-or-delete, not
fixed.** This is exactly the trap F7 itself documents — a reference is not a use.

### What actually runs

```
/etc/systemd/system/recording-upload.timer   enabled, active, every 60 s
/etc/systemd/system/recording-upload.service -> bash /opt/recording-upload.sh --apply
/opt/recording-upload.sh                     mtime 2026-09-13 13:18:00, 255 lines
```

Its three steps are the same presigned flow F7 proved works: `POST
/api/media/direct/upload/url` with the internal bearer → `PUT` to Wasabi →
`POST /api/internal/call-recording` to link. All of it on the host, which has
curl 8.5.0 and a CA bundle.

The last run before I looked (18:22:11) ended:

```
done. ok=0  skipped(no CDR yet)=16  failed=0
  [c2730941-…] SKIP — no company_uuid found in CDRs (kept for retry)
  [d6e5cda1-…] SKIP — no company_uuid found in CDRs (kept for retry)
  … one line per stranded file, every minute, for days
```

### The actual root cause

`company_for()` (lines 59–84) must find the owning company before it can upload.
It has exactly two sources, tried in order:

1. `"$TMPDIR/$uuid.wav.company"` — a sidecar written by the `upload_recording.lua`
   hangup hook, which the dialplan registers as
   `api_hangup_hook=lua …/upload_recording.lua ${uuid} <company_uuid>`
   (`dialplan_service.py:3646`).
2. `<company_uuid>` inside a CDR XML whose filename contains the **recording's own
   uuid** (`processed/a_$uuid.cdr.xml`, `$CDRDIR/a_$uuid.cdr.xml`,
   `processed/*$uuid*.cdr.xml`).

Both sources are keyed on **the uuid in the .wav filename**. `start_record.lua`
names the file after the channel it runs on:

```lua
local uuid = session:get_uuid()
local path = "/opt/call-recordings/tmp/" .. uuid .. ".wav"
api:execute("uuid_record", uuid .. " start " .. path .. " both")
```

**The failure is that for these 16 files, the uuid in the filename is not a uuid
either source knows about.**

Proof that the success path runs entirely on source 2 — the CDR — and that the
stranded files have no CDR to run on:

```
12 most recent SUCCESSFUL uploads:  a_<uuid>.cdr.xml carries <company_uuid>  -> 11 of 12
                                    (the 12th carries it in <uuid>.cdr.xml)
all 16 STRANDED files:              a_<uuid>.cdr.xml                          -> no-file, 16/16
```

Same test, same directory, same grep. The zero has its control.

The 16 split into two classes. Evidence from a single pass over both FreeSWITCH
logs (`freeswitch.log` + `freeswitch.log.1`), matching all 16 uuids at once — the
same pass returns non-zero for six of them, which is the control that the search
works:

**Class A — 9 files named after a WebRTC callee leg** (`sofia/internal/
<token>@<token>.invalid`, the contact a browser softphone registers):

```
2aca0c30  hook=0 notice=0 startrec=0  chan=sofia/internal/0vdo0srl0h@0vdo0srl0h.invalid
51ea6d8b  hook=0 notice=0 startrec=0  chan=sofia/internal/knlsy388z7@knlsy388z7.invalid
827a6ec5, 9684462e, ae6febe5, b322fb98, c2730941, e8810fdf, e8f27d09, f957dda9 — same shape
```

No dialplan ever executed on those channels, so no hangup hook was set and no
sidecar was written. `mod_xml_cdr` writes a callee-leg CDR **without** the `a_`
prefix and **without** `company_uuid` — that channel variable is only ever set on
the A-leg. The company *does* exist, one hop away, in `a_<call_uuid>.cdr.xml`:
`company_for()` simply never follows `<call_uuid>` from the callee CDR to the
A-leg CDR.

**Class B — 6 files named after the A-leg** (`sofia/internal/1000@<domain>`):

```
1695b571  hook=1 notice=0 startrec=1
552e747c  hook=1 notice=0 startrec=1
8bc68a2d  hook=1 notice=0 startrec=1
ab552026  hook=2 notice=0 startrec=1 ondemand=2
d6e5cda1  hook=2 notice=0 startrec=1 ondemand=2
dc9b4d62  hook=2 notice=0 startrec=1 ondemand=2
```

The hook **was** registered with the correct company uuid — the log line is
literally `set(api_hangup_hook=lua /etc/freeswitch/scripts/upload_recording.lua
d6e5cda1-… a5bd159a-…)`. But **no `[upload_recording]` notice was ever logged for
any of them**, and no A-leg CDR was ever written for that uuid — not in
`processed/`, not in `cdr/`, and not in `cdr/skipped/` (checked all three;
`skipped/` holds 449 files, none matching, and none of them carry `company_uuid`
at all). So both sources are empty and the file can never be placed.

Control for "the hook does fire normally": 193 `[upload_recording] recording for
<uuid> (N bytes) left in … for the uploader` notices in the current log, plus 36
`is only N bytes` notices. The mechanism works — it just did not run for these
six. The channels also have no `Hangup` / `Session … Ended` line of their own,
while other channels at the same second hang up and close normally, so these legs
left the switch by some route that ran neither the hangup hook nor the CDR writer.

**What I could not determine:** exactly which command created the nine
callee-leg-named .wav files. `start_record.lua` demonstrably did **not** run on
them — of 232 `start_record.lua` EXECUTE lines in the log, **none** is on a
`.invalid` channel (they are on `sofia/internal/1000`, `sofia/inbound/…` etc.).
`dual_leg_record.lua` is never invoked (`grep -c dual_leg_record
dialplan_service.py` → 0, and 0 in the log; control: `start_record` → 1 in the
dialplan, 232 in the log). `api_on_answer` on the agent legs runs
`cc_answer_stamp.lua`, which contains no recording call. `uuid_record` API calls
are not logged at the running log level (`grep -c uuid_record` → 0 in the current
log), so the creating command is simply not visible. My best hypothesis is
`recording_follow_transfer=true` (set at `dialplan_service.py:3644` and `:3377`)
re-attaching the record bug to the surviving leg, but **I did not prove it and it
should not be written down as fact.**

That uncertainty does not block the fix: the fix below repairs the *linking*,
which is where the data is lost, regardless of which leg produced the file.

### Liveness of what I read

| Artefact | File mtime | Process start | Verdict |
|---|---|---|---|
| `/opt/recording-upload.sh` | 2026-09-13 13:18:00 | oneshot, ran 18:22:11 today | running this file |
| `/opt/fs-xml-api-1.2.5/dialplan_service.py` | 2026-09-18 14:52:40 | 2026-09-18 14:52:39 | **1 s apart — NOT separable by timestamp** |
| `dist/routers/mediaRoute.js` | 2026-09-14 14:10:45 | default-api pid 489869, 2026-09-18 14:20:06 | process is newer ✓ |

For `dialplan_service.py` I am explicitly **not** claiming the on-disk file is
what is running. The file was written in the same second the service started, so
the timestamp test is useless here, and I did not probe the service
behaviourally. Everything I concluded about the dialplan is corroborated by the
switch log — which shows what the running service actually emitted — rather than
by the file alone.

---

## TASK 3 — The proposed fix (written, NOT applied)

Two changes. **Change 1 fixes the ongoing loss and is the one to make.**
Change 2 is a one-off backfill and needs a decision.

### Change 1 — teach the sweeper to follow the call

**Host:** `104.194.8.181` (`reliablesite`)
**File:** `/opt/recording-upload.sh`, function `company_for()`, after the existing
CDR loop at line 82 and before `return 1`.

Add a third resolution step: if no sidecar and no same-named CDR carried a
company, read `<call_uuid>` out of the recording's own CDR and look the company
up in the **A-leg** CDR for that call.

```bash
  # A recording can be named after a leg that never ran the dialplan (a WebRTC
  # callee leg). Its own CDR has no <company_uuid> - that variable is set on the
  # A-leg only - but it does carry <call_uuid>, which names the A-leg CDR.
  local own="$CDRDIR/processed/$uuid.cdr.xml" parent pfile found
  if [ -f "$own" ]; then
    parent=$(grep -oE '<call_uuid>[0-9a-f-]{36}' "$own" | head -1 | cut -d'>' -f2)
    if [ -n "$parent" ] && [ "$parent" != "$uuid" ]; then
      pfile="$CDRDIR/processed/a_$parent.cdr.xml"
      if [ -f "$pfile" ]; then
        found=$(grep -oE '<company_uuid>[0-9a-f-]{36}' "$pfile" | head -1 | cut -d'>' -f2)
        if [ -n "$found" ]; then
          PARENT_CALL_UUID="$parent"
          echo "$found"; return 0
        fi
      fi
    fi
  fi
```

and in `upload_one()`, link against the parent call when one was resolved, since
the call-log row is keyed on the A-leg:

```bash
  local link_uuid="${PARENT_CALL_UUID:-$uuid}"
  # …  -d "{\"call_uuid\":\"$link_uuid\",\"company_uuid\":\"$company\", … }"
```

`PARENT_CALL_UUID` must be reset to empty at the top of each `upload_one()` call
so it cannot leak between files.

**Why this and not something in the dialplan.** The real defect is upstream — a
recording is produced under a leg uuid that nothing else in the system knows. But
the dialplan is on the critical path of every live call and I will not propose a
change there off a diagnosis alone, especially when the producing command could
not be identified. The sweeper is a `oneshot` unit with a 60-second timer that
touches no call; it is the safe place to make recordings findable. The dialplan
question should be its own row.

**Effect, measured against the files that exist now:** recovers **4 of the 16**
stranded recordings (`51ea6d8b` → `c0c32426…`, `827a6ec5` → `c0c32426…`,
`e8f27d09` → `1b3974fd…`, `f957dda9` → `22f04778…`) and every future Class A
case. The remaining 12 have no CDR anywhere and are untouched — they stay on
disk, which is the current behaviour.

**No new retrieval path is created.** The audio lands in the same Wasabi prefix
`<company_uuid>/recording/<file>` behind the same routes as the other 666. See
the permission section below.

**Rollback:**

```bash
cp -a /opt/recording-upload.sh /opt/recording-upload.sh.bak-parentcdr-$(date +%Y%m%d-%H%M%S)
# to revert:
cp -a /opt/recording-upload.sh.bak-parentcdr-<stamp> /opt/recording-upload.sh
bash -n /opt/recording-upload.sh          # syntax check before and after
```

No restart is needed — `recording-upload.service` is `Type=oneshot` and re-reads
the script on every tick, so rollback takes effect within 60 seconds. Nothing
else on the box is touched. The change cannot delete anything: the only `rm` in
the script still sits behind `"success":true`.

The edit should be made by a patch script that refuses to run unless
`return 1` appears exactly once in `company_for()` and the anchor line is
matched exactly once, per the project's patch-script rule, and it must be a
no-op if already applied.

### Change 2 — backfill the 12 that have no CDR (needs the owner's decision)

For the six Class B files the company uuid is **recoverable from the switch log**
— the `set(api_hangup_hook=… <uuid> <company_uuid>)` line names it. A one-off
script could read the log, write the `<uuid>.wav.company` sidecar, and let the
existing sweeper do the rest with no code change at all.

I am **not** proposing to run this without a decision, because it writes files
into the recording directory and links audio to customer call records from a log
scrape. It is a judgement call about how much to trust a log line, and it is the
owner's, not mine. The three remaining files (`2aca0c30`, `9684462e`, `b322fb98`,
`e8810fdf` and the `unresolved/` five) have no company evidence anywhere I found
and are not recoverable by any automatic means.

### How to verify with a real call, after Change 1

The switch's own rule: a passing script proves nothing, a call does.

1. **Before** — record the baseline:
   `ls /opt/call-recordings/tmp/*.wav | wc -l` and
   `journalctl -u recording-upload.service --since -1h | grep -c 'OK — stored and linked'`.
2. **The call that must work** — place one inbound call to a DID belonging to a
   company with recording on, and have it answered by a **WebRTC softphone**, not
   a desk phone. That is the Class A shape; a desk-phone call already works today
   and would prove nothing.
3. Hang up, wait 120 s (30 s min-age + one 60 s tick + margin).
4. **Expected:** `journalctl -u recording-upload.service -n 40` shows
   `[<uuid>] OK — stored and linked` for that call, and the `.wav` is **gone**
   from `/opt/call-recordings/tmp/`.
5. **Expected in the product:** the call appears in that company's call log with
   a playable recording, and the file is fetchable at
   `GET /api/media/<company_uuid>/recording/<file>` **with** a signed-in session
   that holds `reports.action.call_recording_listen`.
6. **The control call that must NOT change** — place a second call to a company
   with recording **off**. Expected: no `.wav` in `tmp` for it, no journal line
   for it, and it still bridges and completes normally. Without this control,
   step 4 only proves that something uploaded, not that the gate still holds.
7. **The control that the fix did not widen anything** — re-run the same
   `GET /api/media/<company_uuid>/recording/<file>` with a signed-in session that
   does **not** hold the permission. Expected **403**. See the caveat below.
8. **Regression watch for 24 h:** `ls /opt/call-recordings/tmp/*.wav | wc -l`
   should trend down, not up, and `systemctl status recording-upload.service`
   must stay `status=0/SUCCESS`.

---

## Does the permission gate actually hold?

The brief asks this plainly, so here it is plainly.

**The route carries the guard, and the guard is in the running process:**

```
/var/www/prod/default-api/dist/routers/mediaRoute.js   mtime 2026-09-14 14:10:45
default-api pid 489869                                 started 2026-09-18 14:20:06   ✓ newer

line 27:  mediaRoute.get("/:uuid/:type/:file_name", AuthMiddleware,
            RequirePermission("reports.action.call_recording_listen",
              { when: req => String(req.params?.type ?? "").trim().toLowerCase() === "recording" }), …)
line 37:  const DIRECT_PUBLIC_TYPES = new Set(["fax", "video_recording"]);   // recording NOT in it
controls: RequirePermission occurrences -> 1 ; AuthMiddleware -> 6 ; zzz_bogus_marker -> 0
```

**But the guard has a mode switch, and its default is to let everything
through.** From the header of `dist/middlewares/PermissionGuard.js`:

> `PERMISSION_ENFORCE` unset / `"report"` → log "would have refused", **let it
> through**. `PERMISSION_ENFORCE=enforce` → answer 403. **Report is the default
> on purpose.**

So the presence of `RequirePermission` on the route is *not by itself* a gate.
I checked the setting:

- `/var/www/prod/default-api/.env` line 104 → `PERMISSION_ENFORCE=enforce`.
- `.env` mtime 2026-09-15 17:34, process start 2026-09-18 14:20 — the running
  process started after this file was written.
- It does **not** appear in `/proc/489869/environ` (63 entries), which is
  expected: this app loads `.env` through dotenv into `process.env` at runtime,
  not through the systemd/pm2 environment.
- **Behavioural control that `.env` really is loaded into `process.env`:**
  `PRIVATE_CALL_SECRET` lives in that same `.env` and nowhere in `/proc/environ`
  either, yet `PrivateCallAuth` accepts the sweeper's bearer token — 666
  successful `POST /api/media/direct/upload/url` calls in 14 days prove that
  value reaches `process.env`. The same loader supplies `PERMISSION_ENFORCE`.

**So: yes, on the evidence I have, the gate holds — enforce mode is configured in
the file the running process loaded, and the route carries the guard in the
running dist.** My proposed fix adds no new retrieval path; it puts more objects
behind the same two routes.

**What I did NOT do, and what is therefore not proven:** I did not mint a token
and attempt the fetch with and without the permission. That attack-plus-control
proof is what would actually close P0-5, it needs a real session token, and it is
the Security owner's job, not mine. Read this section as "the configuration is
right and is live", not as "I broke in and could not get the file".

**One thing worth a separate look, which my fix does not create and does not
worsen:** `directTypeGuard` accepts `PRIVATE_CALL_SECRET` as a bearer token for
*any* media type, recordings included. That secret is `fs_internal_key` in
`/etc/freeswitch/scripts/config.lua`, a world-readable file inside the switch
container. Anyone with read access to that container can fetch any company's
recordings through `/api/media/direct/…`. That is a pre-existing property of the
running system, not a consequence of anything proposed here, and it deserves its
own row.

---

## What I could not check, and why

- **Which command creates the callee-leg-named .wav files.** `uuid_record` API
  invocations are not logged at the running log level (0 occurrences), and the
  three candidate scripts are all ruled out by direct evidence. Raising the log
  level or running `fs_cli -x 'show channels'` against a live recorded call would
  settle it; both were out of scope tonight (no mutations, no test calls).
- **Whether `dialplan_service.py` on disk is the code in the running process.**
  File mtime and process start are 1 second apart, so the timestamp test cannot
  separate them, and I did not run the `POST 127.0.0.1:9000/v1/dialplan` probe.
  Every dialplan conclusion here rests on the switch log instead.
- **The end-to-end permission proof** (fetch with and without
  `call_recording_listen`) — needs a minted token; belongs to Security.
- **Whether the 12 unrecoverable recordings correspond to real customer calls
  the customer expects to find.** That needs the tenant call-log tables, which I
  did not query.
- **`api3` / `api4`.** Not examined. Everything here is about `104.194.8.181`.

---

## Proposed row states

| Row | Now | Proposed | Why |
|---|---|---|---|
| **B-NEW-1** | OPEN | **OPEN — rewrite** | Its premise ("recordings are not reaching object storage") is contradicted: 666 uploaded and linked in 14 days, 124 today. The true defect is ~2.3% stranding from company-uuid resolution. |
| **F7 gap 1** (`fs_upload_url`) | OPEN | **close as dead code** | Confirmed undefined with controls, in a path that has had no `curl` to use since 13 Sep and is invoked by nothing. |
| **F7 gap 3** (`fs_put_call_logs`) | OPEN | **close as dead code** | Same. |
| new | — | **OPEN** | `cdr-ingest.path` failed since 18 Sep 05:49; the 10 s timer is carrying it. |
| new | — | **OPEN** | `/api/media/direct/` accepts the switch's shared secret for `recording`, and that secret is world-readable in the container. |

**Nothing in this document is CONFIRMED. I am the builder; that word is the
Auditor's.** No change has been applied to any host.
