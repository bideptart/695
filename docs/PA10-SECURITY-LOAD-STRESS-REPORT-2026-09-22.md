# PA-10 — security, load and stress

**22 September 2026.** Lane PA-10 of the platform-account build. Covers pack
section 12 (12.1 security, 12.2 load, 12.3 stress, 12.4 order).

**Status: TESTED.** Not CONFIRMED, not MERGED, not DEPLOYED. An auditor writes
CONFIRMED, not the builder, and nothing in this lane has been deployed anywhere.

**Where everything ran.** Built and driven on **134.119.214.215 ("215")**,
against a throwaway `mysql:8.0` container `pa-test-pa10-mysql` on
`127.0.0.1:33621`, removed afterwards. Three sections **read** 104.194.8.181
and only read it: S5 connect-scans its public ports, S6/181 lists `.env` backup
file names and permission bits, and the 12.2 baseline reads pm2 counters and
log file sizes. **Nothing wrote to 181, load-tested 181, or placed a call.**
Never `ucaas-mysql`, never `c12-rehearsal`.

**Run it:**

```bash
bash tests/platform/run-all.sh            # everything, one verdict
bash tests/platform/run-all.sh s1 s7      # named sections only
bash tests/platform/run-all.sh --list     # the section names
```

Every line of evidence names the host it came from. Every claim carries its
control in the same output.

---

## What was and was not available on 215

Checked with `which`, not assumed. Where a tool the pack names is missing, the
substitute is stated and the gap is reported rather than papered over.

| Tool the pack implies | On 215 | What was used instead |
|---|---|---|
| `nmap` | absent | `nc -z -w3` connect scan, plus `curl` per open port |
| `gitleaks` | absent | a regex scanner with an allow list, over full git history, with a planted-secret control |
| `k6` / `ab` | absent | `curl` in parallel, and the repos' own benchmark scripts |
| `pip-audit` / `safety` | absent | dependency **inventory** only for the Python repos — not a scan |
| `go` / `govulncheck` | absent | the two Go services could not be scanned at all |
| `trivy` / `grype` | absent | no container image scan |
| a browser | absent | static bundle measurement only — no p95 of anything |

---

## 12.1 Security

| # | Requirement | Method | Result | Its control | Host |
|---|---|---|---|---|---|
| **S1** | Tenant isolation | Scripted attack per resource family from a grant scoped to company A against company B's ids, over real HTTP | **PASS, 16/16.** wallet, support 360, call trace, recording access-check and invoice write-off each **403 `TARGET_OUT_OF_SCOPE`**, each with an audit row | The same request from an unscoped holder of the same role: **200/201 on all five**. Plus a permission nobody exercised has no audit rows | 215, `pa-test-pa10-mysql` |
| **S2** | Platform / customer separation | All **200 documented operations** in `docs/openapi.yaml` × six unusable tokens: none, customer-shaped, platform-claims-customer-key, expired, wrong `aud`, `alg:none` | **PASS. 1,200 of 1,200 answered 401** | A real `platform_owner` is **not 401 on 199 of them**; an invented route is **404**; the five public routes are the five named and no sixth | 215 |
| **S2 (gate)** | The default-api admin gate's own suite | `tests/platformGate/gate.test.ts`, run unmodified | **PASS, 17/17** | The suite carries its own. **It proves nothing about the default-api running on 181, which has never had this patch** | 215 |
| **S3** | Every admin route declares a permission key | `scripts/proof-undeclared-route.ts`; the gate's `bootCheck.test.ts` | **PASS.** The service refuses: *"GET /undeclared/thing … declares no permission key"*. Gate boot check **6/6** | The same service with its real module set boots and answers `/health` **200** | 215 |
| **S4** | Token separation | Five token shapes against a live route; three boot attempts with bad secrets | **PASS, 8/8.** Customer-signed → `401 TOKEN_SIGNATURE_INVALID` (**the signature, not a lookup**). Expired → `401 TOKEN_EXPIRED`. Boot refuses when the two secrets are equal, when `ADMIN_JWT_SECRET` is 8 characters, and when it is unset | A genuine `ADMIN_JWT_SECRET` token gets **200** | 215 |
| **S5** | No service answers without credentials | Connect scan of 181's public address from 215, then one unauthenticated request per open port | **FAIL — see F9, F10, F13.** An iptables chain `MCM-APP-PORTS` drops 3000–3022, 5555, 9004, 9006, 9012, 3306 and 27017 from everywhere except loopback, the host, 172.16/12 and a per-IP 3306 list. **Ten other externally-bound ports are not on that list**, and **three of them answer an unauthenticated HTTP request**: 6789, 7880, 45334. (80 and 443 also answer and are not scored — that is nginx doing its job) | **redis on 6389 answers `-NOAUTH Authentication required.`** — so the probe does detect a service that demands a credential. 3031–3035 refuse, so it tells open from closed | scanned **from** 215, **at** 181 |
| **S6** | No secret in the repository or a `.bak` file | Regex scanner over **every blob in every commit** of six repositories; separate read-only inventory of `.env.bak*` on 181 | **FAIL — see F3 and F11.** **8,185 blobs read** (415 + 52 + 23 + 514 + 489 + 6,692). **Two live-shaped credentials are committed.** On 181, **43 of 73 `.env` backups are world-readable** | **All seven planted shapes were found**, in a scratch clone, **including after the file was deleted in a later commit**. Contents of `.env.bak` files were never opened, and matched text is truncated before printing | 215; inventory at 181 |
| **S7** | Recording access control and audit | The repo's compliance suite, plus an end-to-end HTTP attack and control | **PASS 9/9 on access control, one defect in the audit — see F1.** Cross-tenant → **403 + audit row**. Owner-mismatch → **403 `CROSS_TENANT`**. Own-tenant → **200 `ALLOWED_OWN_TENANT`**, recorded as a read. Hash chain intact | An all-scope caller reaching its own tenant is 200; `recording.export`, never called, has **zero** rows | 215 |
| **S8** | Penetration test by someone who did not build it | — | **NOT DONE. Out of this lane by definition** | — | — |
| **S9** | Dependency and container scan | `npm audit --json` on three trees | **PASS on npm: 0 critical, 0 high, 0 of anything, in all three** | A throwaway project pinned to `lodash@4.17.15` and `minimist@0.0.8` **reports 2** — so the scanner is not merely silent | 215 |
| **S10** | Emergency calling is never blocked | dialplan-router's own suite, plus a generated state matrix | **PASS.** 95 tests, **45 emergency-specific**. The admission decision allows emergency in **all 128** combinations of status × plan × rates answer × reachability × internal, and in every `ADMISSION_MODE` | The same 128 combinations **without** the emergency flag refuse **74** — 48 suspended, 8 restricted, 18 wallet/cap/country | 215 |

---

## 12.2 Load

| # | Scenario | Method | Result | Its control | Host |
|---|---|---|---|---|---|
| **L1** | Reporting fan-out across 83 tenant databases | The repo's `pa8-l1-load.test.ts`, **plus an independent sampler reading `Threads_connected` on the server every 250 ms** | **PASS.** 3/3 assertions. **Peak 8 connections measured on the server**, idle baseline 4, ceiling 20. 8.4 s | The sampler saw the rise (4 → 8), so the peak is a measurement and not an empty query | 215 |
| **L2** | CDR ingest at 10× | metering's `tools/benchmark.py ingest 1000` | **PASS.** 2,000 leg files in **27.39 s, 73.0 files/s**; 1,000 calls, 1,000 attributions, no doubles. ~0.5 % of each 10-second tick at 10× volume | Agrees with `BENCHMARKS.md` (26.08 s, 76.7/s) within 5 % | 215, `pa-test-pa10-metering` |
| **L3** | Meter over a full month | `tools/benchmark.py meter 51000` | **PASS.** 51,000 calls, 26 batches, **78.1 s total, slowest batch 3.56 s** — 5.9 % of the 60-second window | Agrees with `BENCHMARKS.md` (75.3 s, 3.65 s). Watermark survival is proved by `test_the_watermark_resumes_rather_than_restarting`, which passed | 215 |
| **L4** | Invoice run for all companies | 100 synthetic companies + 12,000 usage rows seeded, run timed, then run again | **PASS on timing and on repeat; one defect — see F2.** 102 companies, **101 built, 1 skipped, 0 failed, 0.76 s**. The repeat added nothing | Counted **before** the run: 2 → 103, so 101 were genuinely new. An earlier version counted only afterwards, found 2, and passed while the run had in fact failed 102 times out of 102 | 215 |
| **L5** | Console under all 83 companies | `vite build --mode unified`, then measured | **Builds. First load 694,341 B gzipped** (entry JS 648,254 + CSS 46,087). One **8,716,486 B raw** chunk, reached by dynamic import. 11/11 console suites pass. **See F12** | The search for a stated budget returns nothing, and the same search **does** find `chunkSizeWarningLimit: 2000` — so the zero is real | 215 |
| **L6** | Concurrent calls at the carrier cap | — | **NOT TESTABLE HERE.** Procedure written below | — | — |

### The baseline the pack demands first

Pack 12.2: *"Establish why those restarts happen before load testing, or the
results will not mean anything."* Read read-only from 181 on 22 September:

| Service | pm2 lifetime restarts | On 21 Sep (pack) | In a 180-second observation window |
|---|---|---|---|
| `campaign-api` | **266** | 264 | 0 |
| `default-api` | **183** | 173 | 0 |
| `tenant-api` | 19 | — | 0 |
| all 30 services | 543 | — | **0** |

`default-api-error-23.log` is **60,385,396 bytes**, up from the 58 MB the pack
recorded. Sizes only; no log content was read.

**What this actually says, and it corrects a reading of the pack.** Two samples
180 seconds apart is the only honest rate available from `pm2 jlist`:
`restart_time` is a lifetime count and `pm_uptime` is the last restart, so
dividing one by the other is arithmetic that looks like a rate and is not. On
those numbers, **the restart storm has stopped** — `default-api` restarted
about **10 times in 24 hours**, not 173, and `campaign-api` about **2**. The
error log is still growing. The pack's precondition is **partly** met: the
services are steady today, and nobody has yet explained the 543 restarts or the
60 MB of errors. This lane load-tested 215 regardless, as 12.4 requires.

---

## 12.3 Stress and failure

| # | Scenario | Method | Result | Its control | Host |
|---|---|---|---|---|---|
| **F1** | Kill default-api mid-invoice-run | `tests/integration/pa7-run-resume.test.ts` — a real child process killed part-way | **PASS.** No partial invoice, no duplicate, the run resumes | In the suite | 215 |
| **F2** | Kill the meter mid-batch | metering's `tests/test_robustness.py` | **PASS, 7/7, 0 skipped** — SIGKILL and SIGTERM. No duplicate row, no missing row | The test asserts the process was still running when signalled and had written fewer than all rows, so a run that finished early fails rather than passes | 215 |
| **F4** | MySQL connection exhaustion | `max_connections` dropped to 10, nine connections held open, 40 concurrent requests | **PASS.** 6 × 200, **34 × 500, 0 hung**. Recovered to 200 once the squeeze lifted | Healthy 200 before the squeeze, healthy 200 after | 215 |
| **F4 (switch half)** | *"Calls still connect; the console degrades, the switch does not"* | — | **NOT TESTABLE HERE.** The switch path (FreeSWITCH → dialplan router → call-manager-api) shares nothing with platform-api but the MySQL server — a structural argument, **not a measurement** | — | — |
| **F6** | Redis lost → entitlement fails closed | Checked whether platform-api uses Redis at all, then paused the database mid-request | **PASS.** **platform-api has no Redis dependency** — 0 source references, 0 packages — so there is nothing to lose. With its real store paused: 4 × 500, 1 × no answer, **0 allowed** | The identical request is **200** once the container is unpaused | 215 |
| **F3** | Carrier unreachable | — | **NOT TESTABLE HERE** | — | — |
| **F5** | Disk fills on 181 | — | **NOT TESTABLE HERE.** Written drill only | — | — |
| **F7** | Restore drill | — | **NOT TESTABLE HERE.** Written drill only | — | — |
| **F8** | Rollback drill | — | **NOT TESTABLE HERE.** Nothing has been deployed to roll back | — | — |

---

## Findings, worst first

Each names the exact file or route. Severity is this lane's judgement, offered
for the auditor and the owner to move.

### HIGH

**PA10-F3 — a managed-database password is committed to git, and pushed.**
`backend-patches/switch-live/opt/fs-directory-manager/config.yaml:7` holds a
`mongodb+srv://doadmin:<password>@db-mdb-sfo3-13875-….mongo.ondigitalocean.com/…`
URL — the administrator account of a **DigitalOcean managed MongoDB cluster**.
The value is deliberately not repeated here or in any harness output.

**How far it has spread.** It entered at commit `56f20745`, *"Bring the
server-only switch code under version control"*, and that commit is now
reachable from **563 branches, 234 of them on remotes** — both GitHub remotes,
`bideptart/mycountrymobile-web` and `bideptart/Unified`. Rewriting history
across 563 branches is not a realistic remedy. **Rotating the credential is.**

**How exposed it is, measured rather than assumed.** An unauthenticated request
to the GitHub API for both repositories returns `Not Found`, which for GitHub
means private or absent. **Control:** the same request for `torvalds/linux`
returns `public`, so the probe does distinguish the two. So the exposure is to
**everyone who can read those repositories**, not to the open internet — which
lowers the urgency but not the requirement.

**This is a live exposure and is flagged to the owner in the same session it
was found.** In order: rotate the `doadmin` credential on that cluster, update
whatever reads it, then decide separately what to do about the history. The
credential being rotated is what matters; the commit being tidy is not.

One thing to settle alongside it: the handover pack states *"No
managed/external database exists"*. This file says otherwise. Either the pack
is wrong or this config is stale — and if it is stale, the credential still
needs rotating.

**PA10-F4 — 43 of 73 `.env` backups on 181 are readable by every user on the
box.** Mode `-rw-r--r--`, under `/var/www/prod` and `/opt`, spread over
fifteen services: 16 under `default-api`, 6 under `fs-xml-api-1.2.5`, 4 under
`fs-configuration-manager`, and the rest across `call-manager-api`,
`esl-manager`, `fs-directory-manager`, `tenant-api`, `chat-api`, `video-api`,
`socket-api`, `socket-presence-api`, `contact-api`, `campaign-api`,
`odoo-connector` and `composio-connector`. Among them are `default-api`'s
DIDWW carrier-key backups (`.env.bak.didww-20260829-*`, `.env.bak.didkey-*`),
its master-OTP, IP-allowlist and captcha backups, and the LiveKit and SIP
families under `/opt/fs-xml-api-1.2.5`. **Any account on that box can read
them.**

**Two files are NOT in that group, and the report says so rather than leaving
a stronger claim standing.** `/var/www/prod/default-api/.env.bak-jwt-20260920-074557`
— the one written the day `JWT_SECRET` was rotated — and
`/var/www/prod/notification-api/.env.bak-sendgrid-20260918132021` are both
`-rw-------`. An earlier draft of this report listed both as world-readable;
they are not, and `stat` on 181 is the evidence.

This lane did not open any of the 73 — names and permission bits only, on
purpose. Fix: `chmod 600` the 43, then, separately, have a named person
compare a **hash, never the value**, of the JWT backup against the current
secret, because a 0600 file still undoes a rotation if it holds the old key.
Full inventory: run section `s6-181` and read `tests/platform/evidence/`.

### MEDIUM

**PA10-F9 — livekit's metrics endpoint on 181 answers anyone.**
`http://104.194.8.181:6789/` returns **HTTP 200 and ~100 KB** of Prometheus
telemetry with no credential, from 215. `:7880` answers `200 OK`. Neither port
is in the `MCM-APP-PORTS` drop list. Fix: add 6060, 6789, 7880, 7881 to that
list, or bind them to loopback.

**PA10-F10 — `fs-configuration-manager` binds an ephemeral port, so the
firewall can never cover it.** `ss -lntp` on 181 shows it on `*:45334`, and it
answered `404 page not found` unauthenticated from 215. `MCM-APP-PORTS` blocks
a **fixed list** of ports; a port chosen from the ephemeral range changes on
every restart and can never be on a fixed list. Fix: give it a fixed port and
bind it to `127.0.0.1`.

**PA10-F1 — the audit table says "allowed" for a request that was refused.**
`src/middleware/gate.ts` writes the **gate's** decision. When the gate allows a
caller and the **handler** then refuses — which is exactly what
`POST /api/platform/v1/compliance/recordings/access-check` does for a recording
owned by another company (`src/modules/compliance/recording-access.ts:62-64`) —
`admin_action_audit` records `outcome='allowed'`, `reason='ALLOWED'` and
`status_code=403`. An investigator querying `WHERE outcome='refused'` **misses
every cross-tenant recording attempt.** The correct record exists in
`recording_access_log`, which is not hash-chained and is not the table contract
3.4 names. Fix: let a handler-level refusal amend its audit row, or write a
second row. Reproduce: `bash tests/platform/run-all.sh s7`.

**PA10-F2 — the invoice run can bill a company twice for the same month.**
`src/modules/invoices/run.ts:84-102` makes the **run row** the idempotency
anchor — one run per `(period_start, period_end)`. Nothing consults the
`invoice` table for that company and period before building. Observed: a
company holding `INV-PROOF-2026-000001`, **issued**, for 2026-08 was given a
second **draft** invoice for the same period and the same 20,000,000 micros.
Re-running the *same* run is clean, which is the pack's L4 condition as
written; an invoice arriving by any other path is not protected. Fix: a
uniqueness check on `(company_uuid, period_start)` for non-void invoices.

**PA10-F11 — a Kamailio database password is committed to git.**
`backend-patches/switch-live/etc/kamailio/kamailio.cfg:144`, a `mysql://` URL
with its password. Lower than F3 only because the account is a switch-local
one, not a managed cloud database.

### LOW

**PA10-F8 — the repo's own proof fixture cannot run the invoice job.**
`scripts/proof-setup.ts` builds a `companies` table missing `licenses` and
`plan_duration`, and never creates `company_addons`, `did_numbers`, `billings`
or `payment_webhooks`. Against it the run fails **102 out of 102** with
`Unknown column 'c.licenses'`, then `Table … company_addons doesn't exist`,
then `Unknown column 'tax_percentage'`. `tests/integration/pa7-support.ts`
builds all of them. Two fixtures of the same tables disagree. This lane works
around it in `tests/platform/seed-l4.mjs`; the repo should reconcile them.

**PA10-F5 — seven permission keys exist that no route uses.** `did.view`,
`did.edit`, `did.import`, `did.release`, `number.order`, `number.assign`,
`number.release` — plus `call.view`, `sms.view`, `meeting.view` — are in
`packages/authz/src/permissions.ts` and are referenced by zero routes. Granting
one confers nothing, and withholding it protects nothing. The risk is an
operator believing an access decision was made.

**PA10-F6 — scoped staff cannot use the provisioning module at all.** No route
in `src/modules/provisioning/index.ts` declares a `target:`, so `decide()`
receives `target: null` and every company-scoped or organisation-scoped grant
is refused whichever company it asks about. It **fails closed**, which is the
right direction, but the module is unusable below `scope_kind='all'`.

**PA10-F7 — route existence is disclosed to unauthenticated callers.** A known
route answers 401 with no token; an unknown one answers 404. The pair
enumerates the route table. The OpenAPI document publishes the same list, so
this is informational today — and stops being informational the first time an
undocumented route is added.

**PA10-F12 — the console has no stated bundle budget, and one 8.7 MB chunk.**
Nothing in `/home/ucaas/wt-admin-portal-platform` states a size budget; the only
number is `vite.config.ts:18 chunkSizeWarningLimit: 2000`. The build emits an
**8,716,486 byte raw** chunk (a country/state/city dataset) behind a dynamic
import. First load is 694,341 B gzipped, which is reasonable. This harness
proposes 1,000,000 B gzipped first-load and vite's own 2,048,000 B per-chunk
line, so the next run has something to fail against.

**PA10-F14 — the L1 benchmark's own evidence names the wrong container.**
`tests/integration/pa8-l1-load.test.ts` **appends** a block to
`BENCHMARKS-PA8.md` on every run, and that block always says *"MySQL 8.0 in
container **pa-test-int** on 127.0.0.1:**33620**"* — a hardcoded string. Eight
blocks were appended during this lane's work, all of them measured against
`pa-test-pa10-mysql` on `127.0.0.1:33621`. The pack's own rule is *"name the
host every piece of evidence came from"*, and five tracker rows were once
thrown away for naming the wrong machine. The file has been restored to its
committed state; the label should read `PA_TEST_DB_PORT` and the real
container name. It should probably also stop appending to a tracked file.

### INFORMATIONAL

**PA10-F13 — `tenant-api` still listens on every interface; only the firewall
stops it.** `ss -lntp` on 181 confirms `*:3001`, and the marker
`MCM_TENANT_BIND_LOOPBACK_V1` is still absent — the reconciliation table's
**L003 remains open**. From 215 it now refuses, but that is
`MCM-APP-PORTS` dropping the packet, not the service being bound correctly.
Fourteen node services are in the same state. The patch at
`/root/patch_tenant_bind_loopback.py` is still unapplied.

**The vantage point matters.** Every S5 result was measured **from 215**, which
181's firewall treats specially. A port closed from here is not proof it is
closed from an arbitrary address, and 3306 answering here is 215's allow-list
entry. Treat S5's open list as a **floor**, never a ceiling. A scan from an
unrelated address is S8's job.

---

## What could not be tested here, and what each would take

| Not tested | What it would take |
|---|---|
| **S8 penetration test** | Someone who did not build this, against both hosts and both front ends, with a written report and a retest of every high and critical |
| **Python dependency vulnerabilities** | `pip-audit` or `safety`; neither is on 215. The dependency inventory is printed by section `s9` and could be run through one elsewhere |
| **Go dependency vulnerabilities** | A Go toolchain on 215, `call-manager-api` and `fs-xml-api` unpacked from the bundles in `/home/ucaas/pa3-delivery`, and credentials for the private Bitbucket module `main.go` imports |
| **Container image scan** | `trivy` or `grype`; the six containers that matter run on 181, which this lane may not scan |
| **L1's second half — no effect on call setup time** | A staging box carrying both the API and the switch. 215 has neither FreeSWITCH nor Kamailio |
| **L5's actual condition — p95 per screen** | A browser on 215 (there is none), the console served, 83 companies of data behind it, and a budget somebody has agreed |
| **L6 carrier cap** | See the procedure below |
| **F3 carrier unreachable, F5 disk fills** | A staging host with the same recording and CDR paths. Filling a disk on 181 is forbidden |
| **F7 restore drill** | The 21:30 UTC dumps in `/home/mysql` on 181 restored into a staging MySQL, and a named report reproducing the same figure. Quarterly, by the owner's developer |
| **F8 rollback drill** | A release actually deployed. Nothing from this programme has been |
| **Whether `.env.bak-jwt-20260920-074557` holds the pre-rotation secret** | A named person on 181 with the owner's say-so, **comparing a hash, never the value**. Reading it into any log would move the secret rather than settle the question |

### L6 — the observation procedure, since it cannot be a test here

The inbound cap is real: the `INBOUND-STAN` group is 5 channels (2 shared + 3
metered since 18 Sep) and has already produced 486-busy responses. Generating
calls to the cap means real carrier traffic, which this lane may not do.
Observe instead:

1. **Count, do not generate.** Over one full week, count SIP 486 responses on
   inbound legs, by hour, from the CDRs on 181 — read-only.
2. **Record the denominator.** Simultaneous inbound calls at each hour's peak,
   so a 486 count can be read against how close the cap was.
3. **Alert before the cap, not at it.** An alert at 4 of 5 concurrent inbound
   calls, to a named person.
4. **Put the number on a screen.** The cap and the current usage, so it is a
   figure somebody owns rather than something a customer discovers.
5. Only then, and only with the owner's approval and the carrier told in
   writing, consider a controlled test to the cap on the disposable company.

---

## The harness

```
tests/platform/
  run-all.sh                    every section, one verdict, --list for names
  lib/common.sh                 PASS/FAIL with the host on every line
  seed.mjs                      companies, scoped admins, and five bad tokens
  seed-l4.mjs                   100 companies and a month of usage
  s1-tenant-isolation.sh        S1
  s2-probe.py                   S2, every operation in openapi.yaml
  s3-s4-boot-and-tokens.sh      S3, S4, and the admin gate's own suites
  s5-port-scan-181.sh           S5, read-only against 181
  s6-secret-scan.py             S6, full git history, with a planted control
  s6-envbak-181.sh              S6, .env.bak names and modes on 181
  s7-recording-audit.sh         S7
  s9-dependency-scan.sh         S9
  s10-emergency-matrix.py       S10
  l1-l4-load.sh                 L1 and L4
  l5-console-bundle.sh          L5
  f-stress.sh                   F1, F2, F4, F6
  baseline-181.sh               the 12.2 precondition
  evidence/                     every log this produces (gitignored)
```

### What a clean run says today

One `bash tests/platform/run-all.sh`, 22 September, on 215:

```
  PASS  s1     PASS  s2     PASS  s3s4   FAIL  s5
  FAIL  s6     FAIL  s6-181 FAIL  s7     PASS  s9
  PASS  s10    FAIL  l1l4   FAIL  l5     PASS  f
  PASS  baseline
```

**Every one of those six failures is a finding below, not a broken script.**
The harness is built so a requirement that is not met makes its section red;
a section that prints a problem and still says PASS is worse than no section
at all. S5 did exactly that in its first version — it scored only its two
controls while listing three services that answer strangers — and it is scored
properly now.

**Four faults the controls caught before they became false results**, written
into the scripts so the next person does not repeat them:

1. A `GET` that carried a request body — every S1 check answered 400, attack
   **and** control.
2. A boot case meant to prove "no `ADMIN_JWT_SECRET`" that inherited the
   harness's own secret and started happily.
3. `POST /auth/logout` swept in alphabetical order, ending the session and
   turning the next 88 operations into 401s of my own making.
4. Counting invoices only **after** the run, finding 2, and passing — while the
   run had built nothing and failed 102 times out of 102.

Each is the pack's own rule about zeros doing its job: a result with no control
beside it is not a result.

---

## Commits

Branch `build/platform-account-20260921`, in the worktree
`/home/ucaas/wt-platform-account`. Nothing merged, nothing deployed.

| Commit | What |
|---|---|
| `867b65c3` | Harness skeleton, S1, S5 |
| `8f9fb384` | S2, S3, S4 |
| `4aa82bfe` | S6, S7, S9, S10, the 181 baseline |
| `28c48482` | L1, L4, L5, the stress drills, the runner |
| `34b6e3d3` | This report |
| `a08517b1` | S5 scored against its own requirement, and the F4 correction |

**No lane repository's source was edited by hand.** Two side effects are worth
stating rather than leaving for somebody to find:

1. Running the repos' **own** L1 benchmark **appends** to the tracked file
   `platform-api/BENCHMARKS-PA8.md` — eight blocks over this lane's work.
   `git checkout -- BENCHMARKS-PA8.md` has restored it, and
   `git status --porcelain` in that repo is now empty. See PA10-F14.
2. `wt-default-api-admin-gate/delivery/platform-admin-gate/security-platform-admin-gate-20260921-full.bundle`
   is modified in that worktree (4,355,071 → 6,569,825 bytes, mtime 12:11 on
   22 Sep). **This lane cannot attribute that to anything it ran**, and
   reverting it could destroy another lane's uncommitted work, so it has been
   **left alone and reported instead**. Lane PA-2 should say whether it is
   theirs.

The only other files written outside this worktree are
`platform-api/tests/.mysql-password` (gitignored, mode 600, exactly as that
repo's README instructs; `run-all.sh` deletes it afterwards) and the throwaway
containers' data. Both throwaway containers have been removed.
