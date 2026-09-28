# Metering — handover

**Status: TESTED (third pass, 22 Sep).** Automated checks pass on 215. The
22 September audit sent this row back OPEN with two HIGH defects and eight
others; all ten are fixed, each with a regression test that fails against the
old behaviour. A re-audit the same day found an eleventh, **D-PA4-11**: a
soft-deleted company's calls were permanently unmetered. That is fixed too,
also with regression tests. See "What the audit found" below. Nothing here is
CONFIRMED, MERGED or DEPLOYED. No file on 104.194.8.181 was written, and no
timer there was touched, at any point in this work.

---

## Meter dial fix — price outbound calls on the digits the carrier is sent (24 Sep 2026)

**Status: TESTED on 215. Not CONFIRMED, not MERGED, not DEPLOYED.** Branch
`metering/fix/meter-dial-normalise-20260924`. 181 was only read.

### The two blind spots, confirmed in `/opt/usage-meter.py` (sha `bd151f57`, = commit `a6f710d`)

- **(a) Junk characters.** `normalise()` returns `None` for anything outside
  `^\+?[\d\s\-().]+$`, and `None` is INTERNAL (never charged). A backslash, `#`,
  `;`, `*`, `/`, a flag emoji or an invisible mark makes a real number free.
  Full-width/Arabic digits pass the regex (Python's `\d`), keep their non-ASCII
  form, match no prefix, and become UNRATED. 181 evidence: `\919NNNNNNNNN`,
  15 Sep, 7 s, "Unified Teesting 6", metered INTERNAL.
- **(b) 00 + 10 digits gets a 1.** `003545551234` → `3545551234` → `13545551234`
  (US, domestic) instead of Iceland. `006834001` (Niue) is UNRATED.

### The fix

`classify()` and the rating-evidence snapshot now read `carrier_number(dest)`,
which is the router's `gate_number()` — **copied verbatim** from dialplan-router
`router/admission.py` @ `d51467d` (`GATE_MIN_E164_DIGITS`, `gate_dial_digits`,
`gate_number`), whose fallback `meter_normalise()` is this meter's own
`normalise()`. `normalise()` itself is unchanged and still feeds the (undeployed)
inbound and message meters. A string with a letter or a combining mark, or a `+`
after digits, is **not** a dial string and keeps the meter's old reading, so
uuids and routing tokens (`dd82b70b-…`, `777016a99368…`) are never turned into
numbers.

### Router and meter cannot disagree

`tests/test_dial_parity.py`: the three copied definitions are AST-identical to
the router at `d51467d` (control: a changed constant is detected); the router's
`meter_normalise` body equals this `normalise`; a shared vector
`tests/fixtures/dial-vector.json` (37 cases) gives the same answer in both; 80,000
random strings agree. If the router rule changes, these tests fail until the copy
is updated.

### Real data (read-only copy of 181, 24 Sep ~15:00 UTC; dialled numbers never printed)

`tools/compare-dial-fix.py`, the audit's 15,944-call method, now 15,958 outbound calls:

| Check | Result |
|---|---|
| Number read differently by patched meter and router | **0** |
| Charge/refuse verdict, patched meter vs gate at $0 | **0 mismatches** |
| Control: untouched meter vs gate | 8 mismatches (the audit's 8) |
| **Rows already in the ledger that would have rated differently** | **1 row, $0.02**: `\919…`, 15 Sep, 7 s, INTERNAL → INTERNATIONAL/IN. It stays $0: history is not re-rated. |
| Unanswered calls (billsec 0, never charged) read differently | 15: flag-emoji US numbers → DOMESTIC (5), separators inside Indian numbers → IN (5), feature-code shapes `*#978…`, `#*123…*#`, `777..*#…` → UNRATED/KZ/US (5) |

**For the router builder:** the last group means a string like `*#978…` or
`77701…*#…` is priced as a number by both router and meter. It matches the
router today; if that is not wanted, change `gate_dial_digits()` there first and
copy it here.

### History is never re-rated

The meter only inserts, with `insert ignore` on `(db_name, call_history_id)`,
above a per-tenant watermark. A row already in `usage_meter` is never read back
for rating. `test_dial_fix_golden.py::test_history_is_never_re_rated` runs the
original meter, then the patched one twice, and requires every earlier row to be
byte-identical (control: the new call after the patch is rated IN).

### Golden

`test_dial_fix_golden.py`: the untouched first-commit meter and the patched live
file over one fixture on 181's schema. Every row is identical except exactly
these six intended fixes; seven must-not-move shapes (uuid, token, `+354…` and bare
10 digits, bare 7 digits, `1001`, `*97`) are asserted unchanged. The existing
`test_outbound_regression.py` golden is unchanged.

| Dialled | Before | After |
|---|---|---|
| `\919NNNNNNNNN` | INTERNAL | INTERNATIONAL IN |
| `919NNNNNNNNN#` | INTERNAL | INTERNATIONAL IN |
| full-width `９１９８…` | UNRATED | INTERNATIONAL IN |
| `003545551234` | DOMESTIC (US) | INTERNATIONAL IS |
| `006834001` | UNRATED | INTERNATIONAL NU |
| `+6834001` | INTERNAL | INTERNATIONAL NU |

### Tests

170 pass on fresh `mysql:8.4.11` (92 new: parity 81, golden 3, patch package 8).
Three deliberate breaks (copy drifts from the router, outbound back to the old
reading, 00 rule dropped) were each caught.

### Package — `patches/meter-dial-normalise/`

`usage-meter.py` (181's file + the fix, sha `c45f0ac3…`), `usage-meter.live-bd151f57.diff`,
`patch_meter.py` (the anchored, idempotent edit that produced it; the same edit is in
the repository's own `usage-meter.py`), `apply.sh`.

### Deploy — only with the owner's yes, and nobody else deploying

```
# on 215
cd /home/ucaas/UCAAS/mcm-repos/metering && git checkout metering/fix/meter-dial-normalise-20260924
ssh mcm-api-new mkdir -p /root/meter-dialfix
rsync -a patches/meter-dial-normalise/ mcm-api-new:/root/meter-dialfix/
# on 181
cd /root/meter-dialfix
./apply.sh --check      # must say "original (sha bd151f57…)" and "load test: … correctly"
./apply.sh --apply      # backup /opt/usage-meter.py.bak-dialfix-<stamp>, atomic swap, sha verified
journalctl -u usage-meter.service -n 20 --no-pager   # the next 60-second tick runs cleanly
```
Nothing is restarted: `usage-meter.timer` runs the file afresh every 60 s.
Charging: the charger reads `would_charge` from new ledger rows only, so a fixed
call is charged only if it started after the enforce switch.

### Rollback

`./apply.sh --rollback` restores the exact original bytes (sha `bd151f57` verified)
from the backup. It refuses if `/opt/usage-meter.py` is anything other than the
patch. Rows written while the patch ran keep their ratings (never re-rated); a
charged one is refunded with `charge-ledger.py --reverse-billing … --apply`.

---

## What this repository is

The metering and rating system that already runs the business, now under version
control, plus four things it was missing. Commit 1 is the running system
**byte-identical**; every later commit is a separate change on top, so
`git diff <first-commit> HEAD` is an exact statement of how far this has moved
from production.

```
git log --oneline
  <5> Robustness, benchmarks and an install script
  <4> Cost rows and charging: stages 5 and 4 of the pipeline
  <3> W3.4: meter inbound calls and messages, in the meter's existing shape
  <2> D2: keep the carrier that carried the leg, instead of discarding it
  <1> Metering and rating: the running system, byte-identical, under version control
```

`make verify-live` re-reads all ten first-commit files from 181 over ssh and
reports drift. It writes nothing on either machine.

---

## What is built

| Pack item | What | Where |
|---|---|---|
| **W1.2** | The two live scripts and their four systemd units, byte-identical, with provenance and a drift check | commit 1, `PROVENANCE.md`, `make verify-live` |
| **D2** | The carrier that carried each leg is kept instead of discarded | `carrier_attribution.py`, 9 lines added to `cdr-ingest.py` |
| **W3.4** | Inbound calls metered; SMS/MMS/FAX metered | `usage_meter_extras.py`, `message_sources.py` |
| **W3.1 (cost half)** | A cost row per metered call, from the carrier's Buy card | `cost-meter.py` |
| **W4.1** | Per-company charging, two-person, idempotent, reversible | `charge-ledger.py` |
| **L2, L3, F2** | Single-instance lock, resume after a kill, benchmarks | `metering_lock.py`, `BENCHMARKS.md` |

### The changes to the two original scripts, in full

Nothing was rewritten. The pack forbids it and so does the build plan.

- **`cdr-ingest.py`** — 1,791 lines, **13 changed**: two imports, an overridable
  `ENV_FILE` and `CDR_DIR`, a list, two `note()` calls where a row id exists, one
  `write()`, one summary line, and the `flock` wrapper around `main()`.
- **`usage-meter.py`** — the SELECTs fetch more columns (which only the new
  meters read); the watermark reads `where direction = 'Outbound'` so the two
  call meters cannot move each other's mark; and `read_meterable()` replaces the
  forward-only tenant scan so a call merged after the mark passed it is still
  metered (**D-PA4-1**). The company SELECT no longer filters `deleted_at`, and
  the outbound loop now decides what to do with a deleted company instead of
  never seeing it (**D-PA4-11**) — the inbound/message meters still only ever
  see the non-deleted companies, unchanged. Everything else is new functions
  at the bottom and the `flock`.

**A golden regression proves outbound rating did not move.** It rebuilds the
expected answer by running the *first commit's* script — not a file on disk that
somebody could have regenerated — over a fixture covering all six buckets, and
compares field by field. It runs on **both** the pre-migration and the migrated
schema. Its control deliberately changes a rate and requires the comparison to
fail, and the tracked `outbound-golden.json` is now **compared** rather than
overwritten, so it is evidence rather than decoration.

## What the audit found, and what changed

| Defect | Fix | Test that fails without it |
|---|---|---|
| **D-PA4-1** HIGH — a call merged after the mark is never metered | `read_meterable()`: forward scan plus a bounded re-check below the mark | `test_merged_leg_metering.py` (5 tests) |
| **D-PA4-2** HIGH — `--apply` left both live scripts replaced when a later module failed | three phases: compile everything, stage everything, then atomic `rename` | `test_install_atomicity.py` (6 tests) |
| **D-PA4-3** — `direction IS NULL` metered by nobody | counted and named in the run summary | covered in the merged-leg suite |
| **D-PA4-4** — cost timer had `[Install]` | section removed; enabling is deliberate | `test_the_new_timer_cannot_be_enabled_by_accident` |
| **D-PA4-5** — golden only ran pre-migration | parametrised over both schemas | `test_outbound_regression.py` |
| **D-PA4-6** — 27 tests skipped silently, exit 0 | unreachable database is now a **failure**; `PA4_ALLOW_SKIP=1` to opt out | proven: exit code 1 on a wrong port |
| **D-PA4-7** — one watermark across two message stores | one mark **per store** | `test_d_pa4_7_the_two_stores_keep_separate_watermarks` |
| **D-PA4-8** — `mode` not updated when the debit already existed | mode written on the idempotent path too | `test_cost_and_charging.py` |
| **D-PA4-9** — unknown carrier host wrote no row | recorded as `unknown_host` so a new trunk IP is discoverable | `test_carrier_attribution.py` |
| **D-PA4-10** — the golden JSON was decorative | compared, not overwritten | corrupting it now fails the suite |
| **Mirror of D-PA4-1** — a metered call later found non-billable | `reconcile_ledger()` voids it with a reason; charge-ledger reverses the debit | `test_voided_ledger_rows.py` (10 tests) |
| **D-PA4-11** HIGH — a soft-deleted company's calls were never metered, permanently | company query no longer filters `deleted_at`; a deleted company is metered once `schema/006`'s `company_deleted_at` column exists; a call placed after deletion is flagged (`company_deleted_at` set, `start_stamp` after it); a deleted company with no plan row or rate card is metered `UNRATED` with a reason, never a guessed rate | `test_deleted_company_metering.py` (6 tests) |

**The live impact of D-PA4-1, measured read-only on 181 on 22 September:**
**zero billable calls are currently unmetered** (control: 6,106 correctly
metered since 3 August, per-row `NOT EXISTS`, not a count difference — the count
difference is misleading because 6,219 ledger rows exist). The mechanism is
real; the window between the hidden insert and the merge has not yet caught a
live call. **The mirror defect, now also fixed.** 113 ledger rows since 3 August, across
**11 companies**, are for calls `call_history` now says are not billable — 72
later hidden as child legs, 41 later marked voicemail. Control: 6,107 rows in
the same window are still billable. **Their total `would_charge` is $0.0000 and
none is `mode='charged'`** (control: the whole ledger is $33.6815 over 6,220
rows), so there is no money to give back today — what they inflate is call
counts and consumed allowance. The meter now marks such a row `mode='voided'`
with a reason, **never deleting it**, stops it consuming allowance, restores it
if the call becomes billable again, and `charge-ledger.py` reverses any debit
through the ordinary compensating-row path. `schema/005`.

**The live impact of D-PA4-11, measured read-only on 181 on 22 September:**
4 companies were soft-deleted on 2026-09-08 11:18:41 with real billable
outbound call history — **Capanicus** (26 calls), **Code Garage** (1),
**TestersCompany3** (6), **TestersCompany6** (2), **35 calls in total since
3 August**, matching the audit's count exactly. All 35 are **before** each
company's own deletion timestamp — **0 after** — so nothing here flags a
deleted company still placing calls today; that is a property of these four,
not of the fix (a company deleted mid-period with calls on both sides of the
line is covered by `test_deleted_company_metering.py`, not by production
data). A `would_charge` total was not computed from 181: the destination
number every call was dialled to would be needed to match a rate, and this
project's own rating-evidence convention (`usage_rating_evidence.py`,
`snapshot_for()`) treats the dialled number as not allowlisted for export.
Counts only; replicating `classify()`/`cover()` faithfully in SQL to avoid
that export was judged not reliable enough to report as a dollar figure.
`schema/006`.

---

## Tests

**78, all passing** as of this round (D-PA4-11's `test_deleted_company_metering.py`
adds 6 to the 72 the previous pass left passing). Run on **215** against a
throwaway `mysql:8.0` container — this round used `pa-test-pa4b` on
`127.0.0.1:33623`, never 181, never `ucaas-mysql`, never `c12-rehearsal`.
Fixture schemas are `mysqldump --no-data` from 181 — **DDL only, no customer
data**. (A separate throwaway `mongo:7` on `127.0.0.1:27018` is needed for the
message-store tests; `PA4_ALLOW_SKIP=1` skips them instead of failing if it is
not running.)

```
make venv && docker run -d --name pa-test-pa4 -p 127.0.0.1:33614:3306 \
  -e MYSQL_ROOT_PASSWORD=pa4test -e MYSQL_DATABASE=mycountrymobile_db mysql:8.0
make test
docker rm -f pa-test-pa4
```

| File | Tests | Covers |
|---|---|---|
| `test_deleted_company_metering.py` | 6 | D-PA4-11: a deleted company metered and its post-deletion calls flagged, the pre-migration control, a live company in the same run unaffected, plan/ratecard-gone UNRATED with a reason, the live-company control on that branch |
| `test_outbound_regression.py` | 2 | The golden regression and its control |
| `test_w34_inbound_and_messages.py` | 12 | The W3.4 proof, its control, a control on the control, and the real MongoDB document shapes |
| `test_cost_and_charging.py` | 12 | Cost rows, the W4.1 proof and its control, two-person refusal, negative balances, reversals |
| `test_robustness.py` | 7 | The lock, its release, a refused second run, kill mid-batch under SIGTERM and SIGKILL, watermark resume |

Every "nothing happened" assertion has a control that makes it able to fail.

---

## What is OFF by default

| | State | To turn it on |
|---|---|---|
| Carrier attribution | **On** as soon as the file is installed — it is a by-product of ingest and cannot block or alter mediation | — |
| Inbound and message metering | **Off** until `schema/002` runs. The meters test for the column and stand down | run the migration |
| Cost rows | **Off**. `cost-meter.timer` ships **disabled** | `systemctl enable --now cost-meter.timer` — owner's decision |
| Voiding a stale ledger row | **Off** until `schema/005` runs; the meter stands down without it |
| Metering a soft-deleted company | **Off** until `schema/006` runs; the meter refuses (skips) a deleted company, same as before D-PA4-11, until the column exists | run the migration |
| Charging | **Off**, and there is no timer for it at all | a `company_billing_mode` row per company, with two different people, then run the script by hand |
| The two existing timers | **Untouched** | — |

`charge-ledger.py` deliberately has no timer. It moves money.

---

## Deploy order

**Not approved. This is the order for when it is.**

1. **Back up the database.** `schema/004`'s down migration is the only one that
   is not free to reverse — read its header.
2. `./install.sh --check` on the host. Read the diff.
3. `./install.sh --apply`. It backs up everything it replaces, byte-compiles
   every file before it lands, and refuses the whole install if one does not
   compile. It enables nothing.
4. Watch one tick of `cdr-ingest.service`. Carrier attributions should start
   appearing in `call_carrier_attribution`. Nothing else changes yet.
5. Run `schema/001` and `schema/002`. Inbound and message metering begin on the
   next tick of the existing `usage-meter.timer`.
6. Run `schema/003`. Then, only on the owner's decision,
   `systemctl enable --now cost-meter.timer`.
7. `schema/004` and `schema/005` last. 005 turns on the void sweep; 004 only
   when a company is actually to be charged.
8. `schema/006` turns on metering for soft-deleted companies (D-PA4-11).
   Independent of 004/005 - safe to run any time after 002.
9. Rollback at any point: `./install.sh --rollback`, then the `.down.sql` files
   in reverse order.

---

## What an auditor should attack first

Honest list of where this is weakest.

1. **Message metering now runs against a real MongoDB** (`pymongo` is in
   `requirements-dev.txt`; `tests/test_message_source_mongo.py` drives a
   throwaway `mongo:7` on `127.0.0.1:27018` with the shapes measured on 181).
   It has still never read 181's own MongoDB. The 113 over-metered rows above
   are unfixed.
2. **Benchmarks are from 215, a much bigger machine than 181**, and cover one
   tenant, not 83. They say nothing about pack scenario L1.
3. **The `service`/`source_id` migration has been applied and reversed only on a
   throwaway container**, never on a database with 4,748 real rows in it.
4. **`charge-ledger.py` has never moved a real wallet.** By design — but that
   means its first real run is its first real run.
5. **D-PA4-11's `schema/006` has only run on a throwaway container**, never on
   181, and never against `company_deleted_at` on a table with real rows.
   `test_deleted_company_metering.py` proves the migration reverses cleanly on
   a throwaway `mysql:8.0`, not on production data.
6. **The 4 soft-deleted companies with real calls (Capanicus, Code Garage,
   TestersCompany3, TestersCompany6) were all deleted at the exact same
   second, 2026-09-08 11:18:41, alongside 7 more with no call history.** That
   looks like a bulk operation, not 11 separate decisions. Nobody here asked
   why, or whether the owner intended those 4 companies' history to start
   being counted again — that is a question for the owner, not something this
   fix decides on its own.
7. **No `would_charge` figure was computed for the 35 calls.** The dialled
   number is needed to match a rate, and this project's own rating-evidence
   code treats the dialled number as not allowlisted for export
   (`usage_rating_evidence.py`). Counts only; see "The live impact of
   D-PA4-11" above.

---

## Three things measured on 181 that the owner should be told about

All read-only, with controls, on 21 September 2026.

1. **Inbound calls cannot be priced today.** 72 of 72 live companies are on a
   plan whose inbound rate card is `a1b005f6-f568-11ed-a05b-0242ac120003`, and
   that card holds **zero** rate rows. Control: the outbound card holds 92,622.
   The meter will record every inbound call as `UNRATED` — honestly saying it
   does not know — until somebody loads that card. It will never invent a rate.
2. **There is no buy-side rate card anywhere.** All four `ratecards` rows are
   `type='Sell'`, and all three carriers point at a card uuid that exists in no
   `ratecards` row. That is pack defect **D-3**, confirmed from the database.
   Until a Buy card exists, `cost-meter.py` writes no rows and reports why —
   which means **no margin figure is available yet, and none will be invented**.
3. **Two live tables cannot be joined without saying so.**
   `usage_meter.company_uuid` is `utf8mb4_0900_ai_ci` and `companies.uuid` is
   `utf8mb4_unicode_ci`. Nothing had ever joined them, so it had never failed.
   Anything that reports usage per company will hit this.

---

## Contract deviations

1. **The build brief said messages live in "the tenant message history tables".
   They do not.** Control: 83 of 83 tenant databases have `call_history`; 0 of
   83 have any sms/message/mms/fax table, and neither does any other schema.
   SMS and MMS are in one **shared** MongoDB collection `did_message_lists`
   separated only by a `companyId` field, with the dialled number on a separate
   `did_sms_lists` document joined by `chatId`; fax is in a **per-tenant**
   MongoDB `fax_histories`. The pack also says MongoDB credentials are "not
   present in the API's `.env`" — they are: `DB_CONNECTION_STR` and
   `DB_NAME_MONGO` in `/var/www/prod/default-api/.env`.
2. **`source_id` is `VARCHAR(64)`, not a bigint**, because a MongoDB ObjectId is
   not a number.
3. **`call_carrier_attribution` carries two columns beyond the six specified** —
   `carrier_label` and `resolution` — so that an unresolved carrier is visible
   rather than a silent NULL. Contract 3.7 does not forbid it; it is noted here
   because it is an addition.
4. **`usage_meter` gained three columns beyond `service`** — `source_id`,
   `units`, `unit_kind`, `covered_units` — because a message is counted in
   segments or pages and recording those as "minutes" would be dishonest.
5. **`usage_rating_evidence.py` is in commit 1** although the brief listed only
   two scripts. `usage-meter.py` imports it and will not start without it.
6. **One extra test seam in `usage-meter.py`**: `METERING_MESSAGE_FIXTURE`, unset
   in production, lets the tests stand a file in for the message store.
