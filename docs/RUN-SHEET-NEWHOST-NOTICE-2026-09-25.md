# Run sheet — the recording notice on the NEW backend host, 25 September 2026

**Host: `104.131.68.96` (`mcm-backend-new`, hostname `Unified-Backend`), as root.**

**NOT AUTHORIZED. The owner has not decided.** This page exists so that when they
do, nothing has to be worked out under time pressure. **I have never connected to
that host** — the file was handed to me as bytes on 215, which is strictly safer
than access and is how it should stay until there is a reason otherwise.

---

## Why this is one patch and not the two that shipped on 181

On 181 this went out as two: the async fix on 23 Sep, then the `_nolocal_`
correction on 24 Sep. **Between them there was a window in which the colon form was
live, and every call placed in that window had its call record destroyed** — 22 of
them, unparsable, still on that host when it went away.

The new host carries **neither** form, so there is no migration and no reason to
reproduce that window. **One patch, the correct spelling from the start, no
intermediate state.**

---

## What it fixes — two faults, two lines

1. **The announcement blocks.** It runs inline in the answer hook and holds the leg
   for the length of the clip, racing the bridge hand-off. On 181 that wedged 14 real
   sessions, the oldest four days old — and two more inside a 53-minute window when
   the host was restarted but not yet patched. `playback::<path>` makes the switch
   queue it instead.
2. **The notice fires on the agent's leg too.** Plain `export` propagates *and* sets
   locally, so the agent hears the customer's notice and their own phone sticks in
   it — ten agent legs were found wedged that way. `_nolocal_` sends it to the
   carrier leg only.

Both established from the FreeSWITCH 1.10.12 source of the running build, cited in
the patcher's own docstring. **The customer still hears the notice; the inbound
branch is untouched and asserted so.**

---

## Fingerprints, measured not assumed

| | md5 | bytes |
|---|---|---|
| the file as handed to me | **`7fce152a`** | **301,687** |
| **expected after the patch** | **`248c9bf2`** | **302,981** |
| `patch_recording_notice_v2.py` | *(see step 1)* | |

**Re-pin the before-fingerprint on the host at the moment of applying.** This page
is a record of what I proved on 215, not a promise about that machine — and the file
I was given is a copy taken at 14:23 on 25 Sep.

## What I proved, on 215, against those exact bytes

```
  --check              both anchors found once, inbound control present 3 times
  --apply              7fce152a -> 248c9bf2, 301,687 -> 302,981 bytes
  second/third --apply already applied, file unchanged        (idempotent)
  python               parses
  _nolocal_ form 2 · colon form 0 · playback:: 2 · MCM_RECORDING_NOTICE_V2 2
  OLD blocking form 0 · CONTROL company_licence_count 2
  behaviour suite      17 checks passed, plus the control
```

**Four guard controls, all firing:**

| Given | It does |
|---|---|
| 181's final file (already has the **colon** form) | **refuses**, exit 2 — *"that host needs the xml-safe correction, not this"* |
| a file already patched by this patcher | `already applied`, writes nothing |
| a file that is not the target | **refuses**, exit 2, names the missing anchor |
| the **unpatched** new-host file given to the test suite | suite **FAILS** — so it cannot pass on an unpatched file |

That last one is the important control: a suite that passes either way proves nothing.

---

## The steps, when it is authorized

```bash
cd /root/s8-newhost && md5sum patch_recording_notice_v2.py test_recording_notice_async.py
```
```bash
D=$(systemctl show fs-xml-api -p ExecStart --value | grep -oE '/[^ ]*dialplan_service\.py'); echo $D; md5sum $D; stat -c'%s bytes' $D
```
Expect **`7fce152a`**, **301,687 bytes**. **If it differs, stop** — that file was
copied at 14:23 today and the host has been live since 07:45.

```bash
cp -p $D $D.PRE-NOTICEV2-$(date +%Y%m%d-%H%M%S)
```
```bash
cd /root/s8-newhost && cp $D ./probe.py && python3 patch_recording_notice_v2.py --apply ./probe.py && python3 test_recording_notice_async.py ./probe.py $D | tail -3 && rm -f ./probe.py*
```
Expect **`17 behaviour checks passed, plus the control.`**

```bash
cd /root/s8-newhost && python3 patch_recording_notice_v2.py --check $D && python3 patch_recording_notice_v2.py --apply $D
```
```bash
md5sum $D; stat -c'%s bytes' $D; python3 -c "import ast,io;ast.parse(io.open('$D',encoding='utf-8').read());print('parses OK')"
```
**Expect `248c9bf2` and 302,981 bytes.** If it still reads `7fce152a`, nothing was
written.

```bash
systemctl restart fs-xml-api && sleep 5 && systemctl is-active fs-xml-api
```
**Do not skip the restart** — without it the patch sits on disk doing nothing.
Then confirm the service start time is **newer** than the file's mtime.

Then **one real outbound call**, and check the newest CDR parses:
```bash
ls -1t /opt/call-recordings/cdr/*.xml 2>/dev/null | head -1 | while read f; do python3 -c "import xml.etree.ElementTree as E,sys
try: E.parse(sys.argv[1]); print('PARSES')
except Exception as e: print('FAILS: '+str(e))" "$f"; done
```
**This host has no damaged records**, so unlike 181 there is no old pile to confuse
the reading: every CDR there should parse, before and after.

## Rollback — one line

```bash
cp -p $D.PRE-NOTICEV2-* $D && systemctl restart fs-xml-api && systemctl is-active fs-xml-api
```

---

## Two things this does not cover

1. **S8-1, the security fix, is for `campaign-api` and is a separate change.** Its
   staged copy was on 181 and is gone; it needs re-pinning against the new host's
   bundle before it can be offered at all.
2. **This host is older than our oldest snapshot** — 301,687 bytes against 311,269.
   **So other fixes are missing from it besides this one**, and nobody has
   enumerated which. The orchestrator is putting that to the owner as its own item.
   **Do not read "the notice is fixed" as "the switch is current".**
