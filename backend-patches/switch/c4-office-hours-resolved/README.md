# C4 · the switch half: make the office level of opening hours decide something

**Status: TESTED. Never applied to 181. No call placed. Deploy is not approved.**

Target: `/opt/fs-xml-api-1.2.5/dialplan_service.py` on **181**
(`104.194.8.181`, hostname `reliablesite`), md5
`390acb4386a1696ad8fb7ade24bd4449`, 6,755 lines.
Running process pid 3104258 started Sun 20 Sep 06:10:36; file mtime
20 Sep 06:08:29 — **the process is newer than the file, so the running code is
the file on disk.**

## What is wrong, proved two ways

**One.** `effective_operational_hours()` (line 2371) sits behind a
staged-rollout gate at line 5382: `if site_policy_section(...) is None:`.
`site_policy_sections` has **0 rows** on 181 (controls in the same query: 111
sites, 47 numbers), so the gate is taken on every call and the resolver has
never run. In 14 days of `journalctl -u fs-xml-api` on 181 — **300,749 lines**,
re-counted 21 Sep — `operational-hours policy resolved` appears **0** times,
against `voicemail light answered` 141,262, `outside opening hours` 314 and
`personal hours closed` 38 in the same journal, and an invented marker at 0.

*Every count in this file is dated 21 September 2026 and will drift. Re-run the
searches before quoting them; a figure without its control proves nothing
either way.*

**Two, and this one is new.** Even once a row exists the office schedule still
could not close a call. `business_hours_state()` needs
`regional.timezone.value` (line 2225) and returns UNKNOWN without it for a
weekly schedule (line 2260) — and UNKNOWN never diverts. But the office policy
contract in default-api **deliberately refuses a `regional` key**
(`services/policyRegistry.js`: *"the office clock belongs to sites.timezone"*),
and `resolve_policy_node()` **replaces** nodes rather than merging them, so the
company's clock is not inherited either. The schedule and the clock are stored
in two places and nothing joined them. `test_office_hours_resolved.py` proves
this against the unpatched file: **"BEFORE: the office schedule cannot be judged
at all (no clock)" — UNKNOWN at 03:00 and at 14:00 alike.**

## What the patch does

* Adds `site_timezone()`, reading `sites.timezone` — populated on **111 of 111**
  live sites on 181 (104 `Asia/Kolkata`, 2 `America/New_York`, 5 others) — with
  the same short cache every other call-path lookup uses.
* `effective_operational_hours()` fills the office clock in when the resolved
  node carries none, and can return its source.
* The gate is inverted: the **legacy decision is computed first and stays the
  answer**, the resolver runs on every call so the decision is logged, and the
  resolved answer only overrides when its source is `office`.

It also emits the C13 decision line, `routing-config resolved object=office:<id>
state=open|closed reason=hours|legacy`.

## Blast radius, stated plainly

For all 111 offices, which have no policy row, the open/closed decision is
**byte-identical to today** — the legacy `company_closed or site_closed` OR is
untouched. The only new outcome belongs to an office whose admin has saved an
`operational_hours` row **and** turned "Apply the office value" on. Today that
is zero offices.

A person's own hours are **deliberately not taken here**. They already divert
further down, in `person_call_plan` (38 live `"personal hours closed"` events in
14 days), and honouring them at this gate as well would beat the person's own
closed-hours destination with the number's.

## Verified locally on 215, against a byte-identical copy

```
python3 patch_office_hours_resolved.py <copy>              # CHECK OK, writes nothing, 5 anchors
python3 patch_office_hours_resolved.py <copy> --apply      # APPLIED, backup written in the same step
python3 patch_office_hours_resolved.py <copy> --apply      # ALREADY APPLIED, no-op, md5 unchanged
python3 patch_office_hours_resolved.py <copy> --rollback   # md5 back to 390acb43…, marker absent
python3 patch_office_hours_resolved.py <a junk file>       # ABORT: not the dialplan this patch was written for
python3 test_office_hours_resolved.py <copy>               # 17 passed, 0 failed
```

The test lifts the real function bodies out of the dialplan with `ast` and runs
them, before and after, so it is testing the switch's code and not a copy of it.
Its controls: an office with no row still resolves to the company; an office row
that carries its own clock keeps it; a person still beats the office; an office
row with `apply` off changes nothing.

## Deploying it (when the owner approves), and rolling it back

```
# on 181, as root
cd /opt/fs-xml-api-1.2.5
python3 /path/to/patch_office_hours_resolved.py dialplan_service.py            # check first
python3 /path/to/patch_office_hours_resolved.py dialplan_service.py --apply
systemctl restart fs-xml-api
ps -eo pid,lstart,cmd | grep dialplan_service        # the process must be NEWER than the file
```

Rollback: `python3 patch_office_hours_resolved.py dialplan_service.py --rollback`
then `systemctl restart fs-xml-api`.

**What the rollback actually verifies**, stated exactly, because this file used
to claim more than the code did. Before the restore it checks the **backup's own
md5** against the pinned known-good set and refuses to proceed if it is not one
of them — so a backup that was itself wrong or already patched is caught rather
than copied back over the switch. After the restore it checks that the restored
file matches that backup byte for byte, that its md5 is a known-good one, that
the `MCM_C4_OFFICE_HOURS` marker is gone, and that the result compiles.

What it does **not** do is prove the restored file is the one this host was
running before anybody touched it. Nothing on disk can prove that. If the file
had already drifted from `390acb4386a1696ad8fb7ade24bd4449` before the patch was
applied, the patcher would have refused it at apply time (exit 3), which is the
guard that makes the rollback's pinned set meaningful.

## The live test, and its control

**Two real calls. This has not been done and must not be claimed until it is.**

*Set-up (needs C4's save half working first):* on one tenant, save an
`operational_hours` office rule on the location that owns a DID — a weekly
schedule that is **shut right now** — with "Apply the office value" on. Pick a
second DID whose location has **no** office rule.

1. **The test call.** Ring the first DID. Expect in
   `journalctl -u fs-xml-api -f` on 181:
   `operational-hours policy resolved … source=office`, then
   `routing-config resolved object=office:<site> state=closed reason=hours`,
   then `outside opening hours … closed_by=office`, and the caller reaching the
   closed-hours destination.
2. **The control call.** Ring the second DID, at the same minute. Expect
   `operational-hours policy resolved … source=company` and
   `reason=legacy`, and the caller reaching the **same** destination they reach
   today. If that call diverts, the change is too wide and must be rolled back.
3. Both calls must write a CDR row. Read `call_history` for both.
4. **The zero that must stop being zero:** `operational-hours policy resolved`
   was 0 over 300,749 journal lines (21 Sep). After the first call it is ≥ 1.
   The positive control for the search itself is `voicemail light answered`,
   which was 141,262 in the same journal. Run both, or a zero means nothing.
