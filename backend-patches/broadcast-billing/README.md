# Broadcast billing — the endpoints inbox-api was already calling

inbox-api's `BroadcastBillingService` takes money off the wallet before a broadcast
goes out and gives back whatever it could not deliver. It calls:

```
POST /api/internal/broadcast-billing/charge   { company_uuid, amount, reference }
POST /api/internal/broadcast-billing/refund   { company_uuid, amount, reference }
```

**Neither 181 nor 254 implemented them.** Both returned 404. A charge that 404s means
every broadcast went out unbilled, and a refund that 404s is only logged by the caller,
so nobody would have noticed either way.

## What this adds

| File | What it is |
|---|---|
| `models/BroadcastBillingEvent.js` | one row per wallet movement, `broadcast_billing_events` |
| `helpers/BroadcastBillingHelper.js` | the charge and refund logic, in one locked transaction each |
| `controllers/BroadcastBillingController.js` | the two handlers |
| two routes in `routers/internalRoute.js` | behind `PrivateCallAuth`, marker `BROADCAST_BILLING_V1` |

It follows `AiChatReplyBillingHelper` exactly: find the company row with
`lock: transaction.LOCK.UPDATE`, decide, write the wallet and the event row in the
same transaction.

## The two things that needed care

**A retry must not charge twice.** inbox-api will retry after a timeout, and it has no
way to know whether the first attempt landed. Every movement is keyed on the
broadcast's own `reference`, with a UNIQUE key on `(reference, direction)`. The helper
checks for an existing row and returns the original numbers with `duplicate: true`; the
constraint is what holds if two requests arrive in the same instant.

**A refund must never exceed the charge.** A refund is capped at what was actually
taken against that reference, and a refund against a reference that was never charged
is refused with a 422. Without that, an arithmetic bug in the caller would pay a
company money it never spent.

## Proven on 181, from a copy on a spare port

```
wallet before            89.820
charge 1.5               -> "Broadcast charged", wallet 88.320
same charge again        -> "Already charged for this broadcast", wallet 88.320  (unmoved)
refund 0.5               -> "Broadcast refunded", wallet 88.820
refund on a new ref      -> 422 "Nothing was charged against this reference"
charge with no reference -> 422 "reference is required"
charge 999999            -> 402 "Insufficient balance for this broadcast"
no bearer token          -> 401
```

The probe money was put back and the probe rows deleted.

## Installing

`./install-broadcast-billing.sh` on 181, with the three files in `/tmp/bb/`. It creates
the table, installs the files, patches the router under the marker with a dated backup,
then loads the whole service from an rsynced copy on port 3206 and runs the cases above.
It does **not** reload the running service.

## Still not done

The money is only correct if inbox-api sends the right `amount`. Nothing here checks
the rate a broadcast should cost — it charges what it is told. Worth a look once
broadcast messaging is actually tested end to end.
