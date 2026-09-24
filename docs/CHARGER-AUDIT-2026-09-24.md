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

---

## Re-audit, 24 Sep 2026 — head `d35ede6`

**Target:** same branch, now `d35ede6` (`8c04f23` fixes, `d35ede6` handover). I checked the
sha on `github-backup` and on the 215 working copy, and they match. I audited a fresh
clone from the remote. **Freshness cutoff: 2026-09-24 14:40 UTC.** Same rules as before:
181 was read only (`select`, `show`, `sha256sum`, a `mysqldump --single-transaction
--skip-lock-tables` of three tables). All writes went to throwaway containers on 215
(`audit2-*`, since removed, along with the data copy). Nothing was installed.
**Scope drift: none.**

### Headline

**The builder fixed what was asked, and every fix holds under my own retest.**
Dry-run on live is safe. **Enforce is safe for the charger itself.** What remains
is outside the charger (the default-api top-up race) plus two monitoring gaps and
three screen/UI gaps. None of them makes the charger take the wrong amount, but they
should be decided before the owner relies on the numbers.

### Suite

| Check | Result (host 215) |
|---|---|
| Full suite, fresh `mysql:8.4.11` | **131 passed** |
| Full suite, fresh `mysql:8.0` | **131 passed** |
| Charger and installer files | **52 passed**: `test_option_a_charging.py` 47 + `test_install_charging.py` 5 |
| Same 52 with 181's pymysql **1.0.2** | 52 passed |
| **Control**: the same file against a dead port | 47 errors |
| My mutations of the new fixes | 8 of 10 caught. **Survived:** M2 (the environment's `CHARGE_MODE=enforce` treated as `--apply`) and M4 (a one-person `enforce` row written into the DB by hand). The code handles both correctly; the builder's suite just doesn't pin them. My `test_v8_*` cases now do. |

### Builder claims 1–11

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | One balance: credits first, then wallet, split recorded, refunds go back to the source | **CONFIRMED** | `test_v4_split_and_refund…`: credits 0.10 + wallet 1.000, call 0.25 → credits 0, wallet 0.850. The ledger carries `credits_micros`/`wallet_micros`/`unpaid_micros`/`priced_micros`. `--reverse --apply` restores exactly 0.10 / 1.000. Mutation M5 (no split): 7 fail. |
| 2 | Never below zero; shortfall = ledger debt collected later; SMS clamp and plan upgrade can't wipe it | **CONFIRMED** | `test_v4_debt_survives…`: 5 calls on a $0.05 company → balances 0/0, debt 0.95. I replayed the SMS clamp (`greatest(credits,0)`) and a plan-upgrade overwrite (`credits=20`). The next tick printed "collected $0.9500" and left credits at 19.05. A second tick collected nothing more. `min(credits)` and `min(amount)` stayed ≥ 0. Mutation M6 (no recovery): 2 fail. Caveat R-4 below. |
| 3 | Each row isolated: rolled back, retry count and reason, run continues, parked after 12, `--retry-failed --apply` | **CONFIRMED** | `test_v1_poison…`: the poisoned company is untouched and the healthy company is charged in the same tick, exit 3. `test_v5_…`: 12 ticks exit 3, then parked (`gave_up_at` set). Tick 13 exits **0**. `--status` shows "1 given up". Mutation M1: 2 fail. Caveat R-2. |
| 4 | Nothing writes without `--apply`; the env file can only switch off; handover no longer sources it | **CONFIRMED** | `--reverse-all` with `CHARGE_MODE=enforce` and no `--apply`: checksums unchanged (control: with `--apply` it refunds). `--enroll`/`--mode` are refused (rc 2). The timer command under a dry-run switch, with and without `CHARGE_MODE=enforce`, leaves all 8 tables' checksums unchanged (control: under the enforce switch they change). HANDOVER has no `set -a`/`. /etc/default` (the grep's control: the same pattern finds the "never source" line). The env example has `CHARGE_MODE=` empty. |
| 5 | Enforce needs two different people, stamps `charge_from` now, an earlier start is refused | **CONFIRMED** | I ran the real `--switch` command. One name → rc 2. A/A → rc 2. A/B without `--apply` → no row. With `--apply` → `charge_from` = DB now. A call 5 s before is not charged; a call after is. `--apply --from 2026-01-01` → rc 2 "REFUSED". Logged in `charge_switch_log`. A hand-written one-person enforce row runs as DRY RUN (`test_v8`). Caveat R-5. |
| 6 | All companies charged by default, including new sign-ups; opt-out needs two people | **CONFIRMED** | `test_v1_company_created_after_switch…`: charged. The builder's f6 test plus mutation M9 (one-person opt-out honoured): 1 fails. `--opt-out all` is refused. |
| 7 | Backup uses `--single-transaction --skip-lock-tables` | **CONFIRMED** | HANDOVER line 124. |
| 8 | Handover paths fixed | **CONFIRMED** | I ran the HANDOVER's `rsync -aR …` into a sandbox. `schema/004-…`, `schema/007-…`, `schema/optional/` and `systemd/` all land where the next commands look. |
| 9 | Only one company row is locked; the index is an optional separate migration | **CONFIRMED as worded, but the effect I reported persists until the index exists** | `test_v6`: while the charger holds its lock (by `id`), an update of **another** company **by id** goes straight through. The same update **by uuid** still times out at 2 s, because the app's own unindexed `where uuid=` scans into the locked row. The builder states this as known gap 3. The lock lasts milliseconds per call. `companies.uuid` is unique on 181 (84/84), so `lock_company`'s one-id rule holds. The optional index is `INPLACE, LOCK=NONE` with a 5 s `lock_wait_timeout`. |
| 10 | Void refunds disabled this release; every run says NOT ACTIVE | **CONFIRMED** | It prints on every tick and in `--status`, both on the throwaway copy of 181 and in `test_v7`. |
| 11 | Smaller points | **CONFIRMED**, one note | The price is re-read under lock (my stale-scan case now charges 0.50; mutation M7 caught). Re-priced rows are flagged every tick. A company deleted mid-run (hard or soft) → `company_gone`, nothing written (M8 caught). The timer has `[Install] WantedBy=timers.target` and HANDOVER enables it at the enforce step. The installer never calls `enable` (the fake-systemctl log shows only `daemon-reload`). **Double install then rollback:** live-copy hashes are unchanged and the charger files and units are removed, **but the second install's two `.bak-charging-*` files stay in `/opt`**. That is harmless clutter, not the exact pre-state. |

### My old adversarial file: "4 pass, 10 fail — every failure is a fixed defect or a removed flag"

**CONFIRMED, case by case** (`test_zz_audit_adversarial.py` against `d35ede6`):

| Case | Now | Why |
|---|---|---|
| DB lock held elsewhere | pass | unchanged, still safe |
| TZ host / TZ MySQL / `Z` and offset | pass ×3 | unchanged, still safe |
| Two real timers, same lock dir | fail | uses the removed `--mode` (rc 2). Re-expressed as `test_v1_overlap…`, which **passes**: exactly $2.00 and 200 rows |
| Re-rated after charge | fail | it is now **flagged** (my old assert recorded "no FLAG") |
| Re-rated between scan and lock | fail | it now charges the locked 0.50 (the old assert recorded the stale 0.20) |
| Hard-deleted mid-run | fail | now `company_gone`, nothing written |
| Soft-deleted mid-run | fail | now `company_gone` |
| NULL credits | fail | credits stay NULL, never go negative, and the shortfall is ledger debt (re-expressed, passes) |
| Billings insert fails | fail | the run now continues, exit 3, and the healthy company is charged (re-expressed, passes) |
| `--reverse-all` env enforce | fail | now stays dry (re-expressed with a control, passes) |
| `--enroll` env enforce | fail | the flag is removed (rc 2) |
| New company after enrol-all | fail | uses the removed `--enroll`. Re-expressed: a new company **is** charged |

My new file `docs/charger-audit-2026-09-24/test_zz_audit_v2.py` has **19 cases, all passing on
8.4.11 and 8.0, and on 8.4.11 with 181's pymysql 1.0.2**. Cases named `_GAP` assert an open issue.

### Dry-run on a fresh copy of live data

The copy was taken at 2026-09-24 14:39:26 UTC with non-locking `mysqldump`. `schema/004` and `007` were applied, and I followed the HANDOVER sequence.

| Step | Result | Checksums of all 8 tables |
|---|---|---|
| Timer command, no switch row | `REFUSED: the switch is not set`, rc 2 | unchanged |
| `--switch dry-run --by auditor --apply` | switch row plus log row | **changed only** `charge_switch` and `charge_switch_log` (the control) |
| Timer tick under the dry-run switch (from = now) | **WOULD DEBIT 0, $0.0000**, "void refunds: NOT ACTIVE" | unchanged |
| One-off `--from` now−24 h | **59 calls, $2.5200, 13 companies**, $0 unpaid | unchanged |
| One-off `--from 2026-08-03` | **1,240 calls, $41.4670, 41 companies**, $0 unpaid | unchanged |

The same SQL on the copy **and on 181** gives 59/$2.52/13 and 1,240/$41.467/41. The builder's
figures reproduce exactly on 181 for their 14:15 cut: 24 h window **58 / $2.5000 / 13**, and since 3 Aug
**1,239 / $41.4470**. **CONFIRMED.** Every company is fully covered today (all 73 have credits of $5–$20).

181 state re-checked: none of the 5 new tables exists (the control query finds the 3 old
ones). `companies` has only `PRIMARY`. `/opt/charge-ledger.py` and the timer are absent. The live
`/opt/usage-meter.py` and `/opt/cdr-ingest.py` hashes are unchanged (`bd151f57…`, `7c45a7a5…`).

### Remaining findings (all OPEN)

| # | Severity | Finding |
|---|---|---|
| R-1 | **HIGH, outside the charger, pre-existing** | Issue (a), **CONFIRMED** in the running code. 181's `PaymentController.js` mtime is 19 Sep 07:16, older than the process start (24 Sep 11:56), so this is the code that runs. Lines 2766–2770: `company.amount = Number(metadata.amount); company.save()`, where `metadata.amount = wallet at checkout start + top-up` (addFundV2, ≈ line 1617). Lines 2816–2818 (auto-recharge): an unlocked read-add-write. **Consequences:** a wallet charge (charger, SMS or fax) made while a checkout is open is undone and the customer keeps it (`test_v4_topup…` replays this). A wallet refund in that window is lost to the customer. And, independent of the charger, **two overlapping top-ups, or an auto-recharge landing during a manual checkout, lose one whole top-up of the customer's own card money**. Fix in default-api: an atomic `amount = amount + X` (Sequelize `increment`) under a row lock, keyed on the payment intent. **Charger exposure today is small**: the wallet is touched only once credits run out, and every company still has credits. The customer-money loss is the real problem, and it needs its own row and owner. |
| R-2 | MEDIUM (monitoring) | Failures go quiet. The unit has `SuccessExitStatus=3`, so a tick with failing rows counts as **success** to systemd (no failed state, no `OnFailure`). A row parked after 12 tries makes later ticks exit **0**. HANDOVER's "alert on exit 3" has no mechanism behind it. Only `--status` shows parked rows. Needs a check that reads `charge_failure` (or `--status`) and alerts. |
| R-3 | MEDIUM (UI, owner decision) | The customer can't see debt collection. Debt collection writes **no billings line** (`test_v4_debt_collection…`). A customer sees "…$0.25 unpaid, taken from your next top-up", then a $10 top-up, and then a wallet of $9.80 with no line explaining the $0.20. "Current balance" still shows the wallet only, not credits or debt (builder's known gap 5). The admin list still shows refunds but not charges (known gap 4). |
| R-4 | LOW | Sub-mill rounding. `split()` rounds the wallet share to 0.001 half-up (like the SMS helper). If credits cover all but <0.0005, **the remainder is neither charged nor recorded as debt** (e.g. `split(0.2345, credits 0.2341, wallet 5)` → wallet 0, unpaid 0; 0.0004 lost). A wallet-only 0.2345 call takes 0.235. At most half a mill per call either way. |
| R-5 | LOW | Re-running `--switch enforce` (e.g. to change approvers) re-stamps `charge_from`. Calls already metered between the two stamps but not yet ticked are **never charged** (`test_v2_rerunning…`). This is "no back-charging" applied strictly. Document it: switch once, and don't re-run it to fix names. |
| R-6 | LOW | Double install then rollback leaves two `.bak-charging-*` files in `/opt` (see claim 11). |
| — | carried over | F-10 stays by design (void refunds off). F-13 dry-run phase: the timer is `start`ed, not enabled, so dry-run reporting stops at a reboot. That is acceptable before enforce. |

### Issue (b): the router's zero-balance block should subtract debt

The router build is `dialplan-router/build/intl-credit-block-20260924` (board claim `7c5f4481`,
TESTED at `49aae99`, **not audited here**, not deployed). It blocks when
`credits + amount <= 0`. With this charger, balances never go below zero and debt lives
in the ledger. So a company in debt at $0 **is** blocked, which is correct. The gap: a top-up
smaller than the debt lets calls through until the next tick (≤ 5 min) collects it,
and then the company is blocked again. **Severity: LOW.** The window is 5 minutes. The
amounts are cents today. And a call-start block is inherently leaky anyway, because a long call
can overrun any balance and is metered only after it ends. Subtracting debt is still right. If
the router reads `wallet_transaction` it must fail open when that table is absent. Not a
blocker for the charger's enforce.

### Re-audit verdict

| Question | Answer |
|---|---|
| Deploy in **dry-run** on 181 | **Yes, with the owner's yes.** It creates 5 new tables (`004` + `007`; the only `ALTER` is on the brand-new empty `wallet_transaction`, nothing on existing tables), installs files, writes a switch row, and starts dry-run ticks. Proven to change no balance or billing data. |
| Switch to **enforce** | **The charger is ready.** Before flipping it, I'd want: **R-1 owned and scheduled** in default-api (customer-money bug, pre-existing); **R-2** an alert on failing or parked rows; **R-3** the owner's decision on how debt collection and the balance appear on the Billing page. None of these makes the charger take a wrong amount. |

Rows moved: F-2, F-3, F-4, F-5, F-6, F-7, F-8, F-10 (now honest), F-11, F-12 → **CONFIRMED fixed**.
F-1 → **CONFIRMED fixed for money** (a top-up now pays for calls via the wallet and debt
recovery), **still OPEN for display** (R-3). F-9 → **CONFIRMED** as a single-row lock, but the
app's uuid updates still wait until the optional index exists. F-13 → **CONFIRMED** (reboot-safe at
enforce, appending report), with the new R-2 opened.

---

## Meter dial-number fix audit, 24 Sep 2026 — `metering/fix/meter-dial-normalise-20260924` @ `52d279f`

**Freshness cutoff: 2026-09-24 15:30 UTC.** I audited a fresh clone from `github-backup`. The
branch sits on `58635c6`, not on the charger branch. `git merge-tree` against the charger
(`d35ede6`) shows **only `HANDOVER.md` conflicts**; the code merges cleanly.

**Scope note, said plainly:** my first read-only extract from 181 used a remote script that
wrote five temporary TSV files to **181's `/tmp`** (`/tmp/ax-*.tsv`), streamed them back and
deleted them in the same command. Nothing else on 181 was written, and the second extract
streamed straight back with no temp files. The live meter (`/opt/usage-meter.py`, still
`bd151f57`, root:root 0755, mtime 18 Sep) and the dry-run charger were not touched. All
tests ran in throwaway containers on 215 (`audit4-*`), which are now removed, and the
extracts are deleted.

### Per-claim verdicts

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Outbound dial strings use the router's rule, copied word for word from dialplan-router `d51467d` `router/admission.py`; strings with a letter keep the old reading | **CONFIRMED** | `d51467d` is the pushed tip of `github-backup/dialplan-router/build/intl-credit-block-20260924`. `GATE_MIN_E164_DIGITS`, `gate_dial_digits` and `gate_number` are **text- and AST-identical** to the patched meter. The router's `meter_normalise` body is AST-equal to live `normalise`. The patched file differs from live `bd151f57` by exactly 4 hunks (the import, the inserted block, and 2 call sites). Letters, `sip:` and `tel:` URIs are all unchanged (INTERNAL). On 181, every answered outbound string containing letters is a routing token (`<uuid>_<uuid>` CONFERENCE ×80, bare uuids, QUEUE hashes, `<uuid>.mp3`), so keeping them unpriced is correct. |
| 2 | Tests enforce the identical copy; shared vectors 37 fixed + 80k random | **CONFIRMED** | 37 cases in `dial-vector.json`. 20,000 strings × 4 prefixes = 80k, for each of two meter variants. The AST test has a control. **Control run:** with `ROUTER_REPO` missing, the parity file gives 79 errors instead of skipping. The check is pinned to `d51467d`, so if the router changes during its own audit, `ROUTER_COMMIT` must be moved and the copy refreshed. |
| 3 | Fresh 181 copy: router vs meter 0 mismatches; the old meter shows the 8 | **CONFIRMED** (the call count is PLAUSIBLE) | My own read-only extracts, run through the builder's tool. **Meter's population** (outbound, not deleted, not voicemail): 15,362 calls. **All outbound**: 19,853 calls. Both give: number mismatches **0**, patched-vs-gate verdict mismatches **0**, untouched meter **8** (all INTERNAL → INTERNATIONAL). I could not reproduce the builder's exact 15,958 population, but the results are identical on both of mine. |
| 4 | Exactly six intended changes | **CONFIRMED for the golden fixture; REFUTED as a description of every behaviour change** | All six shapes change exactly as stated in my run. But my adversarial strings (`adv_dial.py`, against the most-used plan's real rate card, 92,622 rows) show more changes the fixture does not name. **011 + 10 digits** is now read as a country code (`0114155550123` → **CH**, previously US domestic); this is the documented (b) rule, correct if the carrier really gets the 011, but it is a change. **00 + 7 digits beginning with 1** (`001234567`) → **DOMESTIC/US** (previously UNRATED). **Feature-code or pause shapes followed by a number** turn into other countries: `*72 2125550100` → **RU**, `#31#2125550100` → **NL**, `2125550100,,123` → **MA**, `**2125550100` → US, `*67 2125550100` → UNRATED. Also flag-emoji and separator-split numbers now price. None of these appears in answered 181 traffic (see 6), so the real effect is the builder's 1 row, but the list is longer than six. |
| 5 | Only 1 historical answered row rates differently ($0.02); old rows never re-priced | **CONFIRMED** | Tool on both extracts: **1 ledger row, $0.02** (`\919…`, 15 Sep, 7 s, INTERNAL → IN). Live meter code, read by me (lines 319–343): watermark = `max(call_history_id)` per tenant from `usage_meter`, `select … where id > watermark`, `insert ignore` on `(db_name, call_history_id)`. A row at or below the mark is never read again, and the builder's `test_history_is_never_re_rated` passes. The only first-time rating is a tenant with **no** ledger rows (it reads from id 0), which is first metering, not re-pricing. |
| 6 | 15 unanswered calls read differently, including feature-code-like strings | **CONFIRMED** | 15: 6 → DOMESTIC/US (flag emoji), 5 → IN (separators), 2 → UNRATED, 2 → KZ. All have billsec 0. |
| 7 | 170 tests pass (92 new) | **CONFIRMED** | Fresh `mysql:8.4.11`: **170 passed**, and the 3 new files give **92 passed** (parity 81, golden 3, package 8). Control: dead DB port → errors. |
| 8 | `apply.sh --check/--apply/--rollback`, atomic swap, no restart | **CONFIRMED safe** | Details below. |

### `apply.sh` (task 5)

- **Swap mid-run:** it is safe. The meter is a `Type=oneshot` run every 60 s. Python reads the whole script when a tick starts, so a running tick keeps the old code. The new file is staged as `/opt/usage-meter.py.new-<stamp>` in the **same directory** and moved over the original, so the swap is a single atomic rename. Sandbox proof over a copy of the live files: a loop hashed the target **2,700 times** during apply → rollback → apply → rollback, and saw only `bd151f57` (2,676) and `c45f0ac3` (24), never a partial or missing file.
- **Owner and mode:** `install -m 0755` run as root gives **root:root 0755**, the same as live. Rollback uses `cp -p` from a backup whose sha is checked.
- **ExecStart:** live `usage-meter.service` is `ExecStart=/usr/bin/python3 /opt/usage-meter.py --apply`, with no drop-ins, no `User=` and no `WorkingDirectory=`. That matches `apply.sh`'s default `TARGET`. Python never caches the main script, so no stale bytecode can survive.
- **Guards:** both directions check the sha. A tampered target is **refused** by both `--apply` and `--rollback` (tested). Running `--apply` twice is a no-op. The load test imports the patched file beside the live `usage_rating_evidence.py` (the main block is guarded, so nothing runs). Small note: each apply leaves a `.bak-dialfix-*` in `/opt`, which is harmless.

### Feature codes (task 6)

**Safe today, with one latent risk.**
- **What real users dial:** the platform's feature codes on 181 are `*70`–`*79` (park), `*97` (voicemail) and `*99NNN`/`*998NNN`. There are 130+ answered rows. Every one stays **unpriced under both old and new**, because they have ≤ 7 digits. The live router (`running/dialplan_service.py`) handles only `*7X`, `*97` and `*99NN…`.
- **The long feature-code-like strings on 181** (`*#978…`, `#*123…*#`, `777..*#…`, `777…*..`) are 6 rows, and **every one is unanswered** (billsec 0). The meter never reads unanswered calls (`billsec > 0` in its query), so they cannot be charged.
- **The latent risk:** a code-plus-number string would be priced as a **different country** (`*72` + NANP → Russia, `#31#` → Netherlands, a `,,` DTMF pause → Morocco) by both the meter and the router gate. There are 0 such rows today and no router handler for them. **If "*67 + number" (withhold caller ID) or similar is ever added, both must first treat a leading `*`/`#` as "not a dial string"** (change the router, then re-copy). This is not a deploy blocker today.

### Verdict

**Safe to deploy to 181 with the owner's yes.** There are no blockers. Conditions:
1. The router rule it copies (`d51467d`) is itself unaudited and undeployed. The meter's behaviour stands on its own evidence above, but if the router's audit changes the rule, the meter copy must follow (the pinned parity test will fail until it does).
2. Resolve the `HANDOVER.md` conflict before merging with the charger branch.
3. Correct the handover's "exactly six" wording to list the other shape changes above.

Artefacts: `docs/charger-audit-2026-09-24/adv_dial.py` (adversarial strings) and `real_feat.py` (181 feature-code census, digits masked).
