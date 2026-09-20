# The greeting in-use check: which service it belongs in, and why I did not patch the one I was given an anchor for

**Status: OPEN. No patch written. This is a decision with its evidence, and a
precise request for what would let me write one.**

I was given an anchor in `default-api`. Following the evidence, **the check
belongs in `tenant-api`**, and patching `default-api` would have produced a
guard that is racy, incomplete, and wrong about where the data lives. Writing it
anyway because that is where the anchor pointed is the failure mode this
programme exists to remove, so I stopped and wrote this instead.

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

## 4. What I would need to write it

I have **no** live bytes for `tenant-api`. This repository contains no copy of
`IvrFilesRepository` or `IvrFilesController` — `grep -rln "deleteGreeting"`
excluding `.bak` and `.candidate` returns only the `default-api` controller
above and `src/routers/api.ts`, which routes to the handler without containing
it.

To write a patch to this standard I need, from the **running** file on 181:

1. the path and md5 of the compiled `IvrFilesRepository` (or wherever
   `deleteGreeting` actually lives — it was **not** where the first anchor
   said);
2. the whole `deleteGreeting` function body, so the insertion point, the error
   shape and the transaction handling are read rather than guessed;
3. one existing query in the same file that reads another table, with its
   import, so the new query uses the connection idiom already there;
4. the `ivrs` row shape as that service sees it — specifically whether
   `ivr_option` is a JSON column or a joined table, because the scan differs.

With those four I can write it, prove it the way the timezone patch is proven,
and hand it over.

---

## 5. What was shipped instead, and what it does not cover

The **frontend** guard is built and tested — see
`docs/LANE-O-COMPANY-RULES-2026-09-20.md`, row 28. Before deleting, the
confirmation names the phone menus, call queues and company slots that play the
recording, and says what a caller will hear. It refuses nothing.

**It is a courtesy, not a control.** Anything calling the API directly still
deletes an in-use recording with no check at all, exactly as before. The
confirmation also states on screen that people's own voicemail greetings were
not scanned. A safeguard that overstates what it looked at is worse than none.

**Recommendation:** treat the server-side check as OPEN and give it to whoever
owns `tenant-api`, with the four items above collected first.
