# Source twin — the office-transfer endpoint

**A dist patch with no source twin is how this project lost its source.** This
file is the other half of `patch_person_office_transfer.py`: what has to change
in the TypeScript so the next `tsc` build emits the same thing the patch
installs, rather than silently undoing it.

The backend source is **not in this repository**. It is on 215 at
`/home/ucaas/UCAAS/mcm-repos/default-api`, whose remote is **Bitbucket**
(`bitbucket.org:mycountry/default-api`), not GitHub. Nothing here can be
committed there from this repo, so this file is the instruction, and the two
`.js` files beside it are the reference implementation.

Nothing below has been applied to the source tree. It is written, not done.

---

## 1. `src/helpers/personOfficeTransfer.ts` — NEW

The decision. Its behaviour is **already tested in this repository**, in
`src/lib/person-transfer.ts` (the "LANE P — THE ENFORCEMENT HALF" section) with
269 assertions in `tests/person-transfer-test.cjs`.

`personOfficeTransfer.js` beside this file is that logic as CommonJS, and it is
**proved equal case by case** by
`backend-patches/default-api/person-office-transfer/tests/parity.test.cjs` —
60 assertions over 36 named branches, wired into `npm run test:core`, with a
negative control so a broken comparator cannot make the suite pass silently.

**To write the TypeScript:** transliterate `personOfficeTransfer.js`, adding the
types. The exported names and their behaviour must not change, because the
parity test compares them by name. If the two ever disagree, **the TypeScript in
`src/lib/person-transfer.ts` is right and the twin is wrong** — it is the one
with the tests behind it.

Keep the marker line. `patch_person_office_transfer.py` looks for
`MCM_PERSON_OFFICE_TRANSFER_V1` in the route file, and the helper carries it so
a reader of the dist can find where it came from.

## 2. `src/controllers/PersonOfficeTransferController.ts` — NEW

The handler. `PersonOfficeTransferController.js` beside this file is a straight
transliteration target: it is already plain modern JavaScript — `async`/`await`,
no `__awaiter` wrapper, no TypeScript-only syntax — so the `.ts` is the same
file with types on the parameters and the locals.

Two things about it that are decisions rather than style, and must survive being
rewritten:

- **The audit row is written inside the transaction**, by raw SQL, not by the
  `AuditTrail` middleware. The middleware writes after `res.finish` and does not
  await, so a row written that way is not a ledger — and the idempotency check
  reads this row. This is also why the route is **deliberately not added to
  `PEOPLE_RULES`**: it records itself, and the middleware would record it twice.
- **The person's row is written last**, with `site_uuid` in the `WHERE`. That is
  a compare-and-swap, and it is what makes a concurrent transfer lose instead of
  overwriting.

## 3. `src/routers/userRoute.ts` — ONE inserted block

Immediately after the existing `/update/:uuid?` route:

```ts
/* MCM_PERSON_OFFICE_TRANSFER_V1
   Moving a person to another office. An ACTION, not a field on /update. */
import PersonOfficeTransferController from "../controllers/PersonOfficeTransferController";

userRoute.post(
  "/office-transfer/:uuid",
  AuthMiddleware,
  RequireAdminRole,
  RequirePermission(`${PEOPLE}.edit`, { target: (req) => req.params?.uuid }),
  catchErrors(PersonOfficeTransferController.transferOffice),
);
```

In the source the import goes at the top with the others; the compiled block
keeps its `require` beside the route only because that is where the patch can
insert it against a single anchor.

## 4. `src/controllers/UserController.ts` — **NOT TOUCHED, and it must stay that way**

`site_uuid` is missing from `update`'s ten-key destructure at the compiled
`:1469`, which is why the Location dropdown today posts an office the server
reads and discards while still answering *"User details updated successfully."*

**Do not fix it there.** Adding the eleventh key would make the office save and
would give this platform a transfer with no authorization of the destination, no
audit entry, and no transaction across the three rows an office lives in. The
finding stands as the evidence that no transfer path exists; the fix is this
endpoint.

What `UserController.update` should do instead is **refuse**, so the screen
stops lying while the new endpoint is not yet wired to it. That is a change
inside a file another lane owns this cycle, so it is written out here rather
than applied — see `HANDOVER-update-refusal.md` beside this file.

---

## What is proved, and what is not

| | |
|---|---|
| The decision matches the tested module | **Proved** — 60 parity assertions, wired into `test:core` |
| The patch is idempotent and reversible | **Proved** — rehearsed on a byte-identical copy of the live `userRoute.js` (`ac41dd7ede656e708d5925be91fea952`): check → apply → apply again (no-op) → rollback byte-identical |
| Every file is valid JavaScript | **Proved** — `node --check` on each, before install |
| The endpoint answers correctly over HTTP | **NOT proved.** Nothing has been applied to 181 and nothing has been restarted. No request has ever reached this code |
| The transaction behaves as intended under MySQL | **NOT proved.** No write has been executed anywhere |
