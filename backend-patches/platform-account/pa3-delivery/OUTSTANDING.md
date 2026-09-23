# What lane PA-3 did not fix

Everything here was measured on **181** (`104.194.8.181`, hostname
`reliablesite`) on 21 September 2026, read-only. Nothing in this file is
speculation, and nothing in it is fixed.

---

## 1. The campaign dialler still refuses short numbers — `esl-manager`

**Where.** `/opt/esl-manager/lib/index.js` on 181. Started by pm2. The file is
**compiled, minified JavaScript** and is **not in any git repository** on 215
or anywhere else we have looked.

**What it does.** `CallController.originateCall` sanitises the number first:

```
const m = this.sanitizeNumber(e.contactPhone || e.number);
if (!m) throw new Error("INVALID_INPUT: Phone number must be 9-15 digits");
```

So a campaign or auto-dialler origination to any 3-digit number is thrown away
before anything else runs. That is the same fault PA-3 fixed in the Go
`fs-xml-api` and PA-3b fixed in the Python router.

It also re-implements the wallet check that `call-manager-api` is now the
single source of truth for:

```
if (w = this.calculateCallTimeout(b.rate, C), w <= 0)
    throw new Error("LOW_BALANCE: Insufficient credit for call");
```

**Why it was not fixed.** There is no source. Patching minified JavaScript by
hand is how this platform ended up with 516 unreviewable hand-edits in
production, and doing it again to the one service that originates every
campaign call is not a trade worth making without the owner's decision.

**What a fix needs, in order.**

1. Find or reconstruct the TypeScript source. `/opt/esl-manager/` has a
   `node_modules` tree and a `.env` but no `src/`. Look on the developer's
   machine, in the Bitbucket account, and in the 144 unmerged branches
   (W1.1 will have read them by then).
2. If no source exists, the honest options are: leave it alone and accept that
   campaign calls cannot reach an emergency number, or rewrite the one
   function against a recorded contract. Both are the owner's call.
3. Either way, `esl-manager` should stop making its own `LOW_BALANCE`
   decision. `call-manager-api` already answers that question and returns
   `"admission": "checked"`; two answers from two different credit figures is
   how a platform refuses calls it meant to allow.

**How much it matters.** 1,257 `/v1/rates` lookups between 11 and 21 September
came from this service, so it is the busiest consumer of the rating path. It
is also the only outbound path an agent's dialler uses.

---

## 2. There is still no emergency-capable carrier

Not a software problem and not fixable by any lane.

- `SELECT uuid,name,host_ip_outbound,add_prefix FROM providers WHERE type='CALL'`
  returns three rows: two pointing at `38.147.130.91` with `add_prefix=77701`,
  one at `209.38.151.20:6060` with `add_prefix=6732`. All wholesale trunks.
- A search of `information_schema` for any column or table matching
  `%emergenc%` or `%e911%` in `mycountrymobile_db` returns **nothing**.
  Control: the same query reports `companies` has 51 columns.
- So no number carries a registered address, and nothing would know where to
  send an emergency call even if a carrier accepted one.

Until a carrier contract exists that supports emergency calling, and every
number carries a registered address (pack item F6), **this platform cannot call
the emergency services.** PA-3b makes that failure loud instead of silent. It
does not make it go away.

`EMERGENCY_GATEWAY` in `/opt/fs-xml-api-1.2.5/.env` is the one place to set a
gateway once one exists. It is unset today, deliberately.

---

## 3. Only the "+1" country code is reduced

`+1911` and `001911` reduce to `911`. `+61000` and `+44999` do not reduce, so
they would not match the emergency list.

**Why it was left.** Nobody dials `+61000`; an Australian caller dials `000`,
which matches. A general country-code stripper would need the router's whole
`CALLING_CODES` table and would widen exactly the class of false positive that
turned extension `1000` into Australia's `000`. The narrow rule is the safer
one and the cost is a form nobody uses.

If it is ever wanted: the table is at `dialplan_service.py:864` and the fix
belongs in `short_dial_forms`, with the `1000` case kept as a test.

---

## 4. Three-digit extensions must never be issued

Measured: **zero** collisions today. All 4,189 rows in `users` have a
four-digit extension, and `ivrs` and `ring_groups` across all 83 tenant
databases hold none either. Controls for both scans are in
`DEPLOY-ORDER.md`.

The rule in the code is **emergency wins**: a destination that matches the
emergency list is never treated as an extension, even if a person owns that
extension. That is the right way round, but it means a tenant who numbers a
desk `911` would find that desk unreachable.

The provisioning screens should refuse three-digit extensions. That is a
change to the admin portal, not to the switch, and no lane owns it yet.

---

## 5. The failure prompts are all missing

`/usr/share/freeswitch/sounds/custom/en/ivr/` does not exist on the switch, and
none of the fourteen `.mp3` files the Lua failure handler names is anywhere on
it. Control: the stock Callie prompts under
`/etc/freeswitch/sounds/en/us/callie/ivr/8000/` are present.

PA-3's Lua copy falls back to a stock prompt so the change is not inert, but
four bespoke recordings are still wanted. They are listed in
`DEPLOY-fs-xml-api.md`. A separate task has been raised for this.

---

## 6. `backend-patches/fs-xml-api/running/` is stale everywhere

The directory this project's patch convention points at holds a copy of the
router that is **36,687 bytes behind** what is running, in all 94 worktrees it
appears in. The `.sync-stage-181/router/` copy is stale too.

The anchored patchers refuse when an anchor is not found exactly once, so this
shows up as a refusal rather than a corrupted router — but every patch written
against those copies is wasted work.

The fix is the new `dialplan-router` repository, whose first commit is taken
from the host and whose `verify-live` script checks for drift before any patch
is applied. Somebody should decide whether the old `running/` copies are
deleted or repointed, because leaving both is how the next agent picks the
wrong one.
