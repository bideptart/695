# DEPLOY — switch enforcement (lane PA-3), call-manager-api

**Status: TESTED. Not merged, not deployed, never run on a live switch.**
Everything below is written for the owner's developer to run **after the owner
has approved**, with the auditor watching. Nothing in this file may be run by
the builder.

Branch: `build/service-state-enforcement-20260921`
Repo: `bitbucket.org/mycountrymobile/call-manager-api`
Built and tested on: **215** (`134.119.214.215`).
Target host: **181** (`104.194.8.181`, hostname `reliablesite`).

---

## 1. What this changes

`call-manager-api` answers one question for every outbound call that reaches
it: may this company place this call? Until now it answered "what does this
cost", and nothing else. It now decides, in this order:

1. **Emergency** — always allowed, never rated, never counted.
2. **Country allow list** — unchanged. This service only uses it to decide
   whether a destination is free; the refusing country check lives in the
   dialplan router and is untouched.
3. **Service status** — `SUSPENDED`/`CANCELLED` refuse everything non-emergency
   (`ACCOUNT_SUSPENDED`); `RESTRICTED` refuses chargeable destinations only
   (`ACCOUNT_RESTRICTED`).
4. **Wallet** — a chargeable destination is refused (`INSUFFICIENT_BALANCE`)
   when the credits cannot cover the first billing block at the matched rate.

It also fixes a crash: the rates lookup sliced `number[0:6]` without checking
the length, so any number shorter than six digits took the request down. That
is why `911` could not even be evaluated. The same query is now built from
bound parameters instead of string concatenation.

---

## 2. Which way each check fails

| Check | On failure it | Why |
|---|---|---|
| Emergency list read (table missing, DB down, cold start) | **Fails OPEN** — the built-in list in `internal/emergency/numbers.go` is used and a warning is logged once | A database outage must never stop somebody reaching emergency services |
| Emergency match | Allows, unrated, uncounted | Contract 3.6 |
| `companies.service_status` column absent | **Treated as ACTIVE**, logged once at startup | So the column migration and the binary can be applied in either order without refusing calls |
| `service_status` row unreadable | The plan lookup already fails, which is today's `NO_PLAN` refusal | Unchanged behaviour |
| Country allow list unparseable | Destination is not free — unchanged | Unchanged behaviour |
| Rate lookup finds nothing | **Fails CLOSED** — `NO_RATE` | Unchanged behaviour |
| Rate card inactive | **Fails CLOSED** — `IN_ACTIVE_DESTINATION` | Unchanged behaviour |
| Wallet comparison | **Fails CLOSED** — `INSUFFICIENT_BALANCE` | Contract 3.6 |
| Emergency call with no carrier | Refuses with `EMERGENCY_UNROUTABLE` and logs an error | Saying plainly that an emergency call could not be placed is better than a generic carrier error |

Every check on this list except the emergency list read keeps the direction it
already had, or fails closed. Only emergency fails open, and that is the point.

---

## 3. One source of truth for the wallet

The wallet used to be compared in **three** places with **three** different
figures:

- `fs-xml-api/internal/freeswitch/xmlcurl/dialplan/number.go:146`, from
  `userInfo.CallCredit`, producing `LOW_BALANCE`;
- `esl-manager` (`/opt/esl-manager/lib/index.js` on 181, compiled, not in any
  repo), from `plan.amount`, producing `LOW_BALANCE`;
- nowhere in `call-manager-api`.

From this branch on, **`call-manager-api` is the single source of truth.** Its
response carries `"admission":"checked"`. When `fs-xml-api` sees that, it stops
refusing on balance and only computes the hang-up ceiling. When it does not see
it — an older `call-manager-api`, or a rollback — it keeps its own check, so
deploy order cannot open a hole.

`esl-manager` has **not** been changed; it is compiled JavaScript and is not in
a repository. Its own `LOW_BALANCE` check still runs, before the one here. That
is a duplicate and it is listed as outstanding work, not as done.

---

## 4. Deploy order

**This order is not optional.** Each step is reversible on its own.

| # | Step | Command | Reversal |
|---|---|---|---|
| 1 | Company service state column | `mysql mycountrymobile_db < migrations/20260921_02_companies_service_status.up.sql` | `...02_...down.sql` |
| 2 | Emergency numbers table and seed | `mysql mycountrymobile_db < migrations/20260921_01_emergency_numbers.up.sql` | `...01_...down.sql` |
| 3 | **call-manager-api binary** | build on 215, back up `/opt/call-manager-api/call-manager-api`, copy, `systemctl restart call-manager-api` | put the backup back and restart |
| 4 | fs-xml-api | see that repo's `DEPLOY.md` | same |
| 5 | Lua prompt map | see that repo's `DEPLOY.md` | same |

Step 1 before step 3 because the binary reads the column. Step 3 before step 4
because `fs-xml-api` only stops doing its own balance check once the response
says `admission: checked`.

Build:

```
cd call-manager-api && /usr/local/go/bin/go build -o call-manager-api .
```

Before restarting, confirm you are about to replace the right thing:

```
ls -l /opt/call-manager-api/call-manager-api      # currently dated 30 Jul 2026
ps -o pid,lstart,cmd -p $(pgrep -f call-manager-api)
```

After restarting, the process start time must be **newer** than the file you
just copied. A deploy that exits zero and changes nothing has happened on this
platform before.

Startup lines to look for:

```
journalctl -u call-manager-api -n 50 | grep -E "service_status|emergency list"
```

- `companies.service_status found, service state is enforced` — step 1 landed.
- `companies.service_status is absent, treating every company as ACTIVE` — step
  1 did **not** land, or you restarted the wrong host. Calls are safe; the
  feature is off.
- `emergency list unavailable, using the built-in list` — step 2 did not land.
  Emergency calls still work.

---

## 5. Rollback

Putting the old binary back is enough to undo the whole decision; both tables
are harmless on their own. Roll back in the reverse order: Lua, `fs-xml-api`,
`call-manager-api`, then the tables only if they are genuinely unwanted.

Dropping `emergency_numbers` while the new binary is running is safe — the
built-in list takes over.

---

## 6. The proof, with its control (pack W2.2 and S10)

Written out in full in the `fs-xml-api` repo's `DEPLOY.md`, section 6. It uses
the disposable company **"Unified Testing 345"**
(`f19350a4-b7e9-4b30-a697-1a15be9ad07c`, database `mcm_1789466684217`, 1 user,
0 numbers) and it **never dials a real emergency number**.
