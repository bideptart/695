# Switch enforcement — the whole deploy, in order

**Lane PA-3 and PA-3b. Status: TESTED. Nothing is merged and nothing is
deployed.** For the owner's developer to run **after the owner has approved**,
with the auditor watching. The builder runs none of it.

Everything was built and tested on **215** (`134.119.214.215`).

**The Go toolchain on 215 is not on `PATH`.** The 22 September audit could not
compile or run either Go bundle for that reason. It is at
`/usr/local/go/bin/go` (go1.23.12):

```
export PATH=/usr/local/go/bin:$PATH
cd <worktree> && go build ./... && go vet ./... && go test -race ./...
```

For `fs-xml-api` use `./internal/...`: `main.go` imports the private
`bitbucket.org/capanicus/monorepo`, which cannot be fetched from 215.
For the Python suite: `cd /home/ucaas/UCAAS/mcm-repos/dialplan-router &&
.venv/bin/python -m pytest tests -q`. The target for **dialplan-router (component
B, below)** is now **104.131.68.96** (hostname `Unified-Backend`, ssh alias
`mcm-backend-new`) — the runtime host moved on 25 September 2026. **181**
(`104.194.8.181`, hostname `reliablesite`, ssh alias `mcm-api-new`) is the OLD
host for this component; do not contact it for dialplan-router work. See
`dialplan-router/PROVENANCE.md` for the measured proof of the move.
Incidentally observed, not verified as part of this lane: `pm2 list` on
104.131.68.96 also shows a `call-manager-api` process (component A) with the
same ~2-day uptime, suggesting the whole backend moved together on 25 Sep —
but this lane did not check its file, its migrations, or component C, and
that check belongs to whoever owns those components.

---

## The three components, and which one actually matters

| # | Component | Repo / branch | Runs on 181 today? |
|---|---|---|---|
| A | **call-manager-api** — the decision: emergency, service state, wallet | `call-manager-api` · `build/service-state-enforcement-20260921` | **No, moved.** Seen on 104.131.68.96 (`/opt/call-manager-api/`, pm2); not independently confirmed by this lane |
| B | **dialplan-router** — the Python router FreeSWITCH actually calls | `dialplan-router` · `main` | **No, moved 25 Sep 2026.** Now `/opt/fs-xml-api-1.2.5/dialplan_service.py`, port 9000, on **104.131.68.96** (`mcm-backend-new`), launched by pm2. 181 is retired for this component — see PROVENANCE.md |
| C | **fs-xml-api (Go)** — the repository of the same name | `fs-xml-api` · `build/service-state-enforcement-20260921` | **No.** Not installed, not running (not re-checked on the new host by this lane) |

**Read that table before planning anything.** The Go `fs-xml-api` repository is
not the dialplan router that is running; the Python file in component B is.
Installing C is a separate decision and must not be taken without deciding what
happens to B, because two routers cannot both own port 9000.

Component B is the one that changes what a handset call does. Component A is
the one that changes what a campaign call does.

---

## Deploy order

Each step is reversible on its own. The order is not optional.

| # | Step | Where it lives | Reversal |
|---|---|---|---|
| 0 | **Set `ADMISSION_MODE=shadow`** in `/opt/call-manager-api/.env` **before** step 3 | one line in a `.env` | remove the line — but then step 3 defaults to shadow anyway |
| 1 | `companies.service_status` column | `call-manager-api/migrations/20260921_02_*.up.sql` | its `.down.sql` |
| 2 | `emergency_numbers` table and seed | `call-manager-api/migrations/20260921_01_*.up.sql` | its `.down.sql` |
| 3 | **call-manager-api** binary, in SHADOW mode | build on 215, back up, copy, `systemctl restart call-manager-api` | `ADMISSION_MODE=off` and restart, then restore the backup |
| 4 | **dialplan-router** patch, in SHADOW mode | `dialplan-router/apply-admission.sh mcm-backend-new` (moved from `mcm-api-new`/181 on 25 Sep — see PROVENANCE.md) | `ADMISSION_MODE=off`, then the `.bak-admission-*` file |
| 5 | Lua prompt map | `fs-xml-api/delivery/lua/` | restore the `.bak-pa3-*` file |
| 6 | fs-xml-api (Go) | **only if somebody has decided it replaces the Python router** | restore the backup |

**The 22 September audit was right about step 3 and it has been fixed.** As
written the first time, step 3 installed a binary that refused unconditionally,
in front of every consumer of `/v1/rates` at once — including `esl-manager`,
the busiest consumer and the only outbound path the agent dialler uses — with
"restore the old binary" as the only reversal. `ACCOUNT_SUSPENDED`,
`ACCOUNT_RESTRICTED` and `INSUFFICIENT_BALANCE` did not exist on this platform
before this work, so that was three brand-new refusals turned on for everybody
in one binary swap. `call-manager-api` now has the same `ADMISSION_MODE` flag
the router has, and defaults to `shadow` when the variable is unset, so a
forgotten `.env` line is safe rather than dangerous.

Why this order:

- 1 before 3, because the binary reads the column. Applied the other way round
  every company simply reads as ACTIVE and nothing is refused — that is the
  safe direction, but it means the feature is quietly off.
- 2 before 3 and 4 for the same reason. Applied late, both services use their
  built-in emergency list and emergency calls still work.
- 3 before 4, because the router asks the rates service for the wallet
  decision. If 4 landed first the router would log
  `admission.rates_unreachable` and let ordinary calls through, which is the
  designed failure and is exactly today's behaviour.
- 5 whenever. The Lua only chooses which message plays on a refusal.

---

## Which way every check fails, across all three components

| Check | Direction | Why |
|---|---|---|
| Emergency list unreadable (missing table, DB down, cold start) | **OPEN** — built-in list, warned once | A database outage must never stop somebody reaching emergency services |
| Emergency match | Allow, never rated, never counted | Contract 3.6 |
| `companies.service_status` column absent | ACTIVE, logged once | So the migration and the binaries can land in either order |
| Rates service unreachable (router → 9004) | **OPEN** for ordinary calls, logged and counted | One API blip must not take all calling down. The platform checks nothing today, so this is no worse than the present state |
| Service status, read from the companies row | **CLOSED** | The one direction fail-open must not open: a suspended company stays refused even while the rates service is down |
| SUSPENDED / CANCELLED, outbound | **CLOSED** — `ACCOUNT_SUSPENDED` | Contract 3.6 |
| RESTRICTED + chargeable | **CLOSED** — `ACCOUNT_RESTRICTED` | Contract 3.6 |
| Wallet, chargeable only | **CLOSED** — `INSUFFICIENT_BALANCE` | Contract 3.6 |
| Internal extension-to-extension call | Never refused for money. RESTRICTED and SUSPENDED do not touch it | It costs nothing and leaves no carrier. The pack only requires chargeable outbound to be refused |
| Internal call, CANCELLED company | **CLOSED** | Cancelled is the end of the service. Emergency still goes |
| `NO_RATE` / `IN_ACTIVE_DESTINATION` | **CLOSED**, unchanged | Existing behaviour, untouched |
| Emergency with no gateway | Refuse with `EMERGENCY_UNROUTABLE`, CRIT log, alert hook | A silent `NO_ROUTE_DESTINATION` makes an emergency call look like a wrong number |

**One source of truth for the wallet: `call-manager-api`.** Its response carries
`"admission": "checked"`. The Go `fs-xml-api` stands its own `LOW_BALANCE` check
down when it sees that and keeps it when it does not, so deploy order cannot
open a hole. The Python router never had a wallet check and does not add one; it
asks. `esl-manager` still makes its own — see `OUTSTANDING.md` §1.

---

## Shadow, then enforce

`ADMISSION_MODE` lives in **three** places and all three default to **shadow**
when unset:

| Service | File | What the flag governs |
|---|---|---|
| `call-manager-api` | `/opt/call-manager-api/.env` | whether `/v1/rates` returns a refusal or an allow carrying `would_refuse` |
| `dialplan-router` | `/opt/fs-xml-api-1.2.5/.env` | whether the Python router refuses an ordinary outbound call |
| `fs-xml-api` (Go, not installed) | its own `.env` | whether it acts on the three service-state refusals |

Set them together. `call-manager-api` in `enforce` with the router in `shadow`
still refuses, because the refusal is decided upstream — the router only sees
an allow or a refusal, and in shadow it lets the refusal through as an allow
and logs it. The safe combination while reading logs is **all three in
shadow**.

| Mode | What it does |
|---|---|
| `off` | Decides nothing and logs nothing. Byte-identical to the unpatched router for every non-emergency call; a golden test proves it over a fixture set of 17 requests |
| `shadow` | Decides, logs `admission.would_refuse` with the company, reason and destination class, and **allows the call**. Also byte-identical output |
| `enforce` | Refuses |

Anything unrecognised — an empty value, a typo like `enfroce`, `true`, `1` —
reads as **shadow** in all three services, never as enforce. A mistake in a
`.env` file must not start refusing calls. There is a test for that in each.

The emergency branch is **not** behind the flag, in any mode. Emergency-first is
a correctness fix, not a policy to trial.

### The procedure

1. Install at step 4 in **shadow**. The apply script sets it if nobody has.
2. **Make the control call first**: an ordinary outside number from a handset.
   It must connect via `sofia/external-carrier` exactly as before. If ordinary
   calling breaks, roll back immediately and stop.
3. Leave it for a week. Then read what BOTH services would have done:
   ```
   journalctl -u call-manager-api -u fs-xml-api --since '7 days ago' --no-pager \
     | grep admission.would_refuse \
     | python3 -c "import sys,json,collections;
   c=collections.Counter();
   [c.update([json.loads(l[l.index('{'):])['reason']]) for l in sys.stdin if '{' in l];
   print(c)"
   ```
4. Take that count to the owner **before** enforcing. A number nobody expected
   is the point of the week: it means either a company is wrongly marked, or a
   real refusal is about to start happening to a paying customer.
5. Enforce one company at a time if the owner wants that; the status is per
   company, so leaving `ADMISSION_MODE=enforce` on with every company ACTIVE
   changes nothing until somebody sets a status.

---

## Rollback

In reverse: 6, 5, 4, 3, then 2 and 1 only if the tables are genuinely unwanted.

The fastest full stop is `ADMISSION_MODE=off` plus restarting the old
`call-manager-api` binary. That returns every decision to today's behaviour
without moving a file, except the emergency branch, which stays — and should.

---

## 6. The proof, with its control (pack W2.2 and S10)

Run on the disposable company **"Unified Testing 345"**
(`f19350a4-b7e9-4b30-a697-1a15be9ad07c`, database `mcm_1789466684217`, 1 user,
**0 numbers**, credits 20.0000 as read on 21 Sep 2026), with the owner's
explicit approval, by the owner's developer, with the auditor recording each
result and the host it came from.

> **This runbook never dials a real emergency number, in any state, for any
> reason. Not to prove it works, and not to prove it fails.**

### 6.0 Before you start
Write down `credits`, `plan_uuid` and `service_status` so everything can be put
back. `hostname` must print `Unified-Backend` (the runtime host moved from
`reliablesite`/181 on 25 Sep 2026). Run
`dialplan-router/verify-live mcm-backend-new HEAD` and confirm no drift.

### 6.1 The control, first — a call that must succeed
ACTIVE, credits 20, `ADMISSION_MODE=enforce`. Place one ordinary outbound call
to a number you own. It must connect. **If this fails, stop.** Every refusal
below would prove nothing.

### 6.2 Suspended
```sql
UPDATE companies SET service_status='SUSPENDED', service_status_reason='PA-3 proof',
       service_status_at=NOW() WHERE uuid='f19350a4-b7e9-4b30-a697-1a15be9ad07c';
```
The same call is refused. `journalctl -u fs-xml-api | grep admission.refused`
shows the company, `reason=ACCOUNT_SUSPENDED`, `destination_class=chargeable`.
Set it back to `ACTIVE` and repeat 6.1 — it must connect again.

### 6.3 Restricted
`service_status='RESTRICTED'` refuses the chargeable call with
`ACCOUNT_RESTRICTED`. **Control:** a destination inside the company's own
country list still connects in the same state. Set back to ACTIVE.

### 6.4 Zero wallet
`UPDATE companies SET credits=0 WHERE uuid='…';` The call is refused with
`INSUFFICIENT_BALANCE`. Restore `credits=20.0000` and repeat 6.1.

### 6.5 Internal calls
In every state above, an extension-to-extension call must still connect —
except under `CANCELLED`, where it is refused. That is the designed rule and it
should be seen, not assumed.

### 6.6 Emergency, in every one of those states — WITHOUT DIALLING ONE

**(a) Replay the request to the rates service.** The whole decision, touching
no switch and no carrier.

```
curl -s -o /tmp/pa3.json -w '%{http_code}\n' \
  -X POST http://127.0.0.1:9004/v1/rates \
  -d 'type=number' -d 'number=911' -d 'domain=1789466684217.mycountrymobile.com' \
  -d 'companyUuid=f19350a4-b7e9-4b30-a697-1a15be9ad07c' -d 'callerId=0000000000'
jq '{success, message, emergency, destination_class, admission}' /tmp/pa3.json
```

Run it with the company ACTIVE, SUSPENDED, RESTRICTED and with `credits=0`. In
**all four** expect `"emergency": true`, `"destination_class": "emergency"`, no
`ACCOUNT_*` and no `INSUFFICIENT_BALANCE`, an `admission.emergency` log line and
**no** `admission.refused` line.

**Control, same four states:** repeat with `number=919372123456`. It must be
refused in three of them and allowed in the fourth. Without this the four
passes prove nothing.

**(b) Ask the router for the XML without placing a call.** Replay a dialplan
request to `http://localhost:9000/v1/dialplan` with
`Hunt-Destination-Number=911`, or use `fs_cli -x "xml_locate dialplan"`. Expect
`emergency_call=true`. With `EMERGENCY_GATEWAY` unset — the state today —
expect `DIALSTATUS=EMERGENCY_UNROUTABLE` and a CRIT log line, and confirm the
absence of `NO_ROUTE_DESTINATION` and `call_blocked=unknown-extension`, which
is what the same request returns before the patch.

**Control for (b):** the same replay with `Hunt-Destination-Number=1000`. It
must NOT be an emergency call — that is the false positive the golden test
caught, and it is the one worth re-checking on the real box.

**What is NOT available as a proof.** `933` is a carrier emergency **test**
line in North America and would be the right tool, but the three `providers`
rows on 181 are wholesale trunks and none is known to support emergency calling
or `933`. **Do not dial 933 until the carrier has confirmed in writing that it
answers a test line and that the attempt will not reach a public-safety
answering point.** Until then (a) and (b) are the whole of the emergency
evidence, and the honest status of emergency calling on this platform is the
one in `OUTSTANDING.md` §2: it does not work.

### 6.7 Afterwards
Put `credits` and `service_status` back. Re-run 6.1 and confirm the call
connects. The auditor records every result with the host name on it. The
builder marks nothing CONFIRMED.
