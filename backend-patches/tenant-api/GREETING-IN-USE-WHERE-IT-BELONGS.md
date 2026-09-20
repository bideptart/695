# The greeting in-use check: which service it belongs in

**Status: BUILT, in `tenant-api`. `patch_greeting_in_use_guard.py`, 15 checks
and 20 behavioural assertions passing. Not deployed, not restarted.**

This memo is kept as written because the reasoning is the reason the patch is
where it is. It originally recorded a refusal: I was given an anchor in
`default-api`, the evidence put the check in `tenant-api`, and I declined to
build a guard I had shown could be beaten by timing. The coordinator then
confirmed the original pointer was right and supplied live anchors for
`tenant-api`. Everything below stood up, so none of it has been rewritten —
only this header and the closing section.

---

## 1. The anchor I was given does not match any artefact I can reach

| | |
|---|---|
| Coordinator's file | `/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js` |
| Coordinator's md5 | `11feac22cf68cb5936042a59c4bfab0f` |
| Coordinator's lines | `:1212` `const deleteGreeting = req.body;` · `:1217` `"DELETE", deleteGreeting,` |
| Local mirror | `backend-patches/default-api/running/controllers/Tenant/TenantController.js` |
| **Local md5** | **`590ec40e6c4f11598f66703de1f72bab`** — different |
| **Local lines** | **`:1148` and `:1153`** — the same two statements, **64 lines earlier** |
| Local line 1212 | `const ivr = req.body;` — a *different handler* (`ivr/upsert`) |

Searched excluding `.bak` and `.candidate` as instructed. Exactly one
non-excluded `TenantController*` exists in this repository, so this is not the
stale-artefact trap — it is a genuine divergence between the live file and the
mirror.

**Both facts matter.** The anchor *text* is real and I found it. The *line
numbers* are not usable, and neither is the mirror as a patch source. Anything
anchored on line numbers here would land in the middle of the IVR upsert
handler.

---

## 2. Why the check does not belong in `default-api`

Reading the local `greetingDelete` handler in full — same text, 64 lines up:

```js
greetingDelete(req, res) {
    const { company_uuid, uuid } = req.auth;
    const model = yield Company_1.default.findOne({ where: { uuid: company_uuid } });
    const db_name = model?.db_name ?? "";
    const deleteGreeting = req.body;
    ...
    const tenantApiResponse = yield TenantApiService.callTenantApi(
        db_name, "greeting/delete", "DELETE", deleteGreeting, req?.auth);
    ...
    const removed = tenantApiResponse?.data?.data?.result;
    const filename = String(removed?.filename ?? "").trim();
```

Three things follow, and together they settle it.

**a. `default-api` does not hold the data the check needs.** IVRs live in the
*tenant* database. `default-api` cannot query them — it proxies. Evidence:
`backend-patches/tenant-api/src/routers/api.ts:261` routes `ivr/listing` to
`this.ivr.ivrList`, and `TenantController` reaches IVRs only by calling
`callTenantApi(db_name, "ivr/upsert", ...)`.

**b. `default-api` does not know the filename before the delete.** Look at the
order above: `filename` is read out of the **response**, after the row is
already destroyed. The request body carries only the uuid — the website sends
`mutateDeleteGreeting(greetingData?.uuid)`. So a pre-check here needs a
`greeting/listing` round trip *as well as* an `ivr/listing` round trip before
the `greeting/delete` round trip.

**c. That makes it three sequential network calls, and racy.** An IVR can be
pointed at the recording between the check and the delete, and the check would
have passed. A guard with a race in it is a guard that will one day be cited as
proof the recording was safe to delete.

**And it guards only the website.** `tenant-api` is reachable directly. A guard
in `default-api` protects exactly one caller.

---

## 3. Why it belongs in `tenant-api`

In `IvrFilesRepository.deleteGreeting`:

- the greeting row — **with its filename** — is **already fetched** for the
  ownership check, so the check costs no extra lookup;
- `ivrs` and `queues` are tables in the **same database**, so the scan is one
  query, not a round trip;
- check and delete can sit in **one transaction**, which removes the race;
- it is the service that **owns the delete**, so it guards **every** caller, not
  just the website.

`tenant-api` already owns the ownership rule (`dist/helpers/mediaOwnership.js`,
`dist/routers/api.js:84-86`). The in-use rule is the same kind of rule, asked at
the same moment, about the same row.

---

## 4. What I needed to write it — all four now supplied or determined

I have **no** live bytes for `tenant-api`. This repository contains no copy of
`IvrFilesRepository` or `IvrFilesController` — `grep -rln "deleteGreeting"`
excluding `.bak` and `.candidate` returns only the `default-api` controller
above and `src/routers/api.ts`, which routes to the handler without containing
it.

| Needed | How it was closed |
|---|---|
| 1. path + md5 of the compiled `IvrFilesRepository` | Supplied: `repositories/IvrFilesRepository.js`, md5 `99813ab2265bf83cc34a76b53c5ee34e`, anchor at `:136`. |
| 2. the whole `deleteGreeting` body | **Not supplied, and not needed.** The guard is prepended as the first statement *inside* the existing body, which is then neither read nor moved. A technique that needed the body would have meant guessing at it. |
| 3. the connection idiom | **Determined from this repository**, not guessed: `backend-patches/tenant-api/running/CallListRepository.js` is a live tenant-api dist file and uses `(0, database_1.default)(tenantDbName)` **20 times**, `initIvrModel(sequelizeInstance)` at `:3304`, and `new HttpException_1.HttpException(422, …)` at `:175`. That last one also answered the error-mapping question, so the guard can return a real **409** instead of a 500. |
| 4. the `ivrs` row shape | From lane B's read of 181, carried in `src/lib/greeting-in-use.ts`: `ivr_option` (array **or** JSON string — both are in the data) plus `greeting_short`, `invalid_sound`, `no_input_sound`, `exit_sound`. Both `ivr_option` shapes are tested. |

**The greetings model is discovered, not guessed.** The guard has to turn
`{ uuid }` into a **file name**, because filenames are what consumers store —
lane B's warning, earned the hard way: *"nothing anywhere holds the library
row's uuid. Matching on uuid would return zero findings for every greeting on
the platform and look like a clean bill of health."* So the patch reads the
target's own `require("../models/…")` lines, requires **exactly one** that looks
like a greetings model, and **refuses** if it finds none or several. A guessed
model name installs a guard that always answers "nothing is using this".

---

## 5. What the guard does, and the two directions it refuses to fail in

| Situation | What happens |
|---|---|
| in use, no acknowledgement | `HttpException(409)` naming the menu and the key a caller presses |
| in use, `confirm_in_use: true` | proceeds — deletion is **never** forbidden outright |
| not in use | proceeds, silently |
| **the scan itself failed** | **proceeds, and logs `GREETING_IN_USE_CHECK_FAILED`** |

That last row is the one worth arguing about, so it is stated rather than
buried. Failing closed would let one bad query make every recording in a company
undeletable — a worse outage than the bug being fixed. But it must never be
mistaken for a clean bill of health, so it logs and never reports "nothing is
using this". An unloaded list reading as an empty one is how a safeguard becomes
a rubber stamp, and a test asserts that exact wording never appears on the
failure path.

Deletion is never refused outright because an admin replacing a recording
deletes the old one a moment later and is right to; a product that forbids it
gets worked around by leaving dead rows in the library forever.

### The commented-out duplicate

`routers/api.js:137` carries a dead copy of the `greeting/delete` route. Lane R
hit this exact shape on `/agent/status` — an anchor matched twice because a dead
copy began with the same text, and it survived only because the dead copy
happened to lack the middleware. That was luck. This patch touches `api.js` not
at all, and counts its own anchor **with comments stripped**, so a commented-out
copy can never be counted or patched. The fixture carries one deliberately and
two checks prove it was seen and excluded.

### The frontend half, and what it does not cover

`docs/LANE-O-COMPANY-RULES-2026-09-20.md`, row 28. The confirmation names the
menus and queues that play the recording before you delete it, and states on
screen that people's own voicemail greetings were not scanned. It is a courtesy;
this patch is the control.
