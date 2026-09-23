# Source twin for the did_numbers / cards tenant scope — and a bigger problem behind it

**Lane K, 20 September 2026.** Read this before anyone rebuilds `default-api`
from source.

---

## 1. The finding that matters more than lane K's own patch

**No source checkout of `default-api` on 215 carries ANY of the security
fixes that are live on 181.** A rebuild from source silently reverts them.

Checked on 215, three checkouts, each with its own control:

| Checkout | `MCM_NUMBER_POOL_V1` | `MCM_LOGOUT_PRIVILEGE_GATE_V1` | control: `deleteDIDNumber` |
|---|---|---|---|
| `/home/ucaas/UCAAS/mcm-repos/default-api/src` | **0** | **0** | 5 files |
| `/home/ucaas/UCAAS/mcm-backend/default-api/src` | **0** | **0** | 5 files |
| `/home/ucaas/votaal/ucaas/default-api/src` | **0** | **0** | 5 files |

The control is the point. `deleteDIDNumber` is found five times in every
checkout, so the search reaches the files and the zeros are real absences, not
a wrong path or a wrong repo. The same two markers are present in the deployed
tree on 181 (`MCM_NUMBER_POOL_V1` in 3 files, `MCM_LOGOUT_PRIVILEGE_GATE_V1` in
1), against an invented marker that returns 0 there.

Read the same thing from the other direction, in one handler:

| | `DidwwControllerOwn.deleteDIDNumber` |
|---|---|
| **Deployed on 181** | `DIDNumber.update(..., { where: scopeCompany ? { did_number, company_uuid: scopeCompany } : { did_number } })` — scoped, with a comment dated 15 Sep 2026 saying why |
| **Source on 215** | `DIDNumber.update(..., { where: { did_number } })` — the hole, as it was before 15 Sep |

**So the consequence is concrete, not theoretical.** A build from today's source
would:

- re-open the cross-tenant number release that was closed on 15 September;
- remove the logout privilege gate that the board records as **Q-2 CONFIRMED,
  the only thing a customer can exploit today** — it is live, and it is live
  only as compiled bytes;
- remove whatever else has been hot-patched into `dist` and never written back.

**This is not lane K's to fix** — it is a repository and release-process
problem spanning every lane that has ever hot-patched `dist`. It is written
here because lane K is the lane that found it, and because it changes what
"deployed" is worth on this platform. It belongs on the board as its own row.

---

## 2. Why lane K did not write a TypeScript twin

The prior tenant-scoping lane shipped `src-twin-site-tenant-scope.diff` beside
its dist patch. Lane K deliberately did not, and the reason is section 1: the
TypeScript source is not a twin of the running build, so a diff generated
against it would be a diff against a different program. Applying it would
produce a file that compiles and that quietly reverts the 15 September fix in
the same breath as adding lane K's.

Writing a diff that looks authoritative and is not is the exact failure this
project keeps having. So instead, the TypeScript change is written out below as
instructions, to be applied by whoever reconciles source with dist — as part of
that reconciliation, not before it.

---

## 3. The TypeScript change, when source and dist are reconciled

All line numbers are `src/…` in `/home/ucaas/UCAAS/mcm-repos/default-api` as of
commit `97553ab`. Marker to carry through: `MCM_TENANT_SCOPE_DID_V1`.

### `src/controllers/DID/DidController.ts`

1. **`release`** (~line 385). Take `company_uuid` from `req.auth`. Add a scoped
   ownership read before the write and return 404 when it finds nothing; add
   `company_uuid` to the update's `where`.

   Use an explicit pre-read rather than Sequelize's affected-row count. MySQL
   reports **changed** rows, not **matched** rows, unless the connection sets
   `foundRows`, and `src/config/database.ts` does not set it — so releasing a
   number whose routing is already `null` would return 0 and be wrongly refused.

2. **`callForwarding`** (~line 757). Add `company_uuid` to the `DIDNumber.findOne`
   pre-read **and** to the `DIDNumber.update` `where`. The pre-read is what
   refuses; the scoped write is what keeps the hole shut if a later edit drops
   the pre-read.

3. **`callForwarding`** (~line 789) and **`removeForwardCallAction`** (~line 1141).
   Add `company_uuid` to the `User.update({ caller_id: null })` `where`. These
   match on the digits of a phone number across the whole `users` table.

4. **`removeForwardCallAction`** (~line 1100). Add `company_uuid` to the
   `DIDNumber.findOne` pre-read.

5. **Leave `setDefaultDid` alone.** Its `where: { uuid }` takes `uuid` from
   `req.auth`, not from the request body. It looks like the others to a grep and
   is not one of them.

### `src/controllers/Ai/AIController.ts`

6. **`addDidToReceptionist`** (~line 6188). Add a scoped `DIDNumber.findOne`
   ownership read, return 404 when it finds nothing, and add `company_uuid` to
   the update's `where`. `AiMongoService.findAgent` already scopes the agent;
   the number was never scoped.

### `src/controllers/DID/DidwwControllerOwn.ts`

7. **`deleteDIDNumber`** (~line 1595). Two changes, and the first one is a
   **restoration, not an addition**: bring the 15 September `company_uuid` scope
   on the `DIDNumber.update` back from the deployed build. Then add
   `company_uuid` to the `User.update({ caller_id: null })` below it, which was
   missed at the time.

### `src/controllers/Card/CardController.ts`

8. **`deleteCard`** (~line 223). Add `company_uuid` to `Card.destroy`, matching
   the scoped `findOne` above it and the scoped `setPrimary` update above that.

---

## 4. What must be re-run after any rebuild

    node backend-patches/default-api/tests/tenant-scope-did.table.test.cjs <new-dist> <old-dist>

It loads the real compiled controllers and reads the WHERE clause each handler
hands to Sequelize, so it works against a freshly built `dist` exactly as it
works against a hot-patched one. If the rebuild has reverted the scope, the
table says so.
