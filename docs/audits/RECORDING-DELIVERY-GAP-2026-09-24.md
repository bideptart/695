# Call recording delivery gap — read-only diagnosis

Host for every piece of evidence below: **104.194.8.181** (`ssh mcm-api-new`,
hostname `reliablesite`), measured 2026-09-24 12:10–12:40 UTC.
Nothing was written, moved, restarted or applied on 181.

---

## Answer in one paragraph

The gap survives scrutiny and is **much worse than the claim**, but the claim's
number is upside down: at the 13 companies whose stored `recording` setting is
`automatic.enabled=true, value="all"`, only **30.9 %** of answered calls in the
last 7 days carry a recording — so 28 % looks like the *delivered* rate that was
reported as the *missing* rate. The real missing rate is **69.1 %** on the
orchestrator's own definition and **79.3 %** on a stricter one, and I could not
reproduce 28 % under any definition I tried. The single broken hop is **not**
storage, **not** the uploader and **not** the switch's recorder — it is the
**policy resolution in the router**: since the `MCM_POLICY_PERSON_FALLBACK`
change of 20 Sep 2026, `effective_recording_policy()` in
`/opt/fs-xml-api-1.2.5/dialplan_service.py` reads the *person's* recording node
before the company's, and **59 of the 65 users at those 13 companies carry the
factory-default node `{"automatic":{"label":"All","value":"all","enabled":false}}`**,
which resolves to `"off"` and silently overrides the company's "record all".
The router's own log proves it: in the last 24 hours it resolved recording
`off` on 361 of 389 decisions, **313 of them with `"source":"user"`**. The
missing-rate by day has a cliff exactly at that change — 11.1 % missing on
20 Sep, 83.9 % on 21 Sep. The 55 stranded files in
`/opt/call-recordings/tmp` are real, do go back to 1 September, and are a
**separate and much smaller residue** with two further distinct causes (a CDR
XML poisoned by a `nolocal:` channel variable since 23 Sep 12:35, and older
files whose company can never be resolved because the uploader only looks on
disk). Those 55 files account for at most ~1.6 % of the gap.

---

## The chain, in the system's own vocabulary

| # | Hop | What actually does it | Host / command |
|---|---|---|---|
| 1 | Decide | `effective_recording_policy()` / `company_recording_policy()` / `should_record()` in `/opt/fs-xml-api-1.2.5/dialplan_service.py`; 11 call sites, inbound **and** outbound | 181 `grep -n "recording_actions(\|should_record(" /opt/fs-xml-api-1.2.5/dialplan_service.py` |
| 2 | Stored key | `<tenant_db>.company_settings` row `section='recording'`, JSON `automatic.enabled` + `automatic.value`; person override in `mycountrymobile_db.users.settings.recording`; fallback to the `Company Default` row of `<db>.user_template` | 181 `mysql -N -B` |
| 3 | Emit | `recording_actions()` sets `recording_follow_transfer=true`, `api_hangup_hook=lua upload_recording.lua ${uuid} <company_uuid>`, then `lua start_record.lua` | 181 `sed -n 4217,4246p …/dialplan_service.py` |
| 4 | Record | `/etc/freeswitch/scripts/start_record.lua` → `uuid_record <uuid> start /opt/call-recordings/tmp/<uuid>.wav both` | 181 `cat /etc/freeswitch/scripts/start_record.lua` |
| 5 | Bind mount | container `mcm-freeswitch` binds `/opt/call-recordings -> /opt/call-recordings` rw | 181 `docker inspect -f '{{range .Mounts}}…' mcm-freeswitch` |
| 6 | Name the owner | `upload_recording.lua` (hangup hook) writes **only** `<uuid>.wav.company`. It uploads nothing — the container has no CA bundle and no curl | 181 `cat /etc/freeswitch/scripts/upload_recording.lua` |
| 7 | CDR | `mod_xml_cdr` writes `a_<uuid>.cdr.xml` (A-leg) and `<uuid>.cdr.xml` (B-leg) into `/opt/call-recordings/cdr` | 181 `cat /etc/freeswitch/autoload_configs/xml_cdr.conf.xml` |
| 8 | Ingest | `/opt/cdr-ingest.py --apply`, `cdr-ingest.timer` every ~10 s → `<tenant_db>.call_history`; files move to `cdr/processed`, `cdr/skipped`, `cdr/poison` | 181 `systemctl status cdr-ingest.service` |
| 9 | Move | `/opt/recording-upload.sh --apply`, `recording-upload.timer` every 60 s: resolve company (sidecar → CDR XML) → `POST 127.0.0.1:3000/api/media/direct/upload/url` → presigned `PUT` to Wasabi → `POST 127.0.0.1:3000/api/internal/call-recording` | 181 `cat /opt/recording-upload.sh` |
| 10 | Mark delivered | `default-api` `dist/controllers/Recording/index.js` UPDATEs `<db>.call_history.recording_file` matching `xml_cdr_uuid` / `b_leg_uuid`, then `bridge_uuid` | 181 `grep -n "No call with that id was found yet" -B40 …/Recording/index.js` |
| 11 | Clean up | on success the `.wav` and `.company` are deleted, after `/opt/call-transcribe.py` runs | same |

Final destination is **Wasabi object storage** (presigned PUT), not local disk.
`/opt/call-recordings/storage` holds **voicemail only** — 1,914 files, no call
recordings. Delivery is marked by `call_history.recording_file`.

---

## The pipeline is alive — positive controls

`recording-upload.service` has logged **1,292** `OK — stored and linked` lines
since it was installed on 10 Sep, including four in the ten minutes I was
watching.

| Control | Switch | tmp file | Mover log line (181) | DB row |
|---|---|---|---|---|
| `0bba3d82-c523-478c-91ea-34dbd568b259` | recorded | gone (deleted on success) | `Sep 24 12:09:49 … OK — stored and linked` | `mcm_1788249250757.call_history` row `2f56e5e5…`, `recording_file=0bba3d82….wav`, matched via **`bridge_uuid`** |
| `4fa5c30a-1144-4da0-8b7e-05951a73185f` | recorded | gone | `Sep 24 12:05:53 … OK — stored and linked` | `mcm_1789463620315`, `xml_cdr_uuid=4fa5c30a…`, `recording_file=4fa5c30a….wav` |
| `ddb89249-fde1-4e6f-beb5-bcef92b42b68` | recorded | gone | `Sep 24 12:02:57 … OK — stored and linked` | `mcm_1789463620315`, `xml_cdr_uuid=ddb89249…`, `recording_file=ddb89249….wav` |

Note control 1: its own A-leg CDR `a_0bba3d82….cdr.xml` **is** one of the 22
poisoned files, yet the link still succeeded — because the B-leg CDR ingested
fine and gave a row whose `bridge_uuid` matched. So a poisoned A-leg CDR is
fatal only when no sibling leg's CDR lands.

Commands: `journalctl -u recording-upload.service --no-pager --since "12:00"`,
`find /opt/call-recordings/cdr -name "*<uuid>*"`, `mysql -N -B` per tenant.

---

## The 55 stranded files

`find /opt/call-recordings/tmp -type f` → 66 files = **27 `.wav` at the top
level + 11 `.wav.company` sidecars + 28 `.wav` in `tmp/unresolved/`**.
27 + 28 = **55 `.wav`**, oldest `2026-09-01 11:57`, newest `2026-09-24 10:48`.
**The claim's count and date are exactly right.** Total 60 MB.

All 55 have **distinct md5sums** — they are 55 different recordings, not a
repeated announcement or a duplicated test clip. None is 0-byte (the uploader
discards anything under 4 KiB, and does so visibly in its log).

What the mover says about them, every 60 seconds, forever
(`journalctl -u recording-upload.service`, last run 12:11:59):

```
eligible files: 27
done. ok=0  skipped(no CDR yet)=16  failed=11
recording-upload.service: Failed with result 'exit-code'.
```

### Cluster 1 — 11 files, "uploaded to storage but link failed"

```
[679fb590-9930-433d-8d29-d1468d618f90] KEPT — uploaded to storage but link failed
 (file NOT deleted): {"success":false,"message":"No call with that id was found
 yet. The call record may not have been written; try again shortly."}
```

Their `.wav.company` sidecars name **two** companies:
`d3e6c538-8a0c-4afd-a17b-579c279ae5f2` = **Sushil Company** (10 files) and
`8354333b-09cd-4fc7-8972-77dbd9f7d7ad` = **Shazil** (1 file).

Searching `mcm_1787400463485.call_history` for all 10 Sushil uuids across
`xml_cdr_uuid`, `b_leg_uuid` and `bridge_uuid` returns **zero rows** — in a
table holding **2,361 rows whose newest `start_stamp` is 12:01 today**. That is
the positive control: the table is live and being written; these uuids are
simply not in it.

**Why they are not in it — the root cause.** Their CDR XML files exist but are
sitting **unprocessed in the root of `/opt/call-recordings/cdr`**, never moved
to `processed/`. `cdr-ingest.service` reports, on every run:

```
files seen: 22   inserted: 0   unparsable: 22
unparsable a_679fb590-….cdr.xml: unbound prefix: line 152, column 4
```

Line 152 of that file is:

```xml
<nolocal:execute_on_answer>playback%3A%3A/etc/freeswitch/sounds/mcm/recording-announcement.wav</nolocal:execute_on_answer>
```

`nolocal:` is read by any XML parser as an undeclared namespace prefix, so
**the whole document is rejected**. It is written there because
`recording_actions()` (outbound branch) emits:

```python
{"application": "export",
 "data": "nolocal:execute_on_answer=playback::/etc/freeswitch/sounds/mcm/recording-announcement.wav"},
```

The comment in the file says `nolocal:` "keeps the prefixed name locally" — and
that is precisely the problem: FreeSWITCH creates a channel variable literally
named `nolocal:execute_on_answer` on the A-leg, and `mod_xml_cdr` serialises
every channel variable as a tag.

Correlation, with control:

* **22 of 22** unparsable CDRs contain a `<nolocal:` tag.
* **0 of 28,746** files in `cdr/processed/` contain one
  (`find … -exec grep -l "<nolocal:" {} +`; the control that the search works
  is that 359 processed CDRs since 23 Sep do contain `recording_follow_transfer`).
* The patch that introduced it is datable: `dialplan_service.py.bak-recording-notice-async-20260923-123545`
  contains `nolocal` **0** times; every later backup contains it **5** times.
  So it landed at **2026-09-23 12:35:45**. The oldest unparsable CDR is
  **2026-09-23 12:50:17** — 15 minutes later.
* The bug only touches the **outbound** branch; the inbound branch uses
  `pre_answer` + `playback` and is unaffected.
* Side effect worth flagging: these 11 files are re-uploaded to Wasabi
  **every 60 seconds** and never deleted, and have been since 23 Sep. That is
  thousands of duplicate objects in the bucket.

A second, much smaller variant: three CDRs sit in `cdr/poison/` with
`poison.log` reading `KeyError: 'mos'` — one of them,
`a_079fb132-…`, is the eleventh stranded file (Shazil, 23 Sep 09:18).

### Cluster 2 — 16 files, "no company_uuid found in CDRs"

These have **no sidecar and no CDR file anywhere** in the tree (searched
`processed/`, `skipped/`, `poison/` and the root). There is **no CDR retention
or pruning** — `processed/` still holds files from 29 Aug — so the CDR was
never written, rather than written and swept.

Searching all 84 tenant `call_history` tables for these 16 uuids returns **one**
row, and it matches on `bridge_uuid`, in a tenant whose row already carries a
*different* recording file.

Tracing one of them end to end in the FreeSWITCH log
(`docker exec mcm-freeswitch grep e6e3e438 /var/log/freeswitch/freeswitch.log`)
shows the cause: the hook and the recorder were both set correctly —

```
Action set(api_hangup_hook=lua …/upload_recording.lua e6e3e438-… 97c247e7-…)
Action lua(/etc/freeswitch/scripts/start_record.lua)
```

— but the leg is then transferred into a **conference**
(`Transfer … to XML[e6e3e438-…_9c9de554-…@conference]`) and finally hangs up
`[CS_EXECUTE] [NORMAL_CLEARING]`. It **never reaches `CS_REPORTING`**, which is
the state `mod_xml_cdr` writes on. No CDR, and no `Hangup Command with no
Session lua(…upload_recording…)` line either, so no sidecar. Three of the eight
cluster-2 files I could test show the same `<uuid>_` conference-name pattern;
the other five fall in a log-rotation gap (`freeswitch.log.1` ends 21 Sep 14:47)
so for them this is **unproven, not disproven**.

### Cluster 3 — 28 files in `tmp/unresolved/`

Same shape as cluster 2 but older than 72 hours, so the mover has moved them
aside once (by design, so the timer stops re-reporting them). Dates 1 Sep –
21 Sep. **14 of the 28 do have a `call_history` row** — almost always matching
on `b_leg_uuid` / `bridge_uuid`, and **most of those rows have
`recording_file = NULL`**. Those are genuinely lost recordings that are still
sitting on disk and are still recoverable: the call row exists, the audio
exists, and the only thing missing is the company_uuid, which the mover refuses
to look up in MySQL because `company_for()` reads **only files on disk**.

`docker inspect mcm-freeswitch` → `StartedAt 2026-09-23T11:42:13Z`,
`RestartCount 0`. `fs-xml-api` PID 1212020 started 2026-09-24 07:18:44, source
mtime 07:18:13 — the running process **is** newer than the file, so the
`nolocal:` code is live. No service restart lines up with the stranding dates
other than the 23 Sep container recreate, which is two hours before the
`nolocal:` patch and does not explain it.

---

## The 28 % — reconstructed

"Record-all company" = tenant whose `<db>.company_settings` row `section='recording'`
has `automatic.enabled=true` and `automatic.value='all'`. **13 of the 84 tenants
with a `call_history` table.** (Another 11 are `false/incoming`, 5 are
`false`, 2 are `true/incoming`; 53 have no row at all and fall back to the
`Company Default` template.)

All figures: 181, last 7 days, `mysql -N -B --force`.

| Definition | Denominator | Missing | Missing rate |
|---|---|---|---|
| Orchestrator's shape: 13 record-all tenants, `status IN ('SUCCESS','ANSWERED')` | 2,041 | 1,411 | **69.1 %** |
| Same, but every row regardless of status | 3,467 | 2,732 | 78.8 % |
| Strict: also exclude voicemail, missed, `billsec=0`, `direction='Local'` | 1,659 | 1,315 | **79.3 %** |
| Strict, minus sibling-leg duplicates | 1,570 | 1,226 | 78.1 % |
| All 84 tenants, answered | 7,546 | 6,305 | 83.6 % |

**I could not reproduce 28 % under any definition.** The nearest match is the
mirror image: `630 / 2,041 = 30.9 %` of answered calls at record-all companies
**do** have a recording. I think 28 % is the delivered rate reported as the
missing rate.

### By day (13 record-all tenants, strict) — the cliff

| Day | Answered | Missing | Rate |
|---|---|---|---|
| 17 Sep | 42 | 32 | 76.2 % |
| 18 Sep | 130 | 93 | 71.5 % |
| 19 Sep | 99 | 50 | 50.5 % |
| **20 Sep** | **18** | **2** | **11.1 %** |
| **21 Sep** | **570** | **478** | **83.9 %** |
| 22 Sep | 511 | 420 | 82.2 % |
| 23 Sep | 213 | 169 | 79.3 % |
| 24 Sep | 76 | 71 | 93.4 % |

### Classification of the 1,315 missing (strict, 7 days)

| Class | Count | Basis |
|---|---|---|
| **(a) never recorded by the switch** — router resolved `mode: "off"` | **≈ 1,205 (≈ 92 %)** | no file on disk, no sidecar, no `_transcript`; router log below |
| **(b) recorded but stranded in `tmp`** | **≈ 21** | 11 with sidecars (10 Sushil + 1 Shazil) + the in-window share of clusters 2/3 belonging to these 13 tenants |
| **(c) delivered to storage but no / wrong DB row** | **11** | the same 11 as (b): the `PUT` to Wasabi returns 2xx, the link 404s. (b) and (c) **overlap** — the file is in both places |
| **(d) DB row but file missing in storage** | **NOT MEASURED** | needs Wasabi credentials; I did not read them and did not test |
| **(e) denominator artefact — a sibling leg already holds the recording** | **89 (6.8 %)** | `EXISTS` self-join on `bridge_uuid` / `b_leg_uuid` |

### Why (a) is what it is — the single broken hop

`effective_recording_policy()` at line ~3737 of
`/opt/fs-xml-api-1.2.5/dialplan_service.py` carries the comment
`MCM_POLICY_PERSON_FALLBACK (20 Sep 2026)` and now reads the **person first**.
`_recording_mode()` is unforgiving:

```python
def _recording_mode(node):
    automatic = _as_object(_as_object(node).get("automatic"))
    if automatic.get("enabled") is not True:
        return "off"
```

Across the 13 record-all companies there are **65 users**:

| `settings.recording.automatic.enabled` | Users |
|---|---|
| `false` (the factory default) | **59** |
| `true` | **2** |
| node absent entirely | 3 |

A sample of those nodes:

```json
{"automatic": {"label": "All", "value": "all", "enabled": false, …}}
```

`label: "All"`, `value: "all"`, `enabled: false` — this is the **seeded default
written at user creation**, not a choice any customer made. Since 20 Sep it beats
the company's "record all" for 59 of 65 people.

The router's own log is the proof (181,
`journalctl -u fs-xml-api --since "2026-09-23 12:00" | grep "recording policy resolved"`,
389 decisions in 24 h):

| source | mode | count |
|---|---|---|
| user | **off** | **313** |
| company | off | 48 |
| user | all | 23 |
| company | all | 5 |

Only companies whose `company_settings.recording` JSON carries `apply=true` **and**
`locked=true` survive — and only **2 of the 13** do
(`mcm_1787817157170` and `mcm_1788249250757` = Sk3Group). Sk3Group resolves
`"source":"company","locked_by":"company","mode":"all"` and has the **lowest**
missing rate of any tenant with volume: **18.7 %**. The three worst tenants —
`Unified Testing` (97.6 %), `Unified Teesting 6` (93.7 %), `Unified Testing1234`
(99.0 %) — resolve `off` on every logged decision, and
`docker exec mcm-freeswitch grep <domain> freeswitch.log | grep -c start_record.lua`
returns **0** for all three while returning **73** for Sk3Group, even though all
three are busy in the log (440 / 4,617 / 2,542 lines). The switch never starts a
recorder for them at all.

---

## Innocent explanations I tried, and what happened to each

| Explanation | Verdict |
|---|---|
| "The 55 files are duplicate junk / one repeated announcement" | **Dead.** 55 distinct md5sums. |
| "They are 0-byte or truncated" | **Dead.** Smallest is 10,978 B; the mover discards <4 KiB and says so. |
| "The mover is broken / never ran" | **Dead.** 1,292 successful deliveries since 10 Sep, four while I watched. |
| "Storage is refusing the uploads" | **Dead.** The presigned `PUT` returns 2xx; the failure is one hop later, at the DB link. |
| "The CDR files were swept, so the company can't be found" | **Dead.** No pruning at all — `processed/` still holds 29 Aug files. |
| "cdr-ingest is down or behind" | **Dead.** It runs every ~10 s, exits 0, and has processed 28,746 files. It fails on exactly 22. |
| "The denominator counts legs, not calls" | **Partly true but small.** 89 of 1,315 (6.8 %). |
| "The denominator counts voicemail / IVR / internal / unanswered legs" | **Partly true but small.** Removing voicemail (206), missed (154), zero-billsec (33) and internal moves 69.1 % → 79.3 % — it makes the gap *worse*, not better. |
| "Campaign recording rules legitimately override the company rule" | **Dead as a bulk explanation.** Only 15 of 1,659 calls are campaign calls. |
| "Those companies only switched record-all on recently" | **Mostly dead.** 12 of 13 `company_settings` rows were created 3–17 Sep, before the window. Only `mcm_1789459816142` (19 Sep) is marginal. |
| "It's the FreeSWITCH container recreate on 23 Sep" | **Dead.** `RestartCount 0`, `StartedAt 11:42:13`; the poisoning starts at 12:50, after a source patch at 12:35. |
| "People deliberately turned their own recording off" | **Dead.** The node is the seeded default (`label "All"`, `value "all"`, `enabled false`), identical across users and companies. |

---

## What is NOT known

* **Wasabi content.** I did not read any credential and did not list or fetch
  from the bucket, so class (d) — rows that claim a recording whose object is
  absent or empty — is completely unmeasured.
* **Whether the 11 re-uploaded files have created thousands of duplicate
  objects.** The logic says they must; I did not verify in the bucket.
* **The five older cluster-2 files.** `freeswitch.log.1` ends 21 Sep 14:47, so
  the conference hypothesis is confirmed for 3 of 8 and untestable for 5.
* **Per-call attribution of class (a).** I have the router's aggregate decisions
  (389 in 24 h) and the user-node census (59/65), not a decision line per
  historical call. The ≈1,205 figure is a subtraction, not a direct count.
* **The 53 tenants with no `company_settings` recording row.** They fall back to
  the `Company Default` template row of `<db>.user_template`; I did not read
  what that template says, so I cannot say whether they are record-all too.
* **Whether the 28 % came from a window, tenant set or column I did not try.**
  I tried six definitions; none landed near it.
* **`is_deleted` / `push_status`.** I did not filter on them; if rows are
  soft-deleted the denominators shift slightly.

---

## Fix shape — owner-decided, nothing applied

Ordered by dependency, no time estimates.

**P0 — the policy regression (this is the gap).**
`_recording_mode()` treats a person node whose `automatic.enabled` is `false`
as a deliberate opt-out. For the seeded default it is not one. Two candidate
shapes, and the owner should pick, because they have different legal
consequences:
 * *(safer, narrower)* treat a person node that is byte-identical to the seeded
   default as "not set" and fall through to the company rule; or
 * *(broader)* require an explicit "person overrides company" marker before the
   person node is allowed to lower the company rule.
Either way this changes whether calls get recorded, so it needs a real outbound
call from a record-all company proving the branch is taken, and a control call
from a `false/incoming` company proving it is not. Recording people who did not
expect it is the worse failure, so this must not be shipped on a unit test.
Separately, the admin screen should show which layer won — today nothing tells
an administrator their company setting is being overridden 313 times a day.

**P1 — the poisoned CDR.** Stop emitting a channel variable whose name contains
a colon. The `nolocal:` prefix belongs in the `export` *application argument*,
not in a name that `mod_xml_cdr` will serialise as a tag. Either drop the
prefix and solve the agent-leg playback another way, or have `cdr-ingest.py`
sanitise unknown prefixes before parsing (belt and braces: do both, since the
CDR writer is not ours). Retro-fix the 22 files already on disk.

**P2 — the uploader's company lookup.** `company_for()` should fall back to
MySQL — look the uuid up across tenant `call_history` on
`xml_cdr_uuid`/`b_leg_uuid`/`bridge_uuid` — instead of giving up when no file on
disk names the company. That alone recovers at least 14 of the 28 files in
`unresolved/`.

**P3 — stop the retry storm.** A link failure should back off, not re-`PUT` the
same object to Wasabi every 60 seconds for days. Ask for the presigned URL and
link *first*, upload once.

**P4 — the conference path.** Calls transferred into a conference hang up in
`CS_EXECUTE`, never reach `CS_REPORTING`, and so produce neither a CDR nor a
hangup-hook sidecar. Needs its own investigation; it is also a silent hole in
billing and call history, not only in recording.

**P5 — `KeyError: 'mos'`.** Three CDRs quarantined; make the quality fields
optional in `cdr-ingest.py`.

Status of everything above: **OPEN**. Nothing here is CLAIMED — I built nothing
and changed nothing. This is a diagnosis for the Auditor and the owner.
