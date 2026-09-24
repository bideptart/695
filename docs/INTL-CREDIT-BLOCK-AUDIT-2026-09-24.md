# Audit: block international calls at zero balance (MCM_INTL_CREDIT_V1)

Auditor: Claude (auditor role), 24 Sep 2026. Independent of the builder (voip-engineer subagent).
Build audited: `dialplan-router/build/intl-credit-block-20260924` at `49aae99` in `bideptart/mcm-backend`
(worktree `/home/ucaas/wt-intl-credit-dialplan-router`). Remote ref checked: `git ls-remote github-backup` returns `49aae99ecef0…`.

**Freshness cutoff: 2026-09-24 14:30 UTC.** Everything below about 181 was read between 14:08 and 14:30 UTC.
Anything on 181 after 14:30 needs a retest.

**Nothing on 181 was changed.** No files, no `.env`, no reloads, no DB writes. All 181 SQL ran in a
`SET SESSION TRANSACTION READ ONLY` session through a runner that refuses anything but SELECT/SHOW/EXPLAIN
(`docs/intl-credit-audit-20260924/q181.py`). The deployer dry run (`apply-intl-credit.sh mcm-api-new`) was
**not** re-run by the auditor: the permission system refused it as a production-deploy action, so the
deployer is reviewed by reading only.

Scope drift: none. No application source, patch or config was edited. One disclosure: a shell `source` of
181's `.env` failed on a parenthesis and printed the `MYSQL_DSN` line (with the app DB password) into this
audit session's terminal output. It was not written to any file, commit or report.

---

## Overall verdict

| Question | Answer |
|---|---|
| Safe to deploy in **shadow** on 181? | **Yes, with the owner's approval and a coordinated window**, after must-fix M5 (re-check the live sha immediately before the rename). In off and shadow the patched router answered 2,592 real HTTP requests byte-for-byte like the unpatched router, in every mode spelling. Nothing on 181 is patched today. |
| Safe to switch to **enforce**? | **No, not yet.** Three evidenced holes (M1 junk-character bypass with a real connected call on record, M2 forwarding not covered while the meter charges it, M3 the web phone tells the user "destination is barred" instead of "top up") and one plausible hole (M4). Enforce would block nobody today anyway: no live company is below $5. |

The builder's work is careful. The rule is a faithful copy of `/opt/usage-meter.py`: I found **0 verdict
mismatches across 15,944 real outbound calls** from 181. The holes are places where the meter itself is
blind, and places the rule never looks at. Copying the meter copied its blind spots.

---

## Verdicts per claim

| # | Builder's claim | Verdict | Evidence (host named) |
|---|---|---|---|
| C1 | Live router `/opt/fs-xml-api-1.2.5/dialplan_service.py` changed 24 Sep 07:18, 351,806 bytes, sha `38905f2a…`, process started 07:18:44 | **CONFIRMED** | 181, 14:08 and again 14:30 UTC: `sha256sum` = `38905f2ac33c885f…eb6cdf1`, `stat` 351806 bytes, mtime `07:18:13.48`; `ps -o lstart` of MainPID 1212020 = `07:18:44` (process newer than file). systemd journal: Stopping 07:18:45.725, listening 07:18:45.881. No sibling `.py` newer than the process (newest: `routing_options.py`, `group_mailbox.py` 23 Sep 11:47). |
| C2 | Patch inserts ~50 lines just before carrier selection | **CONFIRMED** | 215: patched a fresh read-only copy; builder test `test_the_patch_only_inserts` (1 line changed, 50 added) passes against that copy. Gate sits after the unknown-extension, high-risk, country and transfer-policy refusals and before `get_outbound_provider()` (post-conditions in `patch_intl_credit.py`, re-run). |
| C3 | Reuses `router/admission.py` from the 21–22 Sep programme | **CONFIRMED, with a note** | The file is on `main` (commit `2d72193`); this branch appends 346 lines. It is **not installed on 181** (`ls /opt/fs-xml-api-1.2.5/` shows no `admission.py`; control `toll_fraud.py` listed). So the deploy installs the whole 906-line module for the first time. Its import-time statements are constants only (read). |
| C4 | `INTL_CREDIT_MODE` off/shadow/enforce; default and any typo = shadow | **CONFIRMED** | 215 HTTP: router started with the mode unset, `off`, `shadow`, `nonsense` → 0 differences each; `enforce` → 279 differences, all refusals. Code: `intl_credit_mode()`. |
| C5 | Refuse when `ifnull(credits,0)+ifnull(amount,0) <= 0` and the call costs money under the meter's rules | **CONFIRMED for the calls it sees** | 215 HTTP, enforce, synthetic companies: refused at credits/amount 0/0, NULL/NULL, −4/+2, pool-exhausted; allowed at 20/5, 0/3, −4/+5 (credits below zero, wallet above: allowed because the sum is +1). Real-data parity: 15,944 outbound `call_history` rows from all 84 tenant DBs on 181 (748 distinct numbers), classified by the live meter (`/opt/usage-meter.py` sha `bd151f57…`) and by the gate at a forced $0 balance with the live rate card (92,622 rows, `de4e5055…`): **0 verdict mismatches** (8,322 DOMESTIC, 4,065 INTERNATIONAL refused by both, 2,176 INTERNAL, 1,371 CAMPAIGN, 7 UNRATED, 3 emergency). The live card has no duplicate active prefixes, so the tie-break difference (gate `id ASC`, meter unordered) cannot bite today. |
| C6 | Never refused: domestic, included countries, pool with minutes left, dialler engine calls, unrated, extensions, emergency | **CONFIRMED** | 215 HTTP enforce, 8 companies × 4 call types: 26 emergency spellings (`911`, `+911`, `9911`, `9-911`, `9 911`, `1-911`, `+1 911`, `00112`, `+44 999`, `0044999`, `000`, `+61000`, `933`, `911#`, `*911`, `(911)`, `9,911` …) → 0 refusals. Domestic in 10 spellings → 0. Dialler engine legs (`forward_type=CAMPAIGN`) → 0 of 648. Pool company with 1 minute left: GB landlines allowed, GB mobiles refused. **Not** covered: forwarded calls — see M2. |
| C7 | Numbers of 7 digits or fewer are decided before any DB read | **CONFIRMED** | Code: `meter_normalise()` returns before `lookups.company()`. Builder test `test_short_numbers_never_reach_a_lookup` (asserts zero queries) passes on the live copy. This is also the source of M4. |
| C8 | Refusal is SIP 403 "Insufficient international credit"; 402 avoided because Kamailio maps it to 486 | **CONFIRMED (config level)** | 181 `/etc/kamailio/include/routing.cfg` (mtime 10 Sep; Kamailio PID 3849597 started 15 Sep, so the file is what runs): user INVITEs go through `route[INVITE]` → `t_on_failure("DIALOG_FAILOVER")` (line 181); `failure_route[DIALOG_FAILOVER]` line 311 `t_check_status("400|403|407|480|486|488") → exit` relays the reply unchanged, reason phrase included; everything else not 408/5xx ends at line 323 `send_reply("486", "Network Congestion")`. WSS (web phone) and SIP phones take the same route. Not proven with a real SIP trace (no call placed). |
| C9 | Fail open: DB down or slow → call proceeds, `intl_credit.lookup_failed` logged; query time limits; 15 s cache | **CONFIRMED for slow/locked; REFUTED as worded for "down"** | 215, MySQL 8.4.11 (same version as 181): `LOCK TABLES call_rates WRITE` → call went to the carrier after 0.93 s with `lookup_failed` "(3024 … maximum statement execution time exceeded)"; `usage_meter` locked → 0.69 s, fail open. A **hung** DB (container paused) left **both** the patched and the unpatched router without an answer for 12 s+: `get_db()` has no read timeout. That is pre-existing, the gate does not make it worse, and the call fails before the gate anyway; but "if the database is down the call proceeds" is not what happens. |
| C10 | `INTL_CREDIT_CAP` off by default | **CONFIRMED** | Code default `off`; 215 HTTP enforce with the cap unset: the company with money (20/5) produced 0 differences from the unpatched router. |
| C11 | 220 tests pass | **CONFIRMED** | 215, venv python 3.12.3 / pymysql 2.2.8, with `DIALPLAN_BASE_DIR` = fresh copy of 181's router (sha `38905f2a`), `METER_SOURCE_DIR` = fresh copy of 181's meter, `INTL_CREDIT_MYSQL` = a throwaway `mysql:8.4.11` container: **220 passed, 0 skipped** (9.45 s). Without MySQL: 209 passed, 11 skipped; without either: 207 passed, 13 skipped. |
| C12 | Byte-identical output in off/shadow across 33 numbers × 6 balances × 4 call types | **CONFIRMED, and extended** | Builder's golden tests pass. Independently over real HTTP on 215: 81 numbers × 8 companies × 4 call types = 2,592 requests per mode, patched vs unpatched router both started from 181's files against the same throwaway DB: off 2592/2592, shadow 2592/2592, unset 2592/2592, `nonsense` 2592/2592 identical. Control: in enforce the same sweep produced 279 differences, all `INSUFFICIENT_INTL_CREDIT`; shadow logged exactly 279 `intl_credit.would_refuse` events. Limitation: the throwaway DB holds only the 7 tables the gate and user lookup need; the router's other lookups failed open identically on both sides. |
| C13 | Apply then rollback restores the file byte-for-byte | **CONFIRMED** | 215: patched copy sha `aef76d3d…`; `--rollback` restored sha `38905f2a…`, `cmp` identical. Re-run on a patched file: "already applied", exit 0. Rollback after a foreign edit: REFUSED, exit 1. |
| C14 | Patcher refuses a different file version | **CONFIRMED** | 215: 181's own backups `…bak-caller-id-policy-20260924-071813` (sha `72184d9e…`) and `…bak-c12-room-operators…` (sha `f79eb73a…`) → REFUSING, exit 1. Live file with one added space → REFUSING, exit 1. `patch_admission.py` also refuses the intl-patched file (its own version gate), so the two cannot be stacked by accident. |
| C15 | Started over HTTP on 215 | **CONFIRMED** | Auditor started both routers on 127.0.0.1:19101/19102 (215) from 181's files; torn down afterwards (no listeners left). |
| C16 | Apply script dry run only reads 181 | **PLAUSIBLE** | Read line by line: in `--check` mode every host write goes through `run()` (echo only) and the load gate runs on 215. Not executed by the auditor (permission refused). |
| C17 | Restart pauses new call setups ~3 s | **CONFIRMED as conservative** | 181 journal, 24 Sep: `Stopping` 07:18:45.725 → `listening on 127.0.0.1:9000` 07:18:45.881, about 0.16 s. Port 9000 serves the dialplan only; directory and configuration are on 9001/9002 (181 `xml_curl.conf.xml`), so registrations are untouched. The router has been restarted 22 times since 20 Sep. Calls already connected do not query the router again unless they transfer; a transfer or new call inside that ~0.2 s window can fail. 1 call was up on 181 at 14:08. |

---

## Must-fix before enforce (numbered)

**M1. Junk characters bypass the rule — and it has already happened for real.**
The meter's `normalise()` (copied as `meter_normalise`) returns None for anything that is not
`^\+?[\d\s\-().]+$`, and None means INTERNAL (free, never refused). The router still sends that string to
the carrier. 215 HTTP, enforce, company at $0:

| Dialled | Gate | Sent to carrier |
|---|---|---|
| `\919819279863` | INTERNAL, allowed | `77701\919819279863` |
| `919819279863#` | INTERNAL, allowed | `77701919819279863#` |
| `+91 98192 79863;` | INTERNAL, allowed | `7770191 98192 79863;` |
| `+447700900123` (control) | refused | none |

181 evidence that the carrier connects the first form: tenant `mcm_1789459816142` ("Unified Teesting 6"),
`call_history.id` 2, 15 Sep 10:48, `destination_number` `\919819279863`, direction Outbound, billsec 7,
hangup NORMAL_CLEARING, cost 0.000. The live meter classified it INTERNAL, so it was never charged either.
Fix belongs in both the gate and the meter: decide on the digits the carrier will actually dial, or treat
any 8+ digit destination that fails the pattern as billable/refusable in enforce.

**M2. Forwarded calls cost money but are never refused.**
DID forwarding to a phone (`build_inbound_dialplan`, route PHONE, live file line ~6887) and a person's
PSTN device leg (line ~3254) build carrier legs without passing the gate (the patcher even asserts
`build_inbound_dialplan` is untouched). The meter does charge them: 181 `usage_meter` holds **169 answered
legs with `forward_type=PHONE` metered INTERNATIONAL** (India: 94 in `mcm_1785312032037`, 29 in
`mcm_1785851118409`, 27 in `mcm_1787400463485`, …). After enforce, a company at $0 with a number forwarded
abroad keeps running up international charges. The builder disclosed "forwarding not covered"; this
measures that it is a live money path, not a corner. Owner decision needed: cover it, or accept it in writing.

**M3. The web phone does not tell the user to top up.**
`src/components/dialpad/session-status.ts` line 45 maps 403 to "Not allowed — This destination is barred
for your account." The mapped code wins, so the reason phrase is never shown. Checked on the **served**
bundle: `https://unified.mycountrymobile.com/assets/transcript-info-Ct25D3Jt.js` (135,703 bytes, fetched
from 215) contains "This destination is barred for your account" (1) and "They are on another call"
(control, 1), and no "Insufficient international credit" or "top up" (0). A user will read that as a
permission block and call support, not add credit. Needs a frontend change by its owner before enforce.
Not needed for shadow.

**M4. Short and 10-digit international numbers read as internal or domestic (PLAUSIBLE hole).**
`meter_normalise` drops anything of 7 digits or fewer and puts a `1` in front of any 10-digit number.
Real E.164 numbers of those lengths exist. 215 HTTP, enforce, $0: `+6834001` (Niue) and `+6901234`
(Tokelau) → INTERNAL, carrier gets `777016834001`; `+3545551234` (Iceland), `+9607771234` (Maldives),
`+5926001234` (Guyana), `+6797001234` (Fiji) → read as US/DOMESTIC, carrier gets `77701354…` etc.
Whether the carrier then dials those countries is not proven. Indirect evidence it might: on 181, all 14
dials of "+" plus 10 digits (NANP numbers missing their leading 1, e.g. `+8591964633`) failed to connect,
so the carrier does not appear to read 10 bare digits as North American. Confirm with the carrier, not by
calling strangers. Shared with the meter (never billed if so).

**M5. Deployer: close the overwrite race and the pending-edit trap.** (Also wanted before shadow.)
`apply-intl-credit.sh` copies the live router at step 2 and renames the patched file over it at step 5,
several ssh round trips later, without re-checking the live sha. A hand-patch landing in between is
silently overwritten. Add `[ "$(sha256sum $DP)" = "$SHA_BEFORE" ]` on the host immediately before the `mv`.
Also assert, before the restart, that no `/opt/fs-xml-api-1.2.5/*.py` is newer than the running process:
the restart would otherwise also activate somebody else's un-restarted edit to a sibling module (the sha
gate covers `dialplan_service.py` only). Today no sibling is newer (checked 14:30).

**M6. Test-call plan must be tightened before anyone runs it.**
- "a UK mobile, +44 7…" and "a US number" are unnamed. Call 2 connects and call 3 connects: both must be
  **phones the team owns**, written into the plan, or the test rings a stranger.
- "a company with credit" for call 2 must be a named team company, not a customer.
- Zeroing `credits`/`amount` is a live write to financial fields. It needs the owner's explicit yes, the
  before-values recorded, and a check afterwards that nothing (charger, top-up) changed them in between.
- Pick a company with auto-recharge **off**. On 181, two companies have `auto_recharge_setting`
  `"enabled": true` (refill 0, threshold 0): "Unified Teesting 6" and "420 Pvt Ltd 1e225" — the first is
  the obvious test company. Zeroing its balance may fire the Stripe auto-recharge path in default-api.
- The emergency rule is right ("never dial one"). Keep it.
- `tcpdump -i any port 5060` on 181 captures every customer's signalling; filter on the test number.

## Should-fix (not blocking shadow)

1. The post-restart probe (`curl … -d Caller-Context=default`) proves only that port 9000 answers: the
   router returns HTTP 200 with a "not found" body for that request. Add one real lookup (a team user
   dialling a domestic number) and check the body.
2. Rollback: line 86 prints "router is byte-identical to before the install" in a **dry run** without
   checking, and on a real rollback a mismatch prints nothing and still exits 0. Make it fail loudly.
3. A refused **transfer** hangs up the customer being transferred, with no message (same as the existing
   transfer refusals). The owner should know that is the behaviour.
4. At $0 every outbound call (domestic too) pays the plan and rate read. The rate read is a full scan:
   181 `EXPLAIN ANALYZE` = 127 ms over 288,679 rows (no index led by `ratecard_uuid`). 215 burst, 200
   distinct numbers at 50 concurrent: p50 266 → 438 ms, p99 302 → 620 ms (unpatched → patched). Under
   heavy load the 800 ms limit trips and the check fails open. An index on `call_rates(ratecard_uuid,
   dialprefix)` would remove this; not required for shadow.
5. Pre-existing, separate: `/opt/fs-xml-api-1.2.5/.env` is mode 644 (world-readable) and holds the DB DSN.
   The deployer's backups of it are made 600, which is right.
6. Out of scope, noted for the meter/charger audit: 14 `usage_meter` rows on 181 are INTERNAL where the
   live meter now classifies the same call INTERNATIONAL or DOMESTIC (e.g. `919324867392`, `917203849278`).

## Task 5 — who would be blocked right now if enforce were on

181, read-only, 14:1x UTC: `ifnull(credits,0)+ifnull(amount,0) <= 0` → **4 companies**. Control: the
same test with `> 0` → 80; total 84 (73 not deleted). No live company is below $5; no company has
negative or NULL credits or amount.

| Company | Trial | Plan / status | Deleted | Active users | Note |
|---|---|---|---|---|---|
| Na (`08d948be…`) | Y | Starter, EXPIRED 28 Jul | 8 Sep | 0 | gmail sign-up trial |
| **BA Luxury Homes** (`ce78edc1…`) | **N** | Starter, EXPIRED 27 Aug | 8 Sep | 0 | **Paid, not a trial, yahoo.com address: looks like a real former customer, not a test.** Deleted and no active users, so it cannot place calls. |
| infunny (`b662df7e…`) | Y | Starter, EXPIRED 29 Jul | 8 Sep | 0 | yahoo.com.mx sign-up trial |
| Testers4 (`8de5f3b3…`) | Y | Starter, EXPIRED 30 Aug | 8 Sep | 0 | test |

All four are deleted with zero active users. Nobody who can dial today would be blocked.

## Answers to the specific audit questions

- **Emergency and short numbers, every format:** never refused (C6). Note `911#`, `*911`, `+1 911` are
  sent to the carrier as `77701911#` etc. by the existing router, patched or not — unchanged behaviour.
- **00 / + / 011 / national lookalikes:** `00…`, `+…`, `011…`, spaces, dashes, brackets all refused
  correctly at $0. `9011…` and `90044…` are refused but priced as Turkey (prefix 90), so the logged rate
  is wrong; the carrier receives `777019011…`. UK national `07700900123` → UNRATED, allowed; carrier gets
  `7770107700900123` (unlikely to connect).
- **Credits < 0, wallet > 0:** allowed while the sum is above 0 (−4 + 5), refused at −4 + 2. Both NULL:
  refused (read as 0).
- **DB timing out mid setup:** see C9.
- **Burst:** see should-fix 4. Companies with money pay one cached read: no measurable change (p50 225 vs
  215 ms).
- **Forwarded calls:** not covered, and they are charged — M2.
- **Campaign/dialler:** engine legs never refused; `build_campaign_dialplan` untouched; agent-dialled
  preview calls (default context with `X-CampaignUuid`) are refused at $0, as documented and as the meter
  prices them.
- **Pool exhausted:** refused; 1 minute left: allowed.
- **Router vs live meter on real numbers:** 0 mismatches in 15,944 calls; but see M1 and M4 for what both miss.
- **181 changed since the builder?** No. Same sha, size, mtime and process at 14:30 UTC; no
  `admission.py`, no `.intl-credit-installed`, 0 `INTL_CREDIT` lines in `.env` (control: `MYSQL_DSN` = 1),
  0 `intl_credit` journal lines today (control: 798 "dialplan lookup" lines).

## Board state

The builder's row (branch `build/intl-credit-block-20260924` in this repo, commit `7c5f4481`) says TESTED.
Auditor's state: **OPEN** for enforce (M1–M4, M6). The shadow install is ready once M5 is fixed and the
owner approves; that is a deploy decision, not a CONFIRMED.

## Reproduce

Scripts: `docs/intl-credit-audit-20260924/` (set `SCRATCH` to a work dir). `q181.sh` runs read-only SQL
on 181; `load_db.py` builds the throwaway DB (synthetic companies only, real rate card);
`start_router.sh` starts plain/patched routers on 215; `http_sweep.py`, `burst.py`, `locktest.py`,
`compare_real.py` are the checks above. No customer call data is committed.
