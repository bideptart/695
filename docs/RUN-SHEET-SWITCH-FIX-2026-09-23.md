# Run sheet — the switch fix (S8-2), 23 September 2026

**Host: 181 (`104.194.8.181`), as root. Nothing here runs on 215.**

Everything is staged at **`/root/s8-switch/`**. I cannot run these — my session
refuses writes to running production — so you run them and I read the results.

---

## Read this first — what it does and does not do

**It stops NEW calls wedging. It will NOT clear the ones already stuck.**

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

```bash
docker exec mcm-freeswitch fs_cli -x "show channels count"
```
Write the number down. And the one that actually matters, real sessions only:

```bash
cd /root/s8-switch && python3 stuck_channel_report.py 2>&1 | tail -20
```
This changes nothing. `show channels` on this box lists dead rows as well as live
calls — about two thirds of them are dead — so the raw count is not the measure.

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
Compare with step 0. **The existing stuck calls will still be there — that is
expected, not a failure.** What proves the fix is that the number **stops growing**
over the next few hours. New calls should no longer join them.

---

## Rollback — one line, any time

```bash
cp -p /root/s8-switch/dialplan_service.py.PREDEPLOY-* /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api && systemctl is-active fs-xml-api
```
The patch also leaves its own `.bak-recording-notice-async-*` beside the target.
Either restores the exact bytes running now.

---

## Afterwards, separately, and only if you decide to

The 17 calls already stuck stay stuck. `stuck_channel_reaper.py` ends them. It is
off by default, needs `--reap`, and shares its rules with the report so what is
shown and what is acted on cannot drift. **A reaped call cannot be restored.** I
have deliberately not staged it with this deploy, and I would let the fix run for a
few hours first — if the count stops growing, that confirms the diagnosis before
anything irreversible happens.

---

## Status after you run this

**DEPLOYED — not CONFIRMED, and not LIVE VERIFIED.** A second party has to verify
it from the live files, and it is not LIVE VERIFIED until a real outbound call is
placed and the person on the other end confirms they heard the notice. Your test
numbers are `+12135107512` → `+917867869278`; that call is worth making **after**
this is in, because six of the stuck calls on the box are that exact number.
