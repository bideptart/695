# Conference controls — NOT DEPLOYED

**Status: TESTED on 215 against the live bundles from 181. Installed nowhere. Not proven on a call.**

Mute or hold **one person** on a conference, and a **member ceiling the server enforces**. Section 7, V14.

## Why

The reference platform's roster has three controls per participant: mute, hold, disconnect. Ours had
disconnect only — mute and hold were greyed out because no event existed for either. And the limit of
five lived **only in the browser**: nothing on the server counted anybody (searched the `esl-manager`
source for any member limit on 21 Sep: none).

## What is here

| File | What it does |
|---|---|
| `patch_esl_manager_conf_member_controls.py` | Bundle patch for `/opt/esl-manager/lib/index.js`: the `conf-member-control` event, its handler, the ceiling in `__addCallToConf` (env `MCM_MAX_CONFERENCE_MEMBERS`, default 5), and `muted` / `held` on the roster payload |
| `patch_socket_api_conf_member_controls.py` | Bundle patch for `/var/www/prod/socket-api/dist/src/index.js`: relays the event, **stamping tenant and requester from the verified token** |
| `tests/conf_member_controls.test.cjs` | 20 node tests of the decision, run against the exact text the patch injects |
| `apply.sh` | Check-only unless `--apply`. Names its host or refuses. esl-manager first, then socket-api |

## The security shape — read this before changing anything

A request is **refused** unless the target is a *current member* of that conference, *in the requester's
tenant*, and the requester is *on the conference too*. A non-numeric member id cannot reach the switch's
command line. The FreeSWITCH node is read from the member record, never from the request.

Tenant and requester come **only** from `socket-api`, which reads them off the token. Install
`esl-manager` alone and they arrive empty, so **everything is refused** — fail closed, on purpose.

This is deliberately **not** modelled on the existing `removeCallToConf`, which runs `uuid_kill` on
whatever uuid the browser sends with no tenant or membership check. That hole was reported separately on
21 Sep. Do not copy it.

## Honest limits

- **Hold is mute + deaf.** A held participant hears **silence, not music**. The screen says so.
- Unhold also unmutes. Someone muted, then held, then brought back, comes back unmuted.
- The ceiling refusal is logged, not yet pushed to the browser; the browser already stops at the same
  number, so the server refusal is the backstop for a bypassed browser.

## The screen switches itself on

`src/pages/phone/console/conference-participants.tsx` enables the mute and hold buttons only when the
roster payload carries a `muted` key — which only the patched `esl-manager` sends. No flag, no second
frontend deploy, and no moment where a button looks live and does nothing.

## What was proven, and how

- **esl-manager**, on a copy of the live bundle (md5 `b32471af…`): all four anchors match exactly once,
  +2,684 bytes, `node --check` passes, re-run is a no-op.
- **socket-api**, on a copy of the live bundle (md5 `89a61bd6…`): both anchors exactly once, +831 bytes,
  the *inner module* compiles and carries the stamp, re-run is a no-op. **Control:** with the inner code
  deliberately broken, the outer `node --check` exits **0** and the inner check exits **1** — which is
  why the patch runs both.
- **The decision:** 20 node tests, 0 failed — including another tenant's member, a requester who is not
  on the call, a doctored member id, and the fail-closed case.

## The proof still owed — a three-way call on 181, each with its control

In a **disposable company named in advance**, with three extensions on one conference:

1. A mutes B. **Pass:** C cannot hear B; every roster shows B muted. *Control: C can still hear A.*
2. A holds B. **Pass:** B hears nothing and is not heard. A brings B back: both directions return.
3. **The refusal, bypassing the browser:** from a *different* company's session, emit
   `conf-member-control` naming B's uuid by hand. **Pass:** nothing happens to B; the esl-manager log
   shows `"result":"refused","reason":"wrong-tenant"`. *If this only fails in the UI it is not done.*
4. **The ceiling:** with five on the call, emit `add-call-conf` by hand for a sixth. **Pass:** refused,
   log shows `conf-add-refused`. *Control: with four on the call, the fifth joins.*

Real calls cost real money: agree the test extensions and budget with the owner first.
