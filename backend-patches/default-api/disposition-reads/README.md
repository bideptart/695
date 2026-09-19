# mcm:disposition-reads:v1 — default-api gateway half

The browser only ever talks to default-api (`api2.mycountrymobile.com`).
campaign-api is not public. **A read that exists in campaign-api and has no line
here is dead to the screen.** That is the shape of CC-2, and it is the shape of a
third defect found on the way (see below).

Prepared 19 Sep 2026. **Not deployed.**

## What this adds

| Public route | Forwards to campaign-api | Middleware in front |
|---|---|---|
| `POST /api/campaign/disposition/general-summary` | `disposition/general-summary` | `AuthMiddleware`, `RequirePermission("campaign.action.summary", {mode:"report"})` |
| `POST /api/campaign/disposition/general-single-summary` | `disposition/general-single-summary` | same |
| `POST /api/campaign/call-script/answers-report` | `call-script/answers-report` | same — **CC-14** |
| `POST /api/call-queue/notes-disposition/summary` | `notes-disposition/summary` | `AuthMiddleware` |

The permission guard runs in **shadow mode** (`{mode:"report"}`) on this bundle,
exactly as every other campaign route does, so it reports and never refuses. It
is included so that when shadow mode is lifted these routes are already labelled
with the same key as `call/statistics` and `analytics` — the other summary reads.

## Four files, all anchored on 181

| File | md5 read from 181, 19 Sep |
|---|---|
| `controllers/Campaign/campaignController.js` | `04c6b8fb599985e1f5d9491571bfce21` |
| `routers/campaignRoute.js` | `c9c898b8a52e22098e52e99c53c200ba` |
| `controllers/CallQueue/CallQueueControllerNew.js` | `11c12c8ab508b9b55ede9ab5ad5d91bb` |
| `routers/callQueueRoute.js` | `9cfae47f4c56daed47ef9f4da2153618` |

A different md5 is reported, not refused. Every anchor is asserted to occur
**exactly once**; a control string that must be absent is checked, so a zero
means something. `node --check` runs on every patched file before anything is
written, and the backup is written in the same operation as the rewrite.

## The commented-out lines are NOT these routes switched off

`campaignRoute.js` lines 102-104 carry

```js
// campaignRoute.post("/disposition/general-summary", auth, catchErrors(campaign.dispositionSummaryGeneral));
// campaignRoute.post("/disposition/general-single-summary", validate(dispositionSingleSummaryValidation), auth, catchErrors(campaign.dispositionSingleSummary));
```

They look like a switch that can be flipped back. They cannot.

They are the **previous generation of the whole router** — a ~50-line commented
block using `auth` + `validate(...)` and controller method names that no longer
exist in this bundle. `disposition/list` is commented out in that same block and
is nevertheless **live**, in its new form, thirty lines higher. Uncommenting the
two summary lines would reference `campaign.dispositionSummaryGeneral`, which
`grep -n disposition` on the live `campaignController.js` does not find (control:
the same grep finds seven other `disposition` methods). Express would be handed
`undefined` as a route handler and default-api would fail to start.

This patch therefore adds new lines in the router's current idiom rather than
reviving old ones.

## CC-14, folded in

`call-script/answers-report` **exists in the live campaign-api bundle** (1 route
line + 16 supporting hits; control: an invented route name returns 0) and had
**no line in this gateway** (control: the same search finds `call-script/list`,
`/detail`, `/upsert`, `/delete`). Performance › Reports › Script Answers has been
calling a dead endpoint for the same reason Disposition Logs was. Approved and
included, 19 Sep.

Its validator is `scriptAnswersReportValidation`, which **requires `scriptId`,
`from` and `to`** and is `.unknown(false)` — so a test that omits any of them
dies at Joi and never reaches the report. `verify-live.sh` sends all three, and
separately asserts that omitting `from`/`to` gives **422 and not 404**: a 404
would mean this gateway line never landed.

## Thirteen routes are stranded, not three

A full diff of the two route tables (19 Sep, both from 181, `.bak-*` excluded)
found **13 of campaign-api's 100 routes with no gateway line**. Only two are
called by a real screen: `call-script/answers-report` (fixed here) and
`queue/agent/duty/idle-settings` — **a write**, from Admin › Company › Duty
policy, whose value is silently discarded (control: `agent/duty` found twice in
the same `callQueueRoute.js` where `idle-settings` is found zero times). Not
fixed, by instruction. The full list and the method are in
`docs/BUILD-CC2-CC3.md`.

## Test

```bash
node tests/gateway-routes.test.cjs <patched dist root>    # expect: 19 assertions, all passed
node tests/gateway-routes.test.cjs <unpatched dist root>  # expect: 13 FAILED, 5 CONTROLS PASS
```

The second run is the point. It proves the test can tell the difference.
