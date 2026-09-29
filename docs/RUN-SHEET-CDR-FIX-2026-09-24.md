# Run sheet — the call-record fix (S8-8), 24 September 2026

**Host: 181 (`104.194.8.181`), as root. Staged at `/root/s8-switch/`.**

**This goes BEFORE the security fix.** The security fix closes a hole that has never
once fired. This one is destroying real call records at roughly **eleven a day**, and
it has been doing so since 23 September 12:50.

---

## What went wrong, in one paragraph

My switch fix set a channel variable called `nolocal:execute_on_answer`. FreeSWITCH
writes channel variable names into the call record **as XML tag names**, and a colon
there means "namespace" in XML. Because that namespace is not declared, the whole
call record becomes unreadable. The audio is captured; nothing can attach it to a
call.

**22 call records, all unreadable.** All 22 are separate calls — **10 of which never
even connected**, because the variable is set when dialling starts, not when someone
answers.

---

## What the fix is, and why it is not a rename

FreeSWITCH accepts **two spellings** of that prefix, handled identically in its own
source at two places (`switch_channel.c:1326` and `:1282`). Switching to the
underscore form, `_nolocal_execute_on_answer`:

- **the customer still hears the notice** — the clean name still reaches the carrier leg
- **the agent still does not** — the hook matches from the start of the name, so neither form triggers it
- **and the call record parses** — no colon, so a valid tag name

Proven both ways: `<nolocal:execute_on_answer>` raises `unbound prefix`;
`<_nolocal_execute_on_answer>` parses.

---

## Step 1 — the files are the ones I tested

```bash
cd /root/s8-switch && md5sum patch_recording_notice_xml_safe.py test_recording_notice_async.py
```
Expect **`7078aea1…`** and **`b22cdc89…`**. If either differs, stop.

## Step 2 — the target has not moved

```bash
D=/opt/fs-xml-api-1.2.5/dialplan_service.py; md5sum $D; stat -c'%s bytes, mtime %y' $D
```
Expect md5 **`a4a70acb`**, **351806 bytes**. That file has changed **four times in
four days**. **If it differs, stop and tell me** — the expected result below will be
wrong.

## Step 3 — your rollback copy, before anything is written

```bash
cp -p /opt/fs-xml-api-1.2.5/dialplan_service.py /root/s8-switch/dialplan_service.py.PRE-CDRFIX-$(date +%Y%m%d-%H%M%S) && ls -l /root/s8-switch/dialplan_service.py.PRE-CDRFIX-*
```

## Step 4 — dry run on a copy; the live file is untouched

```bash
cd /root/s8-switch && cp /opt/fs-xml-api-1.2.5/dialplan_service.py ./probe.py && python3 patch_recording_notice_xml_safe.py --apply ./probe.py && python3 test_recording_notice_async.py ./probe.py /opt/fs-xml-api-1.2.5/dialplan_service.py | tail -3 && rm -f ./probe.py*
```
Expect `applied; backup: …` and **`17 behaviour checks passed, plus the control.`**

## Step 5 — apply

```bash
cd /root/s8-switch && python3 patch_recording_notice_xml_safe.py --check /opt/fs-xml-api-1.2.5/dialplan_service.py
```
Expect `check ok: the colon form occurs exactly twice; nothing written`.

```bash
cd /root/s8-switch && python3 patch_recording_notice_xml_safe.py --apply /opt/fs-xml-api-1.2.5/dialplan_service.py
```

## Step 6 — the fingerprint that proves it landed

```bash
D=/opt/fs-xml-api-1.2.5/dialplan_service.py; md5sum $D; stat -c'%s bytes' $D; python3 -c "import ast,io;ast.parse(io.open('$D',encoding='utf-8').read());print('python parses: OK')"
```
**Expect md5 `93843be2` and 352140 bytes.** If it still reads `a4a70acb`, nothing was
written. The file must also parse — it is Python, and a broken one stops every call.

```bash
D=/opt/fs-xml-api-1.2.5/dialplan_service.py; printf 'underscore form: %s\ncolon form (must be 0): %s\ncontrol: %s\n' "$(grep -c '_nolocal_execute_on_answer' $D)" "$(grep -c 'nolocal:execute_on_answer' $D)" "$(grep -c company_licence_count $D)"
```
Expect **2**, **0**, and the control **2**.

## Step 7 — restart the dialplan service

```bash
systemctl restart fs-xml-api && sleep 5 && systemctl is-active fs-xml-api && systemctl show fs-xml-api -p ActiveEnterTimestamp --value
```
Then confirm the process is **newer** than the file:
```bash
D=/opt/fs-xml-api-1.2.5/dialplan_service.py; echo "file:    $(date -r $D '+%F %T')"; echo "process: $(systemctl show fs-xml-api -p ActiveEnterTimestamp --value)"
```

## Step 8 — make one real outbound call, and check the record

This is the step that proves it. Place one outbound call from a recording-enabled
company, then:

```bash
ls -1t /opt/call-recordings/cdr/*.xml 2>/dev/null | head -3 | while read f; do printf '%s  ' "$(basename $f)"; python3 -c "import xml.etree.ElementTree as E,sys
try: E.parse(sys.argv[1]); print('PARSES')
except Exception as e: print('FAILS: '+str(e))" "$f"; done
```
**The newest file must say `PARSES`.** The 22 older ones will still say FAILS — that
is expected, they are the existing damage and this fix does not repair them.

---

## Rollback — one line

```bash
cp -p /root/s8-switch/dialplan_service.py.PRE-CDRFIX-* /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api && systemctl is-active fs-xml-api
```

---

## What this does NOT do

1. **It does not repair the 22 damaged records.** They are intact on disk and
   mechanically repairable. Separate job — a fix that also migrates data is two
   changes wearing one coat.
2. **It does not fix `cdr-ingest` exiting status 0 while reporting `inserted: 0,
   unparsable: 22`.** That is the more dangerous defect, it is not mine, and
   **this fix hides it** — the pile stops growing while the silent success remains.
   It is tracked as its own item *above* this one for that reason.
3. **It is not the cause of the wider recording gap.** 22 records over two days
   cannot account for roughly 54 missing in one day.

Status afterwards: **DEPLOYED**, not CONFIRMED. Section 7 audits it.

---

## The before-picture, captured 2026-09-24 12:36:47 UTC

The testing team is running eleven tests on the live platform today, and **two of
them are expected to fail: a recording reaching Call History, and an announced call
appearing in Call History at all.** Those two are the before-picture for this fix.
When it lands, the same two tests re-run are the after-picture — a cleaner proof
than anything measurable from a log, and it costs the testers nothing extra.

So this is the state to compare against, pinned rather than remembered:

| | |
|---|---|
| CDR files in `/opt/call-recordings/cdr` | **22** |
| containing `<nolocal:execute_on_answer>` | **22** |
| **parsing cleanly** | **0** |
| failing to parse | **22** |
| newest damaged file | `a_0bba3d82…` at **2026-09-24 12:08:19** |

| The target, re-pinned at 12:36 | |
|---|---|
| `dialplan_service.py` | md5 **`a4a70acb`**, **351,806 bytes**, mtime 2026-09-24 07:18:13 |
| the colon form (the defect) | **2** |
| the underscore form (the fix) | **0** |
| CONTROL `company_licence_count` | **2** |

| The staged fix | |
|---|---|
| `patch_recording_notice_xml_safe.py` | md5 **`7078aea1`** |
| `test_recording_notice_async.py` | md5 **`b22cdc89`** |

### What success looks like afterwards

1. **The newest CDR written after the restart parses.** The 22 older ones still
   fail — they are the existing damage and this fix does not repair them. **Judge
   the newest file, not the directory total.**
2. **The colon form reads 0 and the underscore form reads 2** in the live file.
3. **The two failing tests pass on re-run**, which is the proof that matters,
   because it is measured from the customer's side of the product rather than from
   my grep.

**Re-pin the before-fingerprint at the moment of the go-ahead, not from this page.**
That file has moved four times in four days and this table is already minutes old
by the time you read it.
