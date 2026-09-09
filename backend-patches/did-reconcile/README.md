# DID inventory reconciliation

`did_reconcile.cjs` compares what the carrier says we own against what the
platform thinks it owns, in both directions. **Read-only** — it changes nothing
at DIDWW, in the database, or in any running service.

## Why

On 2026-09-08, of 35 numbers the platform believed it owned, **5 could actually
receive an inbound call**. Nothing had detected that, because nothing was
looking: a number stops routing to us without any error being raised anywhere.
The purchase succeeded, the row exists, the UI shows it, and calls land on
someone else's trunk.

## Run it

```
node did_reconcile.cjs           # human-readable
node did_reconcile.cjs --json    # machine-readable, for alerting
node did_reconcile.cjs --quiet   # silent unless drift is found (cron-friendly)
```

Exit codes: `0` no drift · `1` drift found · `2` could not run.

It must run on a host that has `/var/www/prod/default-api/.env` (for the DIDWW
key and the DB credentials) and that service's `node_modules` — i.e. api2.

## Install on a timer

```
# /etc/systemd/system/did-reconcile.service
[Unit]
Description=DID inventory reconciliation (read-only)
[Service]
Type=oneshot
ExecStart=/usr/bin/node /opt/did-reconcile/did_reconcile.cjs --quiet

# /etc/systemd/system/did-reconcile.timer
[Unit]
Description=Run DID reconciliation hourly
[Timer]
OnCalendar=hourly
Persistent=true
[Install]
WantedBy=timers.target
```

`--quiet` means the journal only gets an entry when something is wrong, so
`journalctl -u did-reconcile` is a drift history rather than noise.

## The buckets

| bucket | meaning | urgency |
|---|---|---|
| **CANNOT RECEIVE CALLS** | at the carrier but on someone else's trunk | high — customer's number is dead to us |
| **TERMINATED** | carrier has ended it; we still list it | high — number is gone, row says otherwise |
| **PAYING FOR AN ORPHAN** | on our trunk, no platform row | cost + invisible number |
| **BLANK number** | `did_numbers` row with no number | broken row |
| **NOT ON THIS ACCOUNT** | this API key cannot see it | ambiguous, see below |

## The blind spot — read before trusting the last bucket

There are **two DIDWW accounts**:

```
DIDWW_VOICE_TRUNK           = 30842888-…  → resolves, "unified"
DIDWW_VOICE_TRUNK_WHOLESALE = fee437bc-…  → HTTP 404 on this key
```

Numbers bought through the in-house wholesale path live on an account this key
cannot see, so **NOT ON THIS ACCOUNT means "cannot verify", not "does not
exist"**. Until api2 can read that inventory the bucket stays ambiguous, and the
job says so rather than guessing.

Related consequence: `did_numbers.did_id` for wholesale-bought numbers holds an
id from *that* account, which does not match the id this key returns for the
same number. **Resolve DIDs by number, never by the stored `did_id`.**

## Fixing what it finds

Re-pointing a number is a live routing change on a real customer's inbound
calls. Do it deliberately, per number, after confirming the number belongs to a
tenant on this platform — not in bulk. `didHelper.addTrunk(didId)` performs the
PATCH, using the DID id **resolved from the carrier**, not the stored one.
