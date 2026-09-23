# DEPLOY — switch enforcement (lane PA-3), fs-xml-api and the Lua prompt map

**Status: TESTED. Not merged, not deployed, never run on a live switch.**
For the owner's developer to run **after the owner has approved**, with the
auditor watching. The builder must not run any of it.

Branch: `build/service-state-enforcement-20260921`
Repo: `bitbucket.org/capanicus/ucaas-xml-api` (`fs-xml-api`)
Built and tested on: **215** (`134.119.214.215`).
Target host: **181** (`104.194.8.181`, hostname `reliablesite`).

---

## 0. Read this before anything else: what is actually running on 181

Measured on 181 on 21 September 2026, read-only.

**The Go service in this repository is not the dialplan router that is
running.** The router FreeSWITCH calls is a Python program:

```
mod_xml_curl  ->  http://localhost:9000/v1/dialplan
:9000 is  /usr/bin/python3 /opt/fs-xml-api-1.2.5/dialplan_service.py
          pid 3104258, started Sun 20 Sep 2026 06:10:36
```

That Python file is 6,755 lines and it **never contacts the rates service**.
Searched for `\brates\b`, `/rates`, `9004`, `call_manager`, `DIALSTATUS`:
**zero matches**. Control, same file, same command: `def ` matches 163 times,
`carrier` 41 times — so the search works and the zero is real.

So for an ordinary outbound call from a handset or the web phone today there is
**no plan lookup, no rate lookup, no balance check and no DIALSTATUS**. The
country allow list *is* enforced, in that Python file
(`international_refusal`, line 1600).

The rates service **is** used, by a different caller:

```
/opt/esl-manager/.env:  ROUTE_API_URL=http://127.0.0.1:9004/v1/rates
```

`esl-manager`'s `originateCall` — campaign and auto-dialler originations —
calls it on every call. 1,257 lookups between 11 and 21 September 2026.
`esl-manager` is compiled JavaScript on 181 and is **not in any repository**.

**What this means for this deploy.** Installing this branch changes behaviour
for **campaign/auto-dialler calls only**. Ordinary handset calls will not be
affected until either the Python router is taught to call the rates service, or
this Go service replaces it. Neither is in this lane. Do not report W2.2 as
proven for handset calls on the strength of a campaign call.

---

## 1. What this repository's change does

- A number too short to be a subscriber number is no longer refused on length
  alone. It is carried to the rates service, which holds the emergency list.
  Anything the rates service does not recognise still ends as `INVALID_INPUT`,
  one step later.
- The number's shape is judged **as dialled**, before `00`/`0` are stripped.
  Australia's emergency number is `000`; stripping `00` left `0`.
- A route the rates service flags as emergency takes its own path. Nothing can
  refuse it: not the missing caller ID, not the blocked-contact list, not the
  destination status, not the wallet.
- An emergency call is not rated: no `sell_rate`, no `buy_rate`, no
  `plan_rate_id`, `billable=false`, `outbound_charge_type=EMERGENCY`.
- An emergency call with no carrier sets `DIALSTATUS=EMERGENCY_UNROUTABLE`
  rather than borrowing `NO_ACTIVE_CARRIER`.
- The local `LOW_BALANCE` check now stands down when the rates service says it
  made the decision (`"admission":"checked"`), and stays in place when it does
  not. See "one source of truth for the wallet" in the `call-manager-api`
  `DEPLOY.md`.

---

## 2. Can this platform route a real emergency call today? No.

Five separate reasons, each on its own enough to stop the call. Every one was
measured on 181 on 21 September 2026.

1. **The live router treats every 3-to-5 digit number as an internal
   extension.** `dialplan_service.py:4123` — `is_extension = re.match(r'^\d{3,5}$', dest_clean)`.
   At line 4400, an extension that matches nobody is refused outright:
   `call_blocked=unknown-extension`, `hangup NO_ROUTE_DESTINATION`. `911`,
   `112`, `999`, `000`, `111`, `110`, `119`, `100`, `101`, `102`, `108` and
   `933` all fall in that range. **An emergency call never reaches a carrier.**
2. **This Go service refused them on length** (`number.go`, `len(number) < 9`),
   before the rates service was ever asked. Fixed on this branch.
3. **The campaign path refuses them too.** `esl-manager`'s `sanitizeNumber`
   throws `INVALID_INPUT: Phone number must be 9-15 digits`. Not fixed — that
   file is compiled and not in a repository.
4. **The rates service crashed on them.** `number[0:6]` on a 3-digit number
   panicked. Fixed on the `call-manager-api` branch.
5. **There is no emergency-capable carrier and no emergency address data.**
   `SELECT ... FROM providers WHERE type='CALL'` returns three rows, all
   pointing at wholesale trunks (`38.147.130.91`, `209.38.151.20:6060`) with
   technical prefixes `77701`/`6732`. A search of `information_schema` for any
   column or table matching `%emergenc%` or `%e911%` in `mycountrymobile_db`
   returns **nothing**; control, the same query, `companies` has 51 columns. No
   number carries a registered address, so even a carrier that accepted `911`
   would have nowhere to route it.

**Items 1, 3 and 5 are not fixed by this lane.** Item 5 in particular is not a
software problem: it needs a carrier contract that supports emergency calling
and a per-number registered address (pack item F6). Until that exists, this
branch makes an emergency call *survive the platform's own refusals* and then
fail at the carrier — which is better than being refused at the first hop, and
is still not a working emergency service.

**This must be told to the owner in plain words.** A phone system that cannot
call the emergency services is a fact the owner needs to know today, not a
detail in a deploy note.

---

## 3. Deploy order

Steps 1–3 are in the `call-manager-api` repository. Do them first.

| # | Step | Reversal |
|---|---|---|
| 1 | `companies.service_status` migration | its `.down.sql` |
| 2 | `emergency_numbers` table and seed | its `.down.sql` |
| 3 | `call-manager-api` binary | restore the backed-up binary |
| 4 | **fs-xml-api binary** (this repo) | restore the backed-up binary |
| 5 | **Lua prompt map** | restore the backed-up script |

### Step 4 — fs-xml-api

**Build note.** `go build ./...` cannot complete on 215: `main.go` imports
`bitbucket.org/capanicus/monorepo`, a private Bitbucket module, and there are
no Bitbucket credentials on this host. `go build ./internal/...` and
`go vet ./internal/...` are clean, and the tests all live under `internal/`.
Whoever deploys will need Bitbucket access, or a vendored copy of that module,
to produce a binary at all.

This service is **not running on 181 today** (see section 0). Installing it is a
separate decision from this lane, and it should not be installed without also
deciding what happens to `/opt/fs-xml-api-1.2.5/dialplan_service.py`, which is
what FreeSWITCH is actually calling. Two routers on port 9000 is not a state
this platform can be left in.

### Step 5 — Lua prompt map

The running script is `/etc/freeswitch/scripts/outbound_call_failure_handler.lua`
inside the `mcm-freeswitch` container on 181. **It is not in any repository.**
The copy on this branch is `delivery/lua/outbound_call_failure_handler.lua`; it
was read from that host on 21 September 2026 and the only edits are marked
`PA-3`.

```
docker exec mcm-freeswitch cp /etc/freeswitch/scripts/outbound_call_failure_handler.lua \
    /etc/freeswitch/scripts/outbound_call_failure_handler.lua.bak-pa3-$(date +%Y%m%d)
docker cp delivery/lua/outbound_call_failure_handler.lua \
    mcm-freeswitch:/etc/freeswitch/scripts/outbound_call_failure_handler.lua
```

No reload is needed: `mod_lua` reads the file on each execution. Rollback is
copying the `.bak-pa3-*` file back.

Syntax-checked with `luac -p` on 215.

#### The prompts, and the honest state of them

Measured on 181, 21 September 2026: **`/usr/share/freeswitch/sounds/custom/en/ivr/`
does not exist**, and not one of the `.mp3` files the script names is anywhere
on the switch. Control: the stock Callie prompts under
`/etc/freeswitch/sounds/en/us/callie/ivr/8000/` are present. The live Python
router says the same thing in its own comment at line ~4432: *"this
installation ships no sound files, and a playback that cannot find its audio
fails the call in a way that looks like a fault rather than a decision."*

So the whole `DIALSTATUS` → prompt mechanism is silent today. Adding three
names to a table of names that play nothing would have been an inert change, so
the copy also resolves each prompt to a file that exists, falling back to a
stock recording when the bespoke one is missing.

New keys added:

| DIALSTATUS | Wanted recording | Stock fallback used until it exists |
|---|---|---|
| `ACCOUNT_SUSPENDED` | `ivr-account_suspended.mp3` | `ivr-call_rejected.wav` |
| `ACCOUNT_RESTRICTED` | `ivr-account_restricted.mp3` | `ivr-call_rejected.wav` |
| `INSUFFICIENT_BALANCE` | `ivr-low_balance.mp3` (already named, still missing) | `ivr-call_rejected.wav` |
| `EMERGENCY_UNROUTABLE` | `ivr-emergency_not_available.mp3` | `ivr-call_cannot_be_completed_as_dialed.wav` |

**Recordings that need to be made** (8 kHz mono, to match the rest):

1. `ivr-account_suspended.mp3` — "This account has been suspended. Please
   contact your administrator."
2. `ivr-account_restricted.mp3` — "This account cannot make this type of call.
   Please contact your administrator."
3. `ivr-low_balance.mp3` — "There is not enough credit on this account to make
   this call." *(named by the live script since before this lane; still
   missing)*
4. `ivr-emergency_not_available.mp3` — wording for this one should be agreed
   with the owner before it is recorded.

Making the directory `/usr/share/freeswitch/sounds/custom/en/ivr/` is a
prerequisite for all four, and for the fourteen prompts the script already
names and cannot find.

**One more thing to check on the switch, not claimed as fact here.** The
dialplan sets `DIALSTATUS` in upper case; the script read `dialstatus` in lower
case. Whether FreeSWITCH folds channel-variable names on this build was not
tested. The copy reads both spellings, so the answer no longer matters.

---

## 4. Rollback

In reverse: Lua, `fs-xml-api`, `call-manager-api`, then the two tables only if
they are genuinely unwanted. Restoring the old `call-manager-api` binary is on
its own enough to undo the whole decision, because `fs-xml-api` puts its own
balance check back the moment the response stops saying `admission: checked`.

---

## 5. What was tested, and where

On **215**, with Go 1.23.12:

- `go build ./internal/...` and `go vet ./internal/...` clean (this repo).
- `go build ./...` and `go vet ./...` clean (call-manager-api).
- `go test ./...` and `go test -race ./...` green in both.
- Integration tests ran against a throwaway `mysql:8.0` container named
  `pa-test-pa3` on `127.0.0.1:33613`, removed afterwards. Never against 181,
  never against `ucaas-mysql`, never against `c12-rehearsal`.

**No call was placed anywhere.** No emergency number was dialled. Emergency
behaviour is proven by the decision tests and by the generated dialplan XML,
and by nothing else.

---

## 6. The proof, with its control (pack W2.2 and S10)

To be run by the owner's developer, with the owner's explicit approval, on the
disposable company **"Unified Testing 345"**
(`f19350a4-b7e9-4b30-a697-1a15be9ad07c`, database `mcm_1789466684217`, 1 user,
**0 numbers**, credits 20.0000 as read on 21 Sep 2026). The auditor records
each result and names the host it came from.

> **This runbook never dials a real emergency number, in any state, for any
> reason. Not to prove it works, not to prove it fails.** The two safe
> alternatives are below.

### 6.0 Before you start

- Write down the company's `credits`, `plan_uuid` and (once the migration has
  run) `service_status`, so every change can be put back.
- Confirm the host: `hostname` must print `reliablesite`.
- Confirm the process is newer than the file you deployed.

### 6.1 Control first — a call that must succeed

1. With `service_status = 'ACTIVE'` and credits 20.0000, place one ordinary
   outbound campaign call from that company to a number you own.
2. Expect: the call connects; `journalctl -u call-manager-api` shows
   `number lookup` and `rates lookup` for it and **no** `admission.refused`
   line; a CDR row is written.

**If this control does not pass, stop.** Every refusal below would then prove
nothing.

### 6.2 Suspended

```sql
UPDATE companies SET service_status='SUSPENDED', service_status_reason='PA-3 proof',
       service_status_at=NOW()
 WHERE uuid='f19350a4-b7e9-4b30-a697-1a15be9ad07c';
```

3. Place the same call again.
4. Expect: refused. `journalctl -u call-manager-api | grep admission.refused`
   shows one line with `company_uuid=f19350a4-…`, `reason=ACCOUNT_SUSPENDED`,
   `destination_class=chargeable`. A CDR row is written for the refused call.
5. Put it back: `UPDATE companies SET service_status='ACTIVE' WHERE uuid='…';`
   and repeat 6.1 — it must connect again.

### 6.3 Restricted

6. Set `service_status='RESTRICTED'`. The same chargeable call is refused with
   `ACCOUNT_RESTRICTED`.
7. Control: a destination inside the company's own country allow list (a free
   destination) still connects in the same state.
8. Put it back to `ACTIVE`.

### 6.4 Zero wallet

```sql
UPDATE companies SET credits=0 WHERE uuid='f19350a4-b7e9-4b30-a697-1a15be9ad07c';
```

9. The same call is refused with `INSUFFICIENT_BALANCE`, logged with
   `first_block_cost`.
10. Restore `credits=20.0000` and repeat 6.1.

### 6.5 Emergency, in every one of those states — WITHOUT DIALLING ONE

Two ways, in order of preference. **Neither places a call to a real emergency
service.**

**(a) Replay the request to the rates service.** This is the whole decision,
and it touches no switch and no carrier.

```
curl -s -o /tmp/pa3.json -w '%{http_code}\n' \
  -X POST http://127.0.0.1:9004/v1/rates \
  -d 'type=number' -d 'number=911' -d 'domain=1789466684217.mycountrymobile.com' \
  -d 'companyUuid=f19350a4-b7e9-4b30-a697-1a15be9ad07c' -d 'callerId=0000000000'
jq '{success, message, emergency, destination_class, admission}' /tmp/pa3.json
```

Run it with the company `ACTIVE`, `SUSPENDED`, `RESTRICTED` and with
`credits=0`. In **all four** states expect `"emergency": true`,
`"destination_class": "emergency"`, and no `ACCOUNT_*` or
`INSUFFICIENT_BALANCE` message. `journalctl -u call-manager-api` shows an
`admission.emergency` line each time and **no** `admission.refused` line.

Control for the same four states: repeat with `number=919372123456`. That one
must be refused in the suspended, restricted and zero-wallet states and allowed
in the active one. Without this control the four passes above prove nothing.

**(b) Ask the dialplan for the XML without placing a call.** Replay a dialplan
request to the router and read the XML it returns, or use
`fs_cli -x "xml_locate dialplan"`. Look for `emergency_call=true`,
`outbound_charge_type=EMERGENCY` and a `bridge` action — and for the absence of
`sell_rate`, `plan_rate_id` and any `DIALSTATUS`.

**What is NOT available as a proof, and why.** `933` is a carrier emergency
**test** line in North America. It is the right tool for this job, but only
where the carrier supports it. The three `providers` rows on 181 all point at
wholesale trunks with technical prefixes and none of them is known to support
emergency calling or `933`. **Do not dial 933 until the carrier has confirmed
in writing that it answers a test line and that the attempt will not reach a
public-safety answering point.** Until that confirmation exists, (a) and (b)
are the whole of the emergency evidence, and the honest status of emergency
calling on this platform is the one in section 2: it does not work.

### 6.6 Afterwards

- Put `credits` and `service_status` back to the values written down in 6.0.
- Re-run 6.1 one last time and confirm the call connects.
- The auditor records every result with the host name on it. The builder does
  not mark any of this CONFIRMED.
