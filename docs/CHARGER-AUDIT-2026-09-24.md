# Call-credit charger ("option A") — independent audit, 24 Sep 2026

**Auditor:** Claude (auditor role). **Builder under audit:** metering lane.
**Target:** repo `/home/ucaas/UCAAS/mcm-repos/metering` on **215** (134.119.214.215),
branch `metering/charge/credits-deduct-20260923`, head **`4163c9c`** (also the tip on
`github-backup`; the remote carries the same sha under a second, doubled name
`metering/metering/charge/credits-deduct-20260923`).
**Freshness cutoff: 2026-09-24 13:54 UTC.** Nothing after that was rechecked.
**Scope drift: none.** I changed no application source, patch or config, and wrote
nothing on 181. Everything I ran on 181 was a read (`show create table`,
`select`, `explain`, `mysqldump --single-transaction --skip-lock-tables` of three
tables, `cat` of files). All writes went to throwaway containers on 215
(`audit-charger-8411`, `audit-charger-80`, `audit-charger-live`, `audit-charger-mongo`)
and to a scratch clone of the repo.

Host identity was checked behaviourally, not by name: `mcm-api-new` answers with
`hostname=reliablesite`, owns `104.194.8.181`, and runs
`node /var/www/prod/default-api/dist/app.js`. The Billing-page evidence was fetched over
HTTPS from `unified.mycountrymobile.com`, not read from disk.

---

## Verdict

| Question | Answer |
|---|---|
| Safe to install and run in **dry-run** on 181? | **Yes, with two corrections to the steps** (F-7 backup lock, F-8 broken path). Dry-run was proven to write nothing, and the installer was proven to leave the running meter and ingest alone. It still needs `schema/004` (two new, empty tables) on 181, which is a write the owner must approve. |
| Safe to switch to **enforce**? | **No — not yet.** The engine charges each call once and survives crashes and overlaps. But the money it takes comes out of a balance the customer can't see and can't top up (F-1). Other live code can quietly wipe the debt (F-2). One bad row stops every later charge (F-3). A shell can apply a "dry run" for real (F-4). And the first enforce tick would charge the whole dry-run period (F-5). |

The builder's engineering claims mostly hold up. Most of what blocks enforce is **not in
the charger itself**. It sits in how the charger meets the rest of the live platform.

---

## Must fix before enforce (ordered by consequence)

| # | Severity | Finding | State |
|---|---|---|---|
| F-1 | **BLOCKER (owner decision)** | Customer card top-ups and auto-recharge add to `companies.amount`, the wallet. Calls deduct only from `companies.credits`. The Billing page's "Current balance" is `amount`. `credits` is shown nowhere as a balance. A customer who runs out of plan credits **cannot pay for calls by topping up**, and never sees the balance that is going negative. See task 4. | OPEN |
| F-2 | **HIGH** | Live code overwrites `credits` without regard to call debt. (a) `CompanyUsageBillingHelper` clamps credits to ≥0 before an SMS or fax, then writes the clamped value back. Any SMS or fax paid from the wallet therefore resets a negative call balance to **0**. (b) `plan_upgrade` and `trial_plan_upgrade` in `PaymentController` set `credits = plan.credits`, which also erases debt. Negative balances will not persist, so "flag negative companies" cannot be relied on as a collection mechanism. | OPEN |
| F-3 | **HIGH** | A row that fails to charge poisons the whole run. `charge_one` rolls back correctly, but the exception stops `_run_locked`. Every later row in that tick is skipped, for **every** company, and the next tick hits the same row first. Proven with a trigger that fails one company's billings insert: the tick exits 1, a healthy company scanned later is not charged, and the second tick does the same. | OPEN |
| F-4 | **HIGH** | One-shot commands take `apply` from `CHARGE_MODE` in the environment. HANDOVER tells the operator to `set -a; . /etc/default/charge-ledger`. Once that file says `enforce`, `--reverse-all --reason ...` **without `--apply`** moves money, and so does `--enroll all` without `--apply`. HANDOVER says "dry run first without `--apply`", so this is a trap. Proven for both commands. | OPEN |
| F-5 | **HIGH (owner decision)** | Switching dry-run to enforce charges every call since `CHARGE_FROM`. If `CHARGE_FROM` is the install time and dry-run runs for N days, the first enforce tick bills all N days in one go. That breaks the owner's "no back-charging" decision unless `CHARGE_FROM` is moved to the moment enforce is switched on. HANDOVER does not say so, and its example date (`2026-10-01`) is not the owner's "install time". | OPEN |
| F-6 | MEDIUM | `--enroll all` enrols only the companies that exist at that moment. A company that signs up later is **never charged** (proven). The owner decided "ALL companies are charged". That needs enrolment on signup or a global rule, and neither exists. | OPEN |
| F-7 | MEDIUM (deploy step) | HANDOVER backup `mysqldump mycountrymobile_db companies billings usage_meter` uses mysqldump's default `--lock-tables`. 181 has no `[mysqldump]` defaults (`--print-defaults` is empty). So it takes a READ lock on `companies` and `billings`, which are hot tables, for the length of the dump. Use `--single-transaction --skip-lock-tables` (I used exactly that for my read-only copy). | OPEN |
| F-8 | LOW (deploy step) | HANDOVER `rsync ... schema/004-charging.* mcm-api-new:/root/charging-install/` puts the SQL at `/root/charging-install/004-charging.up.sql`. The next step runs `mysql ... < schema/004-charging.up.sql`, which fails with "No such file". Reproduced with the same rsync into a sandbox. Harmless but broken. | OPEN |
| F-9 | MEDIUM | `companies.uuid` has **no index** on 181. EXPLAIN gives `type: ALL, key: NULL`. The charger's `select ... from companies where uuid=%s for update` under 181's REPEATABLE-READ therefore locks **every** company row for the length of each per-call transaction. Proven on the throwaway copy: while one transaction held that lock, an update to a *different* company waited 2.0 s and timed out. With the lock released (control), the same update took 0.001 s. This is harmless at today's ~56 calls/day. It becomes platform-wide contention if a transaction stalls. The app already does the same kind of unindexed update, so the charger adds to an existing pattern rather than creating it. The fix (an index, or locking by `id`) changes an existing table, so it needs the owner's approval. | OPEN |
| F-10 | MEDIUM | Void→refund does **not exist on live**. 181's `usage_meter` has no `void_reason` column (DDL above; control: `mode` is present). The live `/opt/usage-meter.py` is the first commit and never voids. So `reverse_voided()` returns immediately on 181. A call charged and later found not billable (113 such rows historically, all $0 so far) stays charged until `schema/005` and the new meter are deployed. Option A's deploy steps include neither. | OPEN |
| F-11 | LOW | The charge uses the amount read by the scan, not the amount under the row lock. A row re-rated between scan and lock is charged the old amount (proven: billed 0.20 while the row said 0.50). A row re-rated after it was charged is silently ignored, with no flag (proven). The live meter uses `insert ignore` and never re-rates, so this is latent today. | OPEN |
| F-12 | LOW | A company hard-deleted between scan and charge still gets a `wallet_transaction` debit and a `Balance Deduct` row, but no credits move (`credits_was_null: true`, `plan_uuid '0'`). A company soft-deleted in that window is charged. Rare, but the ledger then says money moved when it didn't. | OPEN |
| F-13 | LOW | Timer robustness. There is no `[Install]` section, so after a reboot of 181 charging **silently stops** until someone runs `systemctl start` again. This is deliberate and documented, but in enforce it means lost revenue with no alarm. Separately, the dry-run CSV is named per day, so each 5-minute tick overwrites it. "Read a day of reports" really means "read the last tick". | OPEN |

---

## Task 1 — test suite, re-run by me

| Claim | Verdict | Evidence (host 215) |
|---|---|---|
| 103 tests pass | **CONFIRMED** | Fresh scratch clone at `4163c9c`, own venv (pymysql 2.2.8). Fresh `mysql:8.4.11` container `audit-charger-8411` (181 runs 8.4.11): **103 passed**. Fresh `mysql:8.0` (8.0.46): **103 passed**. Throwaway `mongo:7` for the message tests. **Control:** the same option A file pointed at a dead port gives **21 errors**, so the suite really uses the database. |
| 25 of them new | **CONFIRMED** | `test_option_a_charging.py` 21 + `test_install_charging.py` 4 = 25 passed. |
| Works with 181's driver | **CONFIRMED** (added check) | 181's `/usr/bin/python3` has **pymysql 1.0.2**. Re-ran the 25 new tests plus my 14 in a venv with pymysql 1.0.2: **39 passed**. |
| Runs under 181's sql_mode | **CONFIRMED** | The fixture sets exactly 181's `@@global.sql_mode` (compared string-for-string with 181). |
| Fixture schema = 181's | **CONFIRMED with a note** | `usage_meter` 20/20 and `billings` 39/39 columns are identical to live `show create table`. The `companies` fixture lacks 5 live columns (`caller_id_name`, `extension_pool_start/end`, `ai_message_used`, `ai_call_used`). All are nullable or defaulted and the charger never touches them. |

**Do the new tests test what they claim?** Mostly yes. Each "nothing changed" test has a control that makes it able to fail.

| Area | Test quality | My check |
|---|---|---|
| Once-only | Good: 3 re-runs, row counts plus credits | Mutation "credits not decremented": 14 fail |
| Concurrent runs | Good: 6 processes with the file lock defeated, plus 8 threads with both locks bypassed | Mutation "ignore GET_LOCK": suite still passes. That is expected (the row lock and unique key still hold), but it means **the DB lock itself is untested**. My overlap tests cover it. |
| Crash mid-batch | Good: a crash seam inside and between transactions, and the test asserts the seam fired (rc 9) | — |
| Void→refund | Good **on the repo's schema** (uses 005 and the new meter). Not representative of 181 (F-10). | — |
| CHARGE_FROM boundary | Good: −1 s / 0 / +1 s | Mutation "drop the filter": 1 fails |
| Dry-run writes nothing | Good: `checksum table` on 5 tables, with an enforce control | Mutation "charge in dry-run": 1 fails |
| Negative balance | Good | Mutation "clamp at 0": 2 fail |
| Zero-cost skipped | Passes, but `classify()`'s zero check is redundant with the SCAN's `would_charge > 0`. Mutating it survives. Two layers, one tested. | — |
| Refund | Good | Mutation "refund skips credits": 3 fail |

**My adversarial cases** (`docs/charger-audit-2026-09-24/test_zz_audit_adversarial.py`,
run from the scratch clone, never added to the metering repo). **14 passed on 8.4.11,
14 on 8.0 and 14 with pymysql 1.0.2.** "Passed" means the behaviour I assert was observed.

| Case | Observed |
|---|---|
| Two timers overlapping, DB lock held elsewhere | Tick prints "holds the database lock" and charges nothing. **Control:** after release, the next tick charges. **Safe.** |
| Two real timer processes, same lock dir, 200 rows | One ran, the other printed "Another charge run is in progress". Exactly $2.00 and 200 billings rows. **Safe.** |
| Re-rated after charge | Extra $0.30 never charged, **no FLAG** (F-11) |
| Re-rated between scan and lock | Charged the stale $0.20. Ledger row says $0.50 (F-11) |
| Company hard-deleted mid-run | Debit and billings row written, credits unchanged (F-12) |
| Company soft-deleted mid-run | Charged (F-12) |
| credits NULL | Dry-run prints "NULL CREDITS"; enforce treats it as 0 → −0.20. **As designed.** |
| Billings insert fails | Credits, wallet row and `usage_meter.mode` **all rolled back** (correct). **But the tick exits 1 and later rows are never charged, twice running** (F-3) |
| Python host TZ=Asia/Kolkata | Boundary unchanged. **Safe.** |
| MySQL global time_zone +05:30 | Boundary unchanged (`start_stamp` is DATETIME, so no conversion). **Safe.** |
| CHARGE_FROM with `Z` / `+05:30` | `Z` stripped (UTC). An offset is **refused**, not misread. **Safe.** |
| `--reverse-all` without `--apply`, env enforce | **Money moved** (F-4) |
| `--enroll all` without `--apply`, env enforce | **Row written** (F-4) |
| Company created after `--enroll all` | Not charged. Control: the enrolled company was charged (F-6) |

Clock facts (181): MySQL `@@global.time_zone=SYSTEM`, `system_time_zone=UTC`,
`now() = utc_timestamp()`, OS UTC. `usage_meter.start_stamp` is UTC: over the last 300 rows,
`created_at − start_stamp` is 8–313 s, which is billsec plus the tick. 215 is also UTC.
The residual risk is a person typing CHARGE_FROM in IST. That errs towards *not*
charging, which is the safe direction.

## Task 2 — live-schema fit (181, read-only)

| Claim | Verdict | Evidence |
|---|---|---|
| Columns the charger uses exist with compatible types | **CONFIRMED** | `billings.type` enum contains `'Balance Deduct'` and `'Refund'`. `mode` enum contains `'Account Balance'`. `bill_no varchar(16)` fits `UM`+10 digits. `status` accepts `'Completed'`. `paid_date date` takes `utc_date()`. `usage_meter.mode varchar(8)` fits `charged`. `companies.credits decimal(10,4)` is signed, so it can go negative. |
| The two new tables don't exist yet | **CONFIRMED** | An `information_schema.tables` query for all five names returned only `billings`, `companies`, `usage_meter` (**control**: the three known tables are found by the same query). |
| 004 DDL is safe | **CONFIRMED** | Two `CREATE TABLE IF NOT EXISTS`, with no `ALTER`, no FK and no trigger. It does not touch any existing table, so it takes no lock on a hot table. |
| Nothing else on 181 is charger-shaped | **CONFIRMED** | No `/opt/charge-ledger*`, `/opt/metering_lock*`, `/etc/default/charge-ledger`, `/var/log/charge-ledger` or unit (**control**: `/opt/usage-meter.py` is listed by the same `ls`). |

**Billing page and admin portal display:**
- **Customer Billing page** (live chunk `statement-DfEVZs3B.js`, fetched over HTTPS):
  `"Balance Deduct":"beyond"`, and `Refund` is in the credit types. The rows are `Completed`, so they
  are "settled" and **not** counted as money due. The description reads sensibly
  ("Call charge: international call to GB, 1.00 min at $0.2000/min, … (exact $0.2345)").
  Two concerns:
  (a) the **"Current balance" on the same page is `company_info.amount`** (live chunk
  `index-CWNQ9rWD.js`), which calls never reduce. The customer sees call charges listed
  but no balance going down (F-1).
  (b) The `Refund` description embeds the operator's free-text `--reason`, or
  `call no longer billable: <void_reason>`. That internal wording will be shown to customers.
- **Volume:** 181 has 516 billings rows in its whole history, and 1,236 priced calls since 3 Aug.
  "One line per call" (the owner's decision) will make call lines the large majority of the list.
- **Admin portal:** the live `Admin/BillingsController` filters `type IN ('Refund','DID Charges',…)`,
  and `Balance Deduct` is commented out in the admin portal's `Billing/constants.ts`
  (source read from worktree `/home/ucaas/wt-admin-portal-platform` on 215, **not**
  checked against the deployed admin bundle).
  Admins will see charger **refunds** but **not the charges**, mixed with card refunds
  (only `mode` tells them apart). Lopsided and confusing. It needs a UI decision.
- No `Balance Deduct` or `Refund` rows exist on 181 today (type/mode census), so there is no
  precedent to match.

## Task 3 — live files vs repo

| Claim | Verdict | Evidence |
|---|---|---|
| Live `/opt/usage-meter.py` = repo first commit | **CONFIRMED** | sha256 `bd151f57…` on both 181 and `a6f710d:usage-meter.py`. HEAD differs (`ca4aeea2…`), as expected. |
| Also | CONFIRMED | `/opt/cdr-ingest.py` = `a6f710d` (`7c45a7a5…`). `/opt/usage_rating_evidence.py` = `a6f710d` (`c5628181…`). The four live meter/ingest units are byte-identical to `a6f710d:systemd/*`. |
| `install-charging.sh` leaves the running meter and ingest alone | **CONFIRMED** | Its file list is only `charge-ledger.py`, `metering_lock.py`, 2 new units and `/etc/default/charge-ledger`. None exists on 181. I ran `--check`, `--apply` and `--rollback` in a sandbox **seeded with copies of the live 181 files**. Apply added exactly 4 files, changed no existing hash, and made one systemctl call (`daemon-reload`). Rollback restored the **byte-identical** pre-state. |
| Caveat | — | `--apply` runs a global `systemctl daemon-reload`. That is normally harmless, but it also picks up any other unit file someone has edited and not reloaded. Run `systemctl status` / `systemd-analyze verify` first. Running `--apply` twice makes the rollback restore the first install rather than remove it (the manifest is last-wins). |

## Task 4 — which balance does a top-up fill? (181, live `dist`)

**Plain answer: top-ups and auto-recharge fill the wallet (`companies.amount`). Calls would
drain the plan credits (`companies.credits`). The two never meet.**

- `PaymentController` Stripe webhook, `triggered_by === 'add_fund'` (≈ line 2764): `company.amount = updatedWalletAmount; company.save()`, billings row `Account Refill`/`Fund top-up`. `addFundV2` (line 1507) builds the intent from `getCompanyDetail.amount + charge_amount`.
- `purpose === 'auto_recharge'` (≈ line 2816): `company.update({ amount: amount + refill })`.
- `CronController.autoRechargeLowBalanceHandler` (line 212) reads `company.amount` against `threshold_amount`. It never looks at `credits`.
- `credits` is only **set** from `plan.credits` on `plan_upgrade` / `trial_plan_upgrade` (lines 2923, 3023), which overwrites and does not add. It is **not** refreshed monthly: `CronController.js` has no `credits` reference (**control**: the same grep finds it in 10 other dist files).
- SMS and fax (`CompanyUsageBillingHelper`, lines 40–75) use credits only if they cover the whole charge, otherwise the wallet. They also write `credits = max(credits,0) − used`, which wipes any negative (F-2). The helper writes no billings row (0 matches for `Billing`; control: `Company_1` 3 matches), so the builder's claim holds.
- Billing page "Current balance" = `company_info.amount` (live bundle, HTTPS).
- Live balances (181, 73 non-deleted companies): every one has `credits > 0` (41 × $20, 25 × $5, …, $1,064.16 in total). 37 have wallet money ($665.67 in total).

**Consequence.** Under option A as built, a company that uses up its $5 or $20 of plan
credits goes negative on calls. Its card top-ups and auto-recharge can never pay that
off. The screen shows a healthy wallet balance. And the next SMS or plan upgrade
silently resets the debt. **To charge calls the way SMS and fax are charged, the
charger must fall back to `amount` when credits are short** (or the owner decides that
calls come from the wallet). That also answers the Dialpad-style question: a
"block international at zero, auto-recharge below $5" policy only works if calls and
recharge share one balance. Today recharge fills `amount`.

## Task 5 — dry-run on a fresh copy of live data

Copy taken at **2026-09-24 13:47:11 UTC** from 181 with
`mysqldump --single-transaction --skip-lock-tables` (no table locks): `usage_meter`
7,537 rows, `companies` 84, `billings` 516. It was loaded into `audit-charger-live`
(mysql 8.4.11, with 181's sql_mode) with `schema/004` applied. The charger was run from the scratch clone.

| Run | Result | Fingerprint (`checksum table` × 5) |
|---|---|---|
| Nobody enrolled, FROM = now−24h | WOULD DEBIT 0. 14 companies, 56 calls, **$2.3600** listed as "would charge if enrolled". Before CHARGE_FROM: 1,180 rows, $38.9270 | unchanged |
| `--enroll all --apply` (throwaway only) | enrolled 73 companies | **changed** (0 → 2803359087). This is the **control** that proves the fingerprint detects writes |
| All enrolled, FROM = now−24h | **WOULD DEBIT 56 rows, $2.3600** | unchanged |
| All enrolled, FROM = now | **WOULD DEBIT 0 rows, $0.0000**. Before: 1,236 rows, $41.2870 | unchanged |

**Reconciliation:** a direct SQL `count, sum(would_charge)` over the same window gives
**56 / $2.3600 / 14 companies, 0 missing, 0 deleted**, on the copy **and on 181 itself**.
2 + 38.927 = 41.287 ✓. The builder's platform figure was re-derived on 181:
`start_stamp >= '2026-08-03'` up to 23 Sep 07:16 gives **1,085 calls, $34.9415, 40 companies**.
**CONFIRMED.** The "24 team companies $7.73" figure was **not rechecked**: I did not
reconstruct the builder's team list. It stays **PLAUSIBLE**.

Note: 181's `credits` distribution has no zero-credit companies today. The HANDOVER's
"TestersCompany2 credits 0.0000 → −4.88" example no longer matches live data.
181's `/root/backups/credit5-20260924` suggests credits were changed today by someone
else. Not investigated.

## Task 6 — deploy and rollback steps in HANDOVER "Option A"

| Step | Risk | Verdict |
|---|---|---|
| `rsync … schema/004-charging.*` then `mysql < schema/004…` | Path mismatch, step fails | F-8 |
| `mysqldump … companies billings usage_meter` | READ lock on hot tables | F-7: add `--single-transaction --skip-lock-tables`, and back up `company_billing_mode`/`wallet_transaction` once they exist |
| `schema/004` | New tables only, no locks on existing ones | OK |
| `install-charging.sh --apply` | Starts nothing; env file created with empty CHARGE_FROM, so every run refuses | OK (sandbox-proven) |
| Service runs as root, DB user from `/var/www/prod/default-api/.env` | `DB_USER=mcmuser` (the app user, not MySQL root). Its privileges are broad, which is pre-existing and not this change | OK for the charger |
| `set -a; . /etc/default/charge-ledger` | Exports CHARGE_MODE into the shell, so later one-shot commands apply without `--apply` | F-4 |
| `CHARGE_FROM='2026-10-01'` example | Contradicts the owner's "install time" | Fix the doc |
| `systemctl start charge-ledger.timer` | Starts dry-run ticks every 5 min, not enforce. Lost on reboot | F-13 |
| Dry-run → enforce "next tick charges" | Back-charges the dry-run period | F-5 |
| Rollback: `CHARGE_MODE=off` / `stop timer` / `--reverse-all` | Works (tests plus my runs). `--reverse-all` must be run with `CHARGE_MODE` **not** exported (F-4). `004.down` drops the financial ledger; its header warns about this correctly | OK with F-4 |

## Per-claim summary

| Builder claim | Verdict |
|---|---|
| Each priced row is taken off credits exactly once, with a billings row in the same transaction | **CONFIRMED** (their tests, my mutations, my overlap runs) |
| Voided rows are refunded once with a Refund row | **CONFIRMED on the repo schema; not active on live** (F-10) |
| CHARGE_FROM mandatory, never charges before it | **CONFIRMED** (boundary, TZ, offset refusal) |
| Modes off / dry-run (default) / enforce | **CONFIRMED** for the timer path; **REFUTED as a safety property for one-shot commands** (F-4) |
| Credits may go negative, flagged | **CONFIRMED** in the charger; **REFUTED as durable** on live (F-2) |
| Two-person enrolment | **CONFIRMED** (same-person refused). Note that `--enroll all` misses future companies (F-6) |
| Packaging: timer not enabled, installer touches nothing else | **CONFIRMED** (sandbox with live copies) |
| 103 tests / 25 new, on 8.4.11 and 8.0 | **CONFIRMED** |
| Dry-run matches ledger: all companies $34.94 since 3 Aug | **CONFIRMED** |
| 24 team companies $7.73 | **PLAUSIBLE** (not rechecked) |
| Live `/opt/usage-meter.py` = first commit | **CONFIRMED** |
| "The customer Billing list shows both without any change" | **CONFIRMED that the rows render**; **REFUTED that the result is sensible**: the balance on the same page is the wallet (F-1) |
| `sendLowBalanceEmailAlertCron` watches `amount`, not `credits` | **CONFIRMED** (reads `["uuid","name","amount"]`) |

Nothing in this audit is marked CONFIRMED on the builder's word alone.
