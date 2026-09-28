# Run sheet — the switch fix (S8-2), 23 September 2026

**Host: 181 (`104.194.8.181`), as root. Nothing here runs on 215.**

Everything is staged at **`/root/s8-switch/`**. I cannot run these — my session
refuses writes to running production — so you run them and I read the results.

---

## Read this first — what it does and does not do

**It stops NEW calls wedging.** As of 23 Sep 11:42 there are none left to clear —
the container restart removed them — so the "it will not clear existing ones"
warning below is now history rather than a live caveat. Keep reading it anyway:
it is exactly why this fix still matters.

That is not a guess. The proof is already on the box: `fs-xml-api` was restarted on
**22 Sep at 10:55:10**, and real stuck sessions created on **19, 20 and 21
September are still alive today**. A restart has already happened since they formed
and cleared none of them. A dialplan change decides what a *new* call is told to
do; it cannot reach a call already inside a running announcement.

**Clearing the 17 that are already stuck is a separate decision I have not asked
you for.** A cleared call cannot be brought back. Do not let it ride along on this.

**This file serves the dialplan for every call on the platform.** If it is wrong,
every call is wrong. That is why the rollback is one line and why step 8 matters.

---

## What it fixes

Two faults in the outbound recording notice, both in the same two lines:

1. **The announcement blocks.** It runs inside the call's answer step and holds it
   for the length of the clip, racing the moment the two halves of the call are
   joined. Written `playback::<file>` instead of `playback <file>`, the switch
   queues it and plays it from the call's own thread. Nothing is left to race.
2. **The agent hears it too, and sticks in it.** `export` copies the instruction to
   *both* ends of the call, so the agent placing it plays the customer's notice —
   the exact thing the code's own comment says it was arranged to avoid. Ten agents'
   own phones were found stuck this way. `nolocal:` sends it to the customer's leg
   only.

Both established from the FreeSWITCH 1.10.12 source of the build actually running
here, not inferred from behaviour.

**The customer still hears the notice.** That is the whole point of the compliance
path and it is unchanged — the patch's 15 tests assert it, and the inbound branch,
which has never wedged, is not touched at all.

---

## Step 0 — baseline, so you can prove it worked

**The baseline is now clean, and that makes this much easier to read.** The
FreeSWITCH container was restarted at **11:42:13 UTC on 23 Sep**, with your
approval, to recover a dead event socket. That cleared every wedged channel —
the 14 real ones and the 29 dead rows. Measured at 11:55: **0 rows, 0 real
sessions, 0 orphans**, against controls that fire (an invented uuid returns
`false`; `fs_cli` answers with its version).

So you are no longer watching a number stop growing from 17. **You are watching
it stay at zero.** If wedged sessions reappear after this deploy, the fix did not
work — which is a far sharper test than the one I wrote this morning.

```bash
docker exec mcm-freeswitch fs_cli -x "show channels count"
```

```bash
cd /root/s8-switch && python3 stuck_channel_report.py 2>&1 | tail -20
```
This changes nothing. Note that `show channels` on this box lists dead rows as
well as live calls, so the raw count is never the measure — at the last reading
before the restart, 29 of 46 rows were sessions that no longer existed.

---

## Step 1 — check the files are the ones I tested

```bash
cd /root/s8-switch && sha256sum *.py
```
Expect `f7acfae710432795…` (patch), `7a3eb924455a9f4e…` (test), `fd0959deafd6c5c6…` (report). **If any differs, stop.**

## Step 2 — check the target has not moved

```bash
D=/opt/fs-xml-api-1.2.5/dialplan_service.py; sha256sum $D; stat -c'%s bytes, mtime %y' $D
```
Expect **`b3ecd55ffacfed8a…`**, **310231 bytes**, mtime **2026-09-21 14:02:59**.
**If it differs, stop and tell me** — someone has changed the switch since 11:40
today and everything below was proven against those exact bytes.

## Step 3 — your own rollback copy, before anything is written

```bash
cp -p /opt/fs-xml-api-1.2.5/dialplan_service.py /root/s8-switch/dialplan_service.py.PREDEPLOY-$(date +%Y%m%d-%H%M%S) && ls -l /root/s8-switch/dialplan_service.py.PREDEPLOY-*
```

## Step 4 — dry run on a copy; the live file is not touched

```bash
cd /root/s8-switch && cp /opt/fs-xml-api-1.2.5/dialplan_service.py ./probe.py && python3 patch_recording_notice_async.py --apply ./probe.py && python3 test_recording_notice_async.py ./probe.py /opt/fs-xml-api-1.2.5/dialplan_service.py | tail -3 && rm -f ./probe.py*
```
Expect `applied; backup: …` and **`15 behaviour checks passed, plus the control.`**
The control is the important half: the same checks must **fail** on the unpatched
file, which is what proves the test is testing the fix.

## Step 5 — apply

```bash
cd /root/s8-switch && python3 patch_recording_notice_async.py --check /opt/fs-xml-api-1.2.5/dialplan_service.py
```
Expect `check ok: both anchors found once, inbound control present 3 times; nothing written`.

```bash
cd /root/s8-switch && python3 patch_recording_notice_async.py --apply /opt/fs-xml-api-1.2.5/dialplan_service.py
```
Expect `applied; backup: /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-recording-notice-async-<timestamp>`.

## Step 6 — the fingerprint that proves it landed

```bash
D=/opt/fs-xml-api-1.2.5/dialplan_service.py; sha256sum $D; stat -c'%s bytes' $D; python3 -c "import ast,io;ast.parse(io.open('$D',encoding='utf-8').read());print('python parses: OK')"
```
**Expect `242348d23ca4dc2c…` and `311269 bytes`.** That is the byte-for-byte result
I proved on 215. **If it still reads `b3ecd55f…`, nothing was written and the deploy
did not happen.** The file must also parse — it is Python, and a broken file here
stops every call on the platform.

```bash
D=/opt/fs-xml-api-1.2.5/dialplan_service.py; for m in 'nolocal:execute_on_answer' MCM_RECORDING_NOTICE_ASYNC company_licence_count; do printf '%-34s %s\n' "$m" "$(grep -c "$m" $D)"; done; printf '%-34s %s\n' 'OLD BLOCKING FORM' "$(grep -c 'execute_on_answer=playback /etc' $D)"
```
Expect **2, 2, 2, and the old form 0**. `company_licence_count` at 2 is the control
— it proves the search works, so the 0 means something.

## Step 7 — restart the switch's dialplan service

```bash
systemctl restart fs-xml-api && sleep 5 && systemctl is-active fs-xml-api && systemctl show fs-xml-api -p ActiveEnterTimestamp --value
```
Expect `active` and a timestamp from just now.

```bash
D=/opt/fs-xml-api-1.2.5/dialplan_service.py; echo "file:    $(date -r $D '+%F %T')"; echo "process: $(systemctl show fs-xml-api -p ActiveEnterTimestamp --value)"
```
**The process must be NEWER than the file.** If it is older, the restart did not
pick up the patched file and the fix is on disk but not running.

## Step 8 — prove calls still work, within the first minute

```bash
journalctl -u fs-xml-api --since '2 minutes ago' --no-pager | tail -30
```
Then make one ordinary call — any call, inbound or outbound — and confirm it
connects. **This is the step that catches a broken dialplan.** If calls are failing,
roll back immediately; do not investigate first.

## Step 9 — the measurement that proves the fix worked

```bash
cd /root/s8-switch && python3 stuck_channel_report.py 2>&1 | tail -20
```
Compare with step 0, which is now **zero**. **Any wedged session appearing after
this deploy means the fix did not work** — there are none left over to confuse the
picture. Give it a few hours of real traffic before calling it good.

**And the restart is the argument for doing this at all.** A restart clears the
symptom and touches nothing that causes it: the announcement still runs inline in
the answer hook and still blocks, and `export` still arms the agent's own leg.
Without this patch the channels wedge again, and the only remedy is once more to
drop every live call on the platform. That is what the alternative costs, and it
has now been paid once.

---

## Rollback — one line, any time

```bash
cp -p /root/s8-switch/dialplan_service.py.PREDEPLOY-* /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api && systemctl is-active fs-xml-api
```
The patch also leaves its own `.bak-recording-notice-async-*` beside the target.
Either restores the exact bytes running now.

---

## Afterwards, separately, and only if you decide to

**Nothing to reap — this decision has gone away.** The 17 stuck calls were cleared
by the 11:42 container restart, so `stuck_channel_reaper.py` is not needed for
this batch and **should not be run**. I have deliberately not staged it. It stays
written for the next time, and if wedged sessions ever build up again it is the
non-outage remedy — but it ends live calls irreversibly, so it needs its own
explicit yes on its own day.

---

## Status after you run this

**DEPLOYED — not CONFIRMED, and not LIVE VERIFIED.** A second party has to verify
it from the live files, and it is not LIVE VERIFIED until a real outbound call is
placed and the person on the other end confirms they heard the notice. Your test
numbers are `+12135107512` → `+917867869278`; that call is worth making **after**
this is in, because six of the stuck calls on the box are that exact number.

---

## Digest convention, and the file has moved since — 24 Sep 2026

**Convention agreed with the programme orchestrator: md5, first 8 characters.**
Earlier pages here use sha256. They are not in conflict: for
`dialplan_service.py` on 24 Sep, sha256 `38905f2ac33c885f` **is** md5 `a4a70acb`,
measured on the same file in the same second. Quoting one against the other is how
somebody declares a mismatch that does not exist.

**The file has changed again since this deploy** — mtime now **2026-09-24
07:18:13**, md5 **`a4a70acb`**, 351,806 bytes, by another lane. **Our fix survived
intact:** `nolocal:execute_on_answer` 2, `MCM_RECORDING_NOTICE_ASYNC` 2, against a
`company_licence_count` control of 2. That is the fourth change to this file in
four days.
