# Source twin for mcm:disposition-reads:v1

A dist patch with no source twin is how this project lost its source in the first
place. This file is the twin's instructions, deliberately **not** applied yet.

## Why it is not applied

`/home/ucaas/UCAAS/mcm-repos/campaign-api` (Bitbucket, on 215) carries another
builder's in-flight dialler work — `git log` shows five recent dialler commits,
and the CC-1 occupancy work is live in `agentDay`/`agent-day` right now. The rule
is one builder per file. Folding this twin in is a **joint** step with that
builder, not something to do around them.

It is also not a straight copy: the checkout is **behind** what runs. It contains
no agent-day and no workforce code, both of which are live on 181 (board P0-16,
audit N9). Anyone reconciling source with production must do that job properly,
and this twin should ride along with it rather than pretend it is done.

## What to add, when that happens

### 1. `src/services/dispositionReads.ts` — new file

Take `dispositionReads.module.js` from this directory and change only the module
header. Everything below `const OBJECT_ID = ...` is already valid TypeScript-
compatible JavaScript and needs no edit.

Replace:

```js
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.generalSummary = void 0;
exports.generalSingleSummary = void 0;
exports.queueWrapupSummary = void 0;

const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
const DatabaseManager_1 = __webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts");
const BaseTenantRepository_1 = __webpack_require__(/*! @/repositories/BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
const ResponseModel_1 = __webpack_require__(/*! @/base/ResponseModel */ "./src/base/ResponseModel.ts");
```

with:

```ts
import { Request, Response } from "express";
import { Types } from "mongoose";
import DatabaseManager from "@/config/DatabaseManager";
import { BaseTenantRepository } from "@/repositories/BaseTenantRepository";
import { ResponseModel } from "@/base/ResponseModel";
```

and then, mechanically:

| In the JS | In the TS |
|---|---|
| `mongoose_1.Types.ObjectId` | `Types.ObjectId` |
| `DatabaseManager_1.default.getInstance()` | `DatabaseManager.getInstance()` |
| `BaseTenantRepository_1.BaseTenantRepository` | `BaseTenantRepository` |
| `ResponseModel_1.ResponseModel` | `ResponseModel` |
| `exports.generalSummary = generalSummary;` etc. | `export const generalSummary = ...` |

Types: `request` is `Request & { user: IUser }`, `response` is `Response`.
`request.user` is what `Auth` leaves behind.

### 2. `src/routes/api.ts` — three lines

After the existing `notes/list` line:

```ts
import { generalSummary, generalSingleSummary, queueWrapupSummary } from "@/services/dispositionReads";
...
this.router.post(`${this.path}disposition/general-summary`, Auth, asyncHandler(generalSummary));
this.router.post(`${this.path}disposition/general-single-summary`, Auth, asyncHandler(generalSingleSummary));
this.router.post(`${this.path}notes-disposition/summary`, Auth, asyncHandler(queueWrapupSummary));
```

**No Joi schema.** Deliberate — see the README.

### 3. default-api source twin

`/home/ucaas/UCAAS/mcm-repos/default-api`:

- `src/controllers/Campaign/campaignController.ts` — two forwards,
  copied from the existing `dispositionList` method, endpoint strings
  `disposition/general-summary` and `disposition/general-single-summary`.
- `src/routers/campaignRoute.ts` — two `campaignRoute.post(...)` lines with
  `RequirePermission("campaign.action.summary", mcmShadow)`.
- `src/controllers/CallQueue/CallQueueControllerNew.ts` — one forward,
  `summaryCallNotesDisposition`, endpoint `notes-disposition/summary`.
- `src/routers/callQueueRoute.ts` — one `callQueueRoute.post(...)` line.

The compiled forms are in `backend-patches/default-api/disposition-reads/patch_gateway_disposition_reads.py`
as `CTRL_INSERT`, `CAMP_ROUTE_INSERT`, `QCTRL_INSERT` and `QROUTE_INSERT`.

## While it is only a dist patch

Anyone who rebuilds campaign-api or default-api from source **removes these three
reads**, and the Disposition Logs screen goes back to calling nothing. That is
true of the 63 other dist patches in this repository too. It is the standing cost
of P0-16 and the reason to close it.
