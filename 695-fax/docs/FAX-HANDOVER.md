# Fax: handover for a developer bringing it into another project

Written 5 Oct 2026 on branch `fax/complete-build`. This page is the entry point.
It says what fax is on this platform, what the branch holds, where each change
is and what it does, what data and settings it uses, how to bring it into
another project in order, how to test it, and what is still open. It does not
repeat the existing documents; it links them:

| Document | What it is |
|---|---|
| [FAX-LICENCE-MODEL.md](FAX-LICENCE-MODEL.md) | The model: fax sold as a per-line licence, where every figure lives, the rules |
| [FAX-V2-CONTRACT.md](FAX-V2-CONTRACT.md) | Round 2 contract between portal, default-api and sms-api: send once, settlement by the carrier's page count, unread, filters, Send again, release |
| [FAX-ROUND-3.md](FAX-ROUND-3.md) | Round 3 as built: numbers' safety and life (A, N), arrival notice (B), fax history (C), cover page (D), plans and add-ons wiring (W), security pass (S, SR, Z, R), the switches |
| [FAX-ROLLOUT-RUNBOOK.md](FAX-ROLLOUT-RUNBOOK.md) | How each round went live on 695, in order, with back-out |
| [BACK-OFFICE-PLANS.md](BACK-OFFICE-PLANS.md) | The back office's screens and the admin API they need (Fax lines, add-ons per plan) |
| [TESTING-695.md](TESTING-695.md) | The manual test plan (sections C to X are fax, numbers and back office) |
| [DEPLOYMENT.md](DEPLOYMENT.md) | How a change reaches 695 (branches, deploy script, backend patch scripts) |

Rule ids such as A4, F7, N9 or W4 below are the ones in `FAX-ROUND-3.md`, and
the code's own comments use the same ids.

**Who this is for.** A developer of a sister platform from the same code
lineage: a React/Vite tenant portal like this one, a Node `default-api`, a Node
`sms-api` and an admin portal. Your code may differ in places, so every change
below is described by what it does and where (class, method, route), not only
by file.

**The one thing to know first.** On 695, `default-api` exists only as compiled
JavaScript. Every default-api change in this branch is a Python script
(`patch_dist.py`) that edits the compiled files by exact text, plus plain-JS
helper files it copies into `dist/helpers/`. If your default-api has
TypeScript source, you make the equivalent change in source, by hand, using
the tables in section 3.3; the helper files are plain CommonJS and can be
brought over almost as they are. The `sms-api` fax module, in contrast, is real
TypeScript source and is copied in.

---

## 1. What fax is here

### 1.1 The model

Fax is not part of a seat plan. It is sold as a **fax-line licence**, a
recurring add-on (the `fax` row of `addon_catalogue`, `per = number`), the way
Dialpad sells it. A company admin buys licences; a licence is **used** when a
dedicated fax-only number is given to one person, and is **spare** again when
that number is released. Only a licence that continues (ACTIVE) can carry a new
line: `spare = continuing - consumed` (A4). Licences are billed whether used or
not, renew with the plan, and stop at the end of the period. Each line includes
a number of pages a month (per line, not pooled); pages beyond that are charged
per page from the company's credits or wallet at the plan's FAX rate card. A
plan with no fax rate card is not sold fax at all (A6). Every price, allowance
and limit is a database row the provider edits; no figure is typed into code,
and a figure that is not set is shown as "not set", never as 0.

The full model and its rules: [FAX-LICENCE-MODEL.md](FAX-LICENCE-MODEL.md).

### 1.2 The flows

| Flow | Started from | default-api | sms-api | Carrier / payments | Written |
|---|---|---|---|---|---|
| Buy a licence | Billing > Add-ons, the fax card; or inside "Add a fax line" when none is spare | `GET /api/company-addon/catalogue`, `POST /api/company-addon/quote`, `/buy` (`CompanyAddonController`; permission `billing.action.change_plan`) | - | Stripe PaymentIntent. Recorded in the same request when the intent has `succeeded`; otherwise by the Stripe webhook `POST /api/payment/webhook/payment-status` | `company_addons` row (`addon_id = 'fax'`), `billings` |
| Add a line | People, a person's row, "Add a fax line"; Numbers, "Add fax line"; the Add-ons fax card | `POST /api/fax/licence`, `/available-did-numbers`, `/reserve-did-number`, `/assign-line` (`FaxController.assignFaxLine`; permissions `virtual_numbers.action.buy` and `virtual_numbers.action.assign_number`; one line at a time per company under a MySQL `GET_LOCK`) | - | Telnyx number order on the fax application (`telnyx_fax_connection_id`); the number is waited for, then recorded; if recording fails it is given straight back | `did_numbers` row: `is_fax_enabled = 1`, `monthly_cost = 0`, `features = ["fax"]`, one `user_uuid` |
| Move a line | Numbers, the fax row, Reassign | `POST /api/fax/reassign-line` (changes `user_uuid` only, saved through the model so its hooks run) | - | - | `did_numbers.user_uuid` |
| Send | Inbox > Fax > composer | `POST /api/fax/send` (`FaxController.sendFax`): the line must be the caller's, at most `fax_max_pages_per_fax`, no-rate-card plan refused (A6), claims included pages, charges only the pages beyond, gives the claim back if the charge or send fails; carrier credentials go in the `x-fax-carrier` header (F7) | `POST /api/v1/fax/send`: idempotency claim, line ownership, document address check, Telnyx `POST /faxes`, record | Telnyx fax API | MongoDB `fax_messages`, `fax_threads`, `fax_send_claims`, `fax_allowances`; the company's credits / wallet |
| Receive | Telnyx event | `POST /api/fax/webhook/inbound` (signature check `TelnyxWebhookAuth`, then `handleInboundFaxWebhook`); answers the carrier a bare `{ "success": true }`, or a bare 503 when the event could not be settled (H1); tells the line's person by socket event `fax_received` and e-mail (B1) | `POST /api/v1/fax/webhook/inbound`: status, stores the received PDF through default-api's internal upload, unread +1, `first_received` | Telnyx webhook | MongoDB; a notification |
| Settle | The final event of a sent fax | Acts on the `billing` answer: `refund` (`rollbackFaxUsage`) or `charge` (`reserveFaxUsage`; on no balance logs `FAX_SETTLEMENT_SHORTFALL` and still answers 200) | Decides once, atomically, from the carrier's `page_count`; gives allowance pages back itself | - | balance; `settledPages`, `settledCost` on the fax |
| Read | Inbox > Fax (conversations, a conversation, filters, unread); Billing > Licences & resources > Fax (usage and History) | `POST /api/fax/to-number-list`, `/list`, `/usage`, `/ledger`, `/did/number/assigned` | `fax/to-number-list`, `fax/list` (page 1 without `peek` clears unread), `fax/usage`, `fax/ledger` | - | unread count |
| Release a line | Numbers, the fax row, Release | `DELETE /api/did/delete-did/:did_number` (permission `virtual_numbers.action.release`): out of service at once, kept 30 days, licence spare again; Undo is `POST /api/did/undo-release/:uuid`; the nightly job (02:30 UTC) then finds the number at Telnyx by its number and deletes it by the id Telnyx answers with (N9) | - | Telnyx number delete | `did_numbers.deleted_at`, then archived to `deleted_did_numbers` |
| Remove a licence | Billing > Add-ons, Stop | `POST /api/company-addon/cancel`: ends with the period; refused while it would leave fewer licences than lines ("Release a fax line first.") | - | - | `company_addons.status = CANCELLED`, `ends_at` |
| Renew | Nightly renewal job (00:10 UTC) | `AddonRenewal.chargeHeldAddons`: a licence the plan includes is charged 0 and its switch put back (W3) | - | Stripe; later payments depend on Stripe's webhooks reaching this deployment (section 6) | `billings` |
| Ageing | Nightly job (02:30 UTC) | Number ageing (built, not installed): a released **call** number that came from the platform's own stock is not given back to the carrier, ages 45 days and is put back on sale. **Fax numbers are not affected**: they are still given back to Telnyx after 30 days | - | - | `did_inventory` (`released`, then `free`) |

### 1.3 Who owns what

| Part | Owns | Does not own |
|---|---|---|
| Tenant portal (`src/`) | The screens and their words; the PDF's page count (`src/lib/pdf-page-count.ts`); the cover page, drawn in the browser with `pdf-lib`; the send's idempotency key; the History CSV, built in the browser | Any figure. Price, allowance, limits, costs all come from the server and are printed as sent |
| default-api | Money (charge, refund, settlement charge), licences and capacity, permissions, number rows, ordering and releasing numbers at Telnyx, receiving and checking carrier webhooks, notifications, plans and add-ons wiring | The fax history and unread counts |
| sms-api | The carrier send call, the fax history (MongoDB), unread counts, the idempotency claim, the included-page count, the settlement decision, storing received PDFs | Money; it tells default-api what is owed or owed back |
| Telnyx | The numbers on the deployment's fax application, sending and receiving, events with the page count | - |
| Stripe | Licence payments | - |
| Admin portal (`admin-portal/`) | The provider's settings: the `fax` add-on row, its per-plan states, rate cards; a read-only Fax Lines view; Plans, Add-ons by plan, a company's Plan Details, Number Stock | Assigning or releasing lines (the tenant does that) |

The request path: portal -> `POST /api/fax/*` on default-api -> default-api adds
what it knows (rate, charge, receiver, carrier credentials in a header) and
forwards to sms-api at `/api/v1/fax/*`, authenticated with the shared internal
secret. Carrier events reach default-api first, which checks the signature and
forwards them.

---

## 2. What this branch contains

### 2.1 The merges

`fax/complete-build` is `origin/develop` at `e55f629a` with three merges, all
conflict-free:

| Merge commit | Brings | Branch tip merged |
|---|---|---|
| `08226a02` | `feature/fax-round-3`: the server side in `server/services-104/` - the sms-api fax module, the default-api patches (round 3, plan wiring, number ageing, log redaction, back-office API rounds 1 and 2) | `ee3f184d` |
| `3ddefe72` | `release/portal-security-2`: the tenant portal's security work and the round-3 fax test-run page | `f7afc176` |
| `aa455a0e` | `feature/back-office`: the super-admin portal source under `admin-portal/`, with Fax Lines and the fax add-on settings | `a5092ea5` |

Much of the tenant portal's fax code was already on `develop` before these
merges (rounds 1 to 3 were published from it on 1 and 2 Oct 2026). The branch
holds all of it; `scripts/fax-handover/fax-files.sh` lists it (section 3.7).

### 2.2 Live on 695, or built and not installed

Read on 5 Oct 2026 without changing anything: the markers in
`/var/www/prod/default-api/dist` and `/var/www/prod/sms-api/dist`, the cut
line each patched file ends with, the backup stamps the installers leave
(`*.bak-<name>-YYYYMMDD-HHMMSS`, UTC), the report-only runs of each installer on
this branch, `/var/www/admin-695/dist.installed-from` and the portal's
`/version.json`.

| Component | Marker / evidence | State on 695 |
|---|---|---|
| sms-api fax module (rounds 1-3, its request-log redaction and error-answer changes) | `x-fax-carrier`, `fax/ledger`, `MCM_FAX_LOG_V1` in the bundle; the report-only install run says the source "rebuilds to exactly the running bundle" and the build with this branch's module is the same bytes; the module's source files are identical to the installed source | **Live.** Last installed 3 Oct 2026 about 05:38 UTC (the bundle before it kept as `index.js.bak-fax-20261003-053609`) |
| default-api: fax purchase rules | `MCM_FAX_PURCHASE_RULES_V1` (5 files), `_V2` (2 files) | **Live** since 1 Oct 2026 (12:27 and 12:51 UTC) |
| default-api: settlement and release | `MCM_FAX_SETTLEMENT_V1`, `MCM_FAX_RELEASE_V1`, `MCM_FAX_RELEASE_V2` | **Live** since 2 Oct 2026 05:04 UTC |
| default-api: fax licence | `MCM_FAX_LICENCE_V1` (6 files); helpers at `MCM_FAX_LICENCE_V2` | **Live** since 2 Oct 2026 05:04 UTC; V2 helpers since 14:31 UTC (installed by round 3) |
| default-api: round 3, with plans and add-ons wiring | `MCM_NUMBERS_ROUND3_V1` (45 patched files + 10 helpers), cut `ddf3913f18a2` | **Live** since 2 Oct 2026 14:31 UTC; the live cut is this branch's cut |
| default-api: log redaction follow-up | `MCM_LOG_REDACTION_V1` (12 files), cut `b06d44a05efd` | **Live** since 3 Oct 2026 05:32 UTC; same cut as this branch |
| default-api: plan-id fix | `MCM_PLAN_ID_V1` (3 files), cut `d27a5cc6c46b` | **Live** since 2 Oct 2026 14:11 UTC; same cut |
| default-api: back-office API round 1 | `MCM_BACK_OFFICE_API_V1` (10 files), cut `22b8deea0512` | **Live** since 2 Oct 2026 14:42 UTC, same cut. But its four helper files in this branch (`backOffice.js`, `backOfficeStore.js`, `BackOfficeController.js`, `faxLinesRoute.js`) are newer than the live ones: they carry round 2's content and go on with round 2 |
| default-api: back-office API round 2 | `MCM_BACK_OFFICE_API_V2` | **Built, not installed** (0 files carry it; report-only run says "would patch" 3 files and "would install" the 4 helpers) |
| default-api: number ageing | `MCM_NUMBER_AGEING_V1` | **Built, not installed** (report-only run: "would patch" `CronController.js` and `app.js`, "would install" 2 helpers) |
| default-api: SMS internal auth (prerequisite) | `MCM_SMS_INTERNAL_AUTH_V1` in `services/SmsApiService.js` | **Live** (1 Oct 2026) |
| default-api: Telnyx webhook signature check (prerequisite, not in this branch) | `middlewares/TelnyxWebhookAuth.js` | **Live**; `TELNYX_WEBHOOK_MODE=enforce` since 2 Oct 2026 08:11 UTC per the runbook |
| Log rotation | `/etc/logrotate.d/mcm-pm2-logs`, `/etc/cron.daily/mcm-service-logs` | **Live** (2 Oct 14:31 UTC; the daily job rewritten 3 Oct 06:16 UTC). The report-only run finds both in place. Whether `--scrub-old --apply` was run after 00:00 UTC: not verified |
| `retire-released-stock.sh` (one-off) | its backup files in `/var/backups/mcm-retire-released-stock/` | Run with `--apply` on 2 Oct 2026 14:27 UTC; whether its transaction committed: not verified here |
| Tenant portal fax screens | `/version.json` | **Live** as of develop `e55f629a` (the live staging build `ec106115`, built 5 Oct 05:08 UTC, contains it). **Not live:** what the two portal merges add - the tips `ee3f184d` and `f7afc176` are not in the live build. For fax that is the round-3 test-run page update (`scripts/fax-test-run/`, `src/pages/admin-settings/fax-test-run/`), the History CSV rule in `src/lib/fax-ledger.ts`, and the portal security changes |
| Back office (admin portal) | `/var/www/admin-695/dist.installed-from`: commit `a5092ea5`, installed 5 Oct 2026 06:28 UTC | **Live**: the tip of `feature/back-office` merged here. Its Fax Lines "licence included" wording (TESTING-695 BO-10) needs back-office API round 2, which is not installed |

### 2.3 The foundations fax stands on

This matters most for porting. The fax work was built on a default-api and
sms-api that already had the pieces below. In this lineage they came from the
original code and from earlier patches kept on `origin/main` under
`backend-patches/`. Check your project has each (section 7, step 0).

**Two of those earlier patch folders are now copied into this branch,
unchanged from `origin/main` (last changed there 24-28 Sep 2026):**
`backend-patches/fax-hardening/` (sender ownership, the Telnyx webhook
signature check, raw-body capture, the unique active number, the purchase
failure e-mail) and `backend-patches/addon-catalogue/` (the add-on tables,
models, admin routes and the `fax` row). They are reference copies of what
695's API already carries: on 695 they are live, so do not re-apply them
there. In another project, read each folder's `README.md` before applying.
The other pieces below are in the original code, not in any patch folder;
where the table says `origin/main:backend-patches/...` for one of the two
copied folders, the same files are now at that path in this branch.

| Piece | What fax needs from it | Where it was in this lineage |
|---|---|---|
| `FaxController` and `/api/fax/*` routes as they were before these patches | `sendFax`, `faxToNumberList`, `faxList`, `faxAssignedNumberList`, `faxDidCountryList`, `forFaxAvailableDidNumbers`, `reserveFaxDidNumber`, `buyFaxDidNumber`, `handleInboundFaxWebhook`, `handleFaxFailoverWebhook`, `reserveFaxUsage`, `rollbackFaxUsage`, `getFaxRate`; `TelnyxService` (`availableDidNumbers`, `buyFaxDidNumber`, `releaseFaxDidNumber`); `CommonHelper.getTelnyxDetails` | original default-api |
| Sender ownership check (`MCM_FAX_SENDER_OWNERSHIP_V1`) | send refuses a line that is not the caller's company's and fax-enabled | `origin/main:backend-patches/fax-hardening/apply-sender-ownership.sh` |
| Telnyx webhook signature check | `middlewares/TelnyxWebhookAuth.js` (Ed25519 over the raw body and `telnyx-timestamp`; `observe` / `enforce`), `helpers/TelnyxWebhookVerifier.js`, and `req.rawBody` captured in `app.js` | `origin/main:backend-patches/fax-hardening/` (02 and 03). Its test is in this branch: `tests/telnyx-webhook-verifier-test.cjs` with a committed bundle |
| Add-on catalogue | tables `addon_catalogue`, `addon_plan_overrides`, `company_addons`; models `AddonCatalogueEntry`, `AddonPlanOverride`, `CompanyAddon`; `helpers/AddonCatalogue.js`, `helpers/AddonRenewal.js`; `CompanyAddonController` (catalogue, list, quote, buy, cancel); the admin add-on routes (`/api/admin/addon/list`, `upsert`, `delete`, `change-status`); the `fax` row | `origin/main:backend-patches/addon-catalogue/` (with `02-add-fax-addon.sql`) |
| Fax country list | the endpoint `/api/fax/did/country/list` (`FaxController.faxDidCountryList`, reading the country table). It does not need `fax_number_coverage` (a table that came with `origin/main:backend-patches/fax-coverage-p1/`; the live code on 695 does not read it): the offer is fixed to US local in code, by `helpers/faxPurchaseRules.js` on the server and `src/lib/fax-offer.ts` in the portal | original default-api |
| Permissions | `middlewares/PermissionGuard` (`RequirePermission`, `PERMISSION_ENFORCE`), `PermissionTreeService`, role trees carrying `virtual_numbers.action.buy`, `.assign_number`, `.release` and `billing.action.change_plan` | original default-api |
| Numbers | `models/DIDNumber.js` with its owner hooks (`lib/numberOwner.js`, fills `owner_type` / `owner_uuid`) and a unique active-number constraint; `deleted_did_numbers`; `did_inventory` (the platform's stock); `CronController.cleanupDeletedDIDNumbersCron`; the 30-day soft release with `GET /api/did/pending-release` and `POST /api/did/undo-release/:uuid` | original default-api and earlier patches |
| SMS service plumbing | sms-api's `SmsAuth` (internal secret `PRIVATE_CALL_SECRET` in `x-secure-code`); default-api's `SmsApiService` sending that header (`apply-sms-internal-auth.sh`, in this branch); sms-api reaching MySQL (`fix-sms-api-mysql.sh`, in this branch) and MongoDB | original services + this branch's two scripts |
| Media service | `POST /api/media/upload/url` (the composer gets a PUT address for the PDF), `/api/media/direct/<company>/fax/<file>` (the address the carrier fetches, no sign-in), and the internal `POST /api/media/direct/upload/url` sms-api uses to store a received PDF | original default-api / media service |

---

## 3. File manifest by layer

`bash scripts/fax-handover/fax-files.sh` prints every file below, grouped the
same way, plus every shared file that mentions fax and how many of its lines
do (section 3.7).

### 3.1 Tenant portal

**Fax-only files**

| File | What it does |
|---|---|
| `src/lib/fax-licence.ts` | Reads `POST /api/fax/licence`; decides what "Add a fax line" does (`faxLineStep`: not on sale / spare / buy one / at limit / cannot buy); waits for a bought licence to appear (`waitForFaxLicence`); the licence facts shown on cards |
| `src/lib/fax-line-capacity.ts` | `FAX_ADDON_KEY = 'fax'`; held / consumed / spare as the server counts them, and their sentence. Never invents a 0 |
| `src/lib/fax-billing.ts` | Allowance: usage rows for Billing, the warning at four fifths (`ALLOWANCE_WARN_AT`), what the composer says about included pages. Every figure from `/api/fax/usage` and `/api/fax/licence` |
| `src/lib/fax-idempotency.ts` | The send's `idempotency_key`: same key while from, to and document stay the same; new after success, on change, and for Send again; "Already sent - not sent again." |
| `src/lib/fax-thread.ts` | Words and request bodies of a conversation: filters (All, Sent, Received, Failed, with `peek`), settled cost and pages, failure sentence from `failureReason` with the carrier's `failureDetail` in small print, Send again, in-flight detection |
| `src/lib/fax-arrival.ts` | Saying "New fax from <number>" once per fax, whichever of the socket push `fax_received`, the bell and the 30-second refresh sees it first |
| `src/lib/fax-ledger.ts` | The History: request body, reading the answer, filters, paging, CSV built in the browser (spreadsheet-formula cells written as text) |
| `src/lib/fax-cover-page.ts` | What a cover page says, printable characters, line wrapping, page count including the cover, the remembered on/off choice |
| `src/lib/fax-cover-pdf.ts` | Draws the cover as page 1 of the uploaded PDF with `pdf-lib`, loaded only when a cover is wanted |
| `src/lib/fax-offer.ts` | Fax numbers are US local only (`FAX_COUNTRY_ISO = 'US'`, type local), whatever the country list endpoint returns |
| `src/lib/fax-test-run.ts` | Where the hand-run test page may be shown (not production) and how it is framed |
| `src/lib/pdf-page-count.ts` | Reads the PDF's page count in the browser (the billed page count; the carrier's count settles it later). Used only by fax |
| `src/hooks/use-my-fax-lines.ts` | The signed-in person's fax lines (`POST /api/fax/did/number/assigned`). Having a line is what gives somebody the Fax tab - not a role tick-box |
| `src/hooks/use-fax-arrival-push.ts` | Listens for the socket event `fax_received` and refreshes the conversations |
| `src/pages/inbox/fax-content.tsx` | A conversation: faxes, filters, status words, failure, settled cost, Send again, polling while a fax is on its way |
| `src/pages/inbox/send-fax-modal/index.tsx` | The composer: upload (`POST /api/media/upload/url` then PUT; the document address is `<VITE_API_BASE_URL>/api/media/direct/<company>/fax/<file>`), page count, cover page, allowance sentence, `idempotency_key`, `fileName`, send |
| `src/pages/inbox/use-fax-conversations.ts` | The line's conversations and unread total, one shared query; the 30-second refresh while the Fax tab shows |
| `src/pages/directory/add-fax-line-dialog.tsx` | "Add a fax line": reads the licence, uses a spare one (`/api/fax/assign-line`) or sells one first through the add-on purchase, then adds the line |
| `src/pages/admin-settings/numbers/number-list/reassign-fax-line-dialog.tsx` | Changes whose line it is (`/api/fax/reassign-line`); `assign_to_user_uuid: null` unassigns |
| `src/pages/admin-settings/billing/plan/fax-usage/index.tsx` | Billing > Licences & resources > Fax: each line's pages used of included, warning, overage and cost |
| `src/pages/admin-settings/billing/plan/fax-usage/fax-history.tsx` | Billing > Licences & resources > Fax > History (`/api/fax/ledger`), filters, paging, Download CSV |
| `src/pages/admin-settings/fax-test-run/index.tsx`, `page.generated.html` | The hand-run test plan (156 cases), shown in a same-origin frame at `/admin-settings/fax-test-run` |
| `scripts/fax-test-run/build.mjs`, `cases.mjs`, `page.css`, `page.js` | Builds `page.generated.html` from the cases (`node scripts/fax-test-run/build.mjs`); the committed page must match its sources |

**Shared files with fax parts** (they also hold code that is not fax; bring
over only the fax part)

| File | Its fax part |
|---|---|
| `src/services/api/routes.tsx` | Entries `FAX_DID_COUNTRY_LIST`, `FAX_DID_AVAILABLE`, `FAX_RESERVE_DID_NUMBER`, `FAX_LICENCE`, `FAX_ASSIGN_LINE`, `FAX_REASSIGN_LINE`, `FAX_USAGE`, `FAX_LEDGER`, `SEND_FAX`, `FAX_ASSIGNED_DID_NUMBERS`, `FAX_TO_NUMBER_LIST`, `FAX_LIST`. There is deliberately no entry for the retired `/api/fax/buy-did-numbers` |
| `src/services/api/index.tsx` | `getFaxDidCountryList`, `getFaxAvailableDid`, `reserveFaxDidNumber`; the quiet group `quietFax`: `getFaxLicence`, `faxAssignLine`, `faxReassignLine`, `getFaxUsage`, `getFaxListQuiet`, `getFaxLedger`; `sendFax`, `getFaxAssignedDidNumbers`, `faxToNumberList`, `getFaxList`; `allNumbersListQuiet` (the Add-ons page counts fax lines with it) |
| `src/router/index.tsx` | The lazy route `fax-test-run` under admin settings |
| `src/components/custom/sidebar.tsx` | Inbox is shown to somebody who has a fax line, whatever their plan's messaging switches say |
| `src/components/custom/header/constants.tsx` | The notification type `fax_received`: its icon, the "Fax" filter, and its link `/inbox?tab=fax` |
| `src/hooks/common.ts` | Fax lines are left out of caller-ID and "numbers that ring you" pickers (`withoutFaxLines`) |
| `src/pages/inbox/index.tsx` | The Fax tab (shown on `send_fax` access), its unread badge, the fax line picker, the default fax line from Settings > Phone (`default_fax_id`), `tab=fax` |
| `src/pages/inbox/list-item.tsx` | The fax conversation list, search, unread count per row, last fax's status word |
| `src/pages/inbox/inbox-theme.css`, `inbox-polish.css` | Fax tab and badge styles |
| `src/pages/settings/phone/index.tsx` | Saves `default_fax_id` |
| `src/pages/admin-settings/billing/add-ons/index.tsx` | The fax card: licences held / in use / spare, pages included, most pages in one fax, the "Fax lines" sentence, and "Add a fax line" (opens `add-fax-line-dialog`) |
| `src/pages/admin-settings/billing/add-ons/buy-dialog.tsx` | The add-on buy dialog; for fax licences the most that may still be bought is `max_lines - held` (null = no limit) |
| `src/lib/addons.ts` | The fax card's wording; fax grants are not printed from the catalogue (the card reads `/api/fax/licence`); fax is counted, not switched (a plan's `send_fax` switch never says a company has fax) |
| `src/lib/addon-purchase.ts` | After buying, the `faxLicence` query is refreshed (a licence bought is one more spare) |
| `src/pages/admin-settings/billing/resources/index.tsx` | The "Fax" tab of Licences & resources, rendering `fax-usage` |
| `src/pages/admin-settings/billing/plan/index.tsx`, `rate-details.tsx` | "Available FAX" countries and the plan's FAX rate card (`fax_rate_card_uuid`) |
| `src/pages/admin-settings/billing/plan/dids-list/index.tsx` | A fax line's own cost reads "Billed with its fax licence" (its `monthly_cost` is 0 on purpose) |
| `src/pages/admin-settings/numbers/number-list/index.tsx` | "Add fax line", the FAX label, Reassign / Assign for a fax row, and refreshing `faxLicence`, `faxUsage`, `faxAssignedDidNumbers` after a release |
| `src/pages/admin-settings/numbers/number-list/provisioning-panel.tsx` | Fax numbers paid for the old way that had not arrived; hands one to a person through `faxReassignLine` |
| `src/lib/number-row-actions.ts` | Which actions a fax row offers (`reassign-fax-line`, `assign-fax-line`), "Faxes go to <name>'s Inbox", the release sentence for a fax line ("Its fax licence becomes spare, and is still billed until you remove it on the Add-ons page.") |
| `src/lib/number-labels.ts` | `isFaxLine`, `withoutFaxLines`, the "Fax" label; a fax line is refused as a call number |
| `src/lib/number-export.ts` | Numbers CSV: a fax line's destination is its person's Inbox; "Not applicable - fax line" for call columns |
| `src/pages/admin-settings/numbers/edit-label/index.tsx` | A fax line's label; no caller-ID name for it |
| `src/pages/directory/people.tsx`, `src/pages/admin-settings/people/people-screen.tsx` | "Add a fax line" on a person's row, shown when the viewer may both buy and assign numbers |
| `src/lib/pending-number-purchases.ts` | The browser's note of a fax number bought through the old combined purchase (card first, number provisioned later by the payment webhook), and who it was for; that purchase is retired by the licence model |
| `src/pages/admin-settings/numbers/all-numbers/add-number-new/step-one.tsx` | Still carries a fax mode (`isFaxNumber`) that nothing switches on any more: the wizard buys call numbers only (`index.tsx` says so). Do not port the fax branch of it |
| Others (`src/assets/icons/*`, `src/lib/plan-*.ts`, `src/lib/statement.ts`, `src/lib/server-enforcement-truth.ts`, people and caller-ID pickers, ...) | Mention fax in passing (an icon, a plan comparison row, the add-on price rule of round 3 E). The script lists them with a count |

New dependency: `pdf-lib` `^1.17.1` (`package.json`), used only by
`fax-cover-pdf.ts` and the cover-page tests.

### 3.2 sms-api: the fax module

Source: `server/services-104/sms-api-fax/` (laid over sms-api's `src/`), with
its installer `server/services-104/install-sms-api-fax.sh`.

| File | What it does |
|---|---|
| `src/controllers/FaxController.ts` | Eight handlers, each answering `{ success: true, data: { message, result } }`. `sendFax` first reads the `x-fax-carrier` header into a copy of the body |
| `src/repositories/FaxRepository.ts` | All the logic: send, the two lists, the webhook and settlement, allowance claim and release, usage, ledger. Three replaceable seams (`lookupNumber`, `carrier`, `mediaStore`) used by the tests |
| `src/helpers/fax.ts` | Pure rules: thread ids, event-to-status mapping and "statuses never move backwards", refund and settlement maths, `failureDetail` and `fileName` cleaning, preview rules, the header rule, idempotency verdicts, unread and filters, allowance, usage and ledger pipelines |
| `src/helpers/requestLogRedaction.ts` | A rule-for-rule copy of default-api's log redaction (`fax-settlement/requestLogRedaction.js`); the patched `Logger.ts` uses it |
| `src/models/FaxMessageModel.ts` | Collection `fax_messages`: one document per fax |
| `src/models/FaxThreadModel.ts` | Collection `fax_threads`: one per pair of numbers, with `metaData.unread` |
| `src/models/FaxSendClaimModel.ts` | Collection `fax_send_claims`: the idempotency claim, TTL 24 hours |
| `src/models/FaxAllowanceModel.ts` | Collection `fax_allowances`: included pages used per company, line and month |
| `src/schemas/Fax.ts` | Joi validators for seven routes (the webhook has none) |
| `src/services/FaxCarrierService.ts` | Telnyx `POST {TELNYX_API_URL}/faxes` and the download of a received PDF |
| `src/services/FaxDirectory.ts` | MySQL read of `did_numbers`: which company and person a fax line belongs to |
| `src/services/FaxMediaStore.ts` | Stores a received PDF through default-api's internal upload route |
| tests | `src/helpers/fax.test.ts`, `src/helpers/requestLogRedaction.test.ts`, `src/helpers/requestLogRedaction.timing.test.ts`, `test/fax-flow.integration.test.ts`, `test/fax-services.http.test.ts`, `test/fax-bundle.smoke.cjs`, `test/adversarial.cjs`, `test/run-fax-tests.sh` |

**Routes** (all `POST` under `/api/v1`; `SmsAuth` first - `x-secure-code` must
equal `PRIVATE_CALL_SECRET`, and `x-tenant-company_uuid` and `x-user-uuid` are
required; the company always comes from the header, never the body):

| Route | Request | Result |
|---|---|---|
| `fax/send` | `from`, `to`, `mediaUrl` (must be `<PUBLIC_API_URL or WEBHOOK_URL origin>/api/media/direct/<caller company>/fax/<file>`), `pageCount` 1-1000, `fileName?`, `idempotency_key?` (`[A-Za-z0-9_-]{16,64}`), `allowance_pages?`, `allowance_period?`, money fields from default-api; carrier credentials in the `x-fax-carrier` header (body `telnyx_details` still accepted) | the fax's public fields, `duplicate: true` on a repeat. 409 "This fax is already being sent." while a claim under 2 minutes is in flight |
| `fax/to-number-list` | `fromVirtualNumber`, `page`, `limit` (max 100) | conversations with `metaData.unread`, plus `unreadTotal` |
| `fax/list` | `filters.faxMessageId`, `filters.direction?`, `filters.status?`, `page`, `limit`, `peek?` | faxes; page 1 without `peek: true` sets unread to 0 |
| `fax/webhook/inbound` | the carrier event as forwarded by default-api | `{ fax, billing, first_received, duplicate?, ignored? }` |
| `fax/allowance/claim` | `{ line, pages, included?, period? }` | `{ free, charged, used, remaining, period }`, atomic |
| `fax/allowance/release` | `{ line, pages, period }` | `{ used, period }` |
| `fax/usage` | `{ lines: [...], period? }` | `{ period, lines: [{ line, used, faxes, pages, charged_pages, cost }] }` |
| `fax/ledger` | `{ from?, to?, lines?, direction?, status?, page?, limit? }` (limit 1-200) | `{ from, to, total, page, limit, rows }`; rows never carry a file name, document address or preview |

**What the installer changes in sms-api's own files** (by exact text, all or
none, marker `MCM_FAX_LOG_V1`): `src/routes/api.ts` gets the eight routes;
`src/middleware/Logger.ts` writes request and response bodies through the
redaction (the carrier key, OTPs, signed URLs and fax document addresses were
written in clear before); `src/base/BaseController.ts` no longer puts the
code location in an error answer; `src/middleware/SecurityAlertBarrier.ts` no
longer reads the internal secret from `?securityCode=` (header or body only).
The installer also refuses unless the sms-api source rebuilds byte for byte to
the running bundle - in another project that check, the four anchors and the
paths at the top of the script will need adapting; copy the module and make
the four edits by hand instead.

### 3.3 default-api: the dist patches

Each patch is a directory under `server/services-104/` with `patch_dist.py`,
its helper files, `test/`, and an installer `apply-*.sh` beside it. Every
installer is report-only without `--apply`, patches and tests a copy first,
keeps a backup of every file it changes, and restores by itself if default-api
does not come back. They apply in this order: purchase rules, settlement,
licence, round 3 (installs the plan-wiring helpers and brings the licence and
redaction helpers up to date); then, each standing on round 3, log redaction,
number ageing, and back-office API round 1 before round 2. The plan-id fix
goes on either side of round 3.

Responses are default-api's envelope: `{ success: true, data: { message,
result } }`; errors `{ success: false, message }` with the status of
`createAppError(message, status)`.

#### 3.3.1 Fax purchase rules - `fax-purchase-rules/`, `apply-fax-purchase-rules.sh`

Markers `MCM_FAX_PURCHASE_RULES_V1`, `MCM_FAX_PURCHASE_RULES_V2` (V2 takes the
role key off the routes that only use a line and adds "the sender must be the
line's person"). Helper `helpers/faxPurchaseRules.js`: `FAX_OFFER`,
`checkFaxOffer`, `checkUsLocalNumber` (11 digits, leading 1, no toll-free area
code), `checkPlanState` (refuses trial and expired), `checkAssignee`,
`ownerOfPurchasedNumber`.

| Compiled file | Class / router, method | Behaviour after |
|---|---|---|
| `routers/faxRoute.js` | routes `/did/country/list`, `/available-did-numbers` | guard `RequirePermission("virtual_numbers.action.buy")` |
| | routes `/reserve-did-number`, `/buy-did-numbers` | guards for `virtual_numbers.action.buy` and `virtual_numbers.action.assign_number`. `FAX_PERMISSION_MODE=report` turns these guards into log lines. `/send`, `/list`, `/to-number-list`, `/did/number/assigned` carry no role key: the line is the licence |
| `controllers/FaxController.js` | `sendFax` | loads the line's `user_uuid`; 403 "That fax number is not assigned to you." unless it is the caller |
| | `reserveFaxDidNumber` | US local number only (422), plan must not be trial or expired (403) |
| | `forFaxAvailableDidNumbers` | search refused unless US local (422) |
| | `buyFaxDidNumber` (later retired by the licence patch) | the same checks; `assign_to_user_uuid` checked to be in the company and carried on the PaymentIntent metadata as `did_assign_user_uuid` |
| | new `assertFaxPurchaseAllowed(companyUuid)` | `checkPlanState`, 403 |
| `validators/FaxValidator.js` | `buyFaxDidNumberValidation` | accepts `assign_to_user_uuid` (uuid, "" or null) |
| `controllers/Stripe/PaymentController.js` | `processManualCaptureDidPurchase`, the Telnyx fax branch that creates the `DIDNumber` row | the row's `user_uuid` is the person named at purchase, else the buyer |
| `routers/smsV1Route.js` | `POST /api/v1/webhook/fax`, `/webhook/fax-failover` (the two older webhook addresses) | behind `TelnyxWebhookAuth` |

Tests: `test/rules.test.cjs` (the helper), `test/patched-dist.test.cjs` (the
patched files; needs `FAX_RULES_DIST`).

#### 3.3.2 Settlement, release and the request log - `fax-settlement/`, `apply-fax-settlement.sh`

Markers `MCM_FAX_SETTLEMENT_V1`, `MCM_FAX_RELEASE_V1`, `MCM_FAX_RELEASE_V2`
(only the final form needs rebuilding in source). Helpers:
`helpers/faxSettlement.js` (pure: `money` to 4 places and never negative,
`isDuplicateSend`, `duplicateFaxDetails`, `extraChargeFrom`, `carrierReleaseFor`,
`storedNumberForms`, `listedNumber`, the log-line builders),
`helpers/faxCarrier.js` (Telnyx through the `telnyx` npm client with the key
from `CommonHelper.getTelnyxDetails`: `findNumber`, `deleteNumber`,
`releaseNumber`, `waitForNumber` with 5 attempts a second apart),
`helpers/requestLogRedaction.js` (`isSecretKey`, `bodyForLog`, `redactLogText`,
and more used by later patches).

| Compiled file | Class, method / route | Behaviour after |
|---|---|---|
| `controllers/FaxController.js` | `sendFax`, after the sms-api call | a `duplicate` answer gives the charge just taken straight back (`rollbackFaxUsage`) and answers 200 with `fax_details = { duplicate: true, usage_charge_deducted: false, fax_cost: 0, fax_rate, page_count }`; if that refund fails, `FAX_DUPLICATE_REFUND_FAILED` and the error is passed on |
| | `handleInboundFaxWebhook`, after the refund branch | `billing.action = "charge"` on an outbound fax: `reserveFaxUsage(company, amount, allowCredits)`; any failure is logged `FAX_SETTLEMENT_SHORTFALL` and the webhook still answers 200 |
| `middlewares/Logger.js` | `maskSensitiveLogData`; the logger's request and response writers | names that `isSecretKey` matches are masked; the body goes through `bodyForLog`; the written line through `redactLogText` (the Stripe client secret in a purchase answer's `payment_intent` was in the log in clear). Only the log text changes, never the response |
| `controllers/CronController.js` | `cleanupDeletedDIDNumbersCron`, the per-row release | a fax number goes to the new `releaseFaxNumberForPurge`; other numbers keep the voice path |
| | new `releaseFaxNumberForPurge(dbName, didNumber, did, faxRelease)` | `FAX_NUMBER_RELEASE_MODE=report` keeps the row; otherwise Telnyx is asked for the number **by its number**; not listed = already released, the row is archived; listed = deleted by the id Telnyx just answered with (the id stored on the row at purchase was the order line's, not the number's); any failure keeps the row for the next night (`FAX_NUMBER_RELEASE_REFUSED`) |
| `controllers/DID/DidwwController.js` | `deleteDIDNumber` (`DELETE /api/did/delete-did/:did_number`) | the number must be on the caller's company (404 "That number is not on this account." otherwise); a fax number is soft-released (`deleted_at`, routing and person cleared, the company's caller IDs cleared), no carrier call. Round 3 later makes every number do this |
| `controllers/DID/DidwwControllerOwn.js` | `deleteDIDNumber` (`DELETE /api/didw/delete-did/:did_number`) | the same ownership check (its update is scoped properly only by round 3) |

Tests: `test/settlement.test.cjs`, `test/redaction.test.cjs`,
`test/redaction-timing.test.cjs` (with `adversarial.cjs`), `test/not-less.cjs`,
`test/patched-dist.test.cjs` and `test/patched-release.test.cjs` (need
`FAX_SETTLEMENT_DIST`).

#### 3.3.3 Fax licence - `fax-licence/`, `apply-fax-licence.sh`

Marker `MCM_FAX_LICENCE_V1` in the six patched files; the two helpers carry
`MCM_FAX_LICENCE_V2` (`spare = continuing - consumed`; no fax rate card = not
on sale). Refuses to run unless the settlement and release patches and the
purchase rules are in. Helpers:

* `helpers/faxLicence.js` - pure: the licence configuration from the catalogue
  row after the plan override, capacity (held / continuing / consumed / spare),
  the allowance split, pages-per-fax check, prorating (`price x months /
  planDays x remainingDays` - for every add-on, not only fax; it was `price /
  planDays x remainingDays`, which undercharged an annual plan twelve times),
  cancel rule, renewal pricing, the answers' shapes.
* `helpers/faxLicenceStore.js` - the reads and writes (tables in section 4), a
  MySQL `GET_LOCK('mcm-fax-line:<company>', 20)` around adding a line,
  `PermissionTreeService.decide`, Stripe `paymentMethods.retrieve`.
* `licenceScripts.js` - used by the two one-off scripts only, not installed.

| Compiled file | Class, method / route | Behaviour after |
|---|---|---|
| `controllers/FaxController.js` | `sendFax`, the charge | reads the licence configuration; over `fax_max_pages_per_fax` is 422; claims included pages at sms-api (`fax/allowance/claim`, only when included pages are set above 0); charges `faxRate x charged pages`, or nothing; the body to sms-api gains `fax_cost`, `allowance_pages`, `allowance_period`; the claim is given back (`fax/allowance/release`) if the charge or the send fails, and on a duplicate; `fax_details` gains `included_pages_used`, `charged_pages`, `allowance_remaining`. An allowance that cannot be claimed is 503 and the fax is not sent |
| | new handlers `faxLicence`, `assignFaxLine`, `faxUsage`, `reassignFaxLine`, `buyFaxDidNumberRetired` | the routes below |
| | new methods `claimFaxAllowance`, `releaseFaxAllowance`, `addFaxLineWithLicence` | adding a line, in order: the number must not exist in any company; a spare licence (409 "No fax licence is spare."); order at Telnyx; wait for the number; `DIDNumber.create` (through the model); if recording fails the number is released at Telnyx and 500 |
| `routers/faxRoute.js` | `/buy-did-numbers` | always 409: "Fax lines are added with a fax licence. Buy a licence, then add the line." - nothing is authorised or charged |
| | new `POST /licence` (session) | `{ on_sale, reason, price, setup_fee, included_pages, max_pages_per_fax, max_lines, held, consumed, spare, can_buy, plan_days, remaining_days, due_today_for_one }`; `null` means "not set" |
| | new `POST /assign-line` (session + buy + assign_number) | `{ did_number, reservation_id?, assign_to_user_uuid? }` -> `{ did_number, uuid }`; 409 no spare, 422 a rule not met, 503 the company's line lock is busy, 502 carrier, 500 not recorded |
| | new `POST /usage` (session) | `{ period? }` -> `{ period, included_pages, lines: [{ did_number, user_uuid, user_name, used, remaining, faxes, pages, charged_pages, cost }] }`; a person sees their own lines; somebody who may buy numbers sees all |
| | new `POST /reassign-line` (session + buy + assign_number) | `{ uuid, assign_to_user_uuid: uuid or null }` (the field is required) -> `{ uuid, did_number, user_uuid }`; saved with `line.save()` so the model's hooks run |
| `controllers/DID/DidController.js` | `assignDid` (`POST /api/did/assign-did/:uuid`) | a fax line cannot be assigned as a call number (422) |
| `controllers/CompanyAddonController.js` | `catalogue` | read from the database for the company's plan, with `included`, instead of the static list (falls back to it on error) |
| | `quote` | plan override, prorating x months, fax `max_lines`; an included add-on quotes 0 and no tax |
| | `buy` | same pricing; an add-on the plan includes is granted with no payment; a PaymentIntent that has `succeeded` is recorded in the request (`fulfilPaidAddon`, idempotent on `billings.charge_token`); if that fails, `ADDON_FULFIL_DEFERRED` and the webhook records it |
| | `cancel` | refused 422 "Release a fax line first." while it would leave fewer licences than lines |
| `helpers/AddonRenewal.js` | `chargeHeldAddons` | add-ons the plan includes renew at 0 and their switches are turned back on |
| `helpers/AddonCatalogue.js` | `recordShape` | the recorded `unit_price` is the price the payment carried |

Tests: `test/licence.test.cjs` (pure), `test/patched-dist.test.cjs`,
`test/patched-addons.test.cjs`, `test/patched-fulfil.test.cjs`,
`test/patched-numbers.test.cjs` (need `FAX_LICENCE_DIST`),
`test/scripts.test.cjs`, `test/world.cjs` (stand-ins).

#### 3.3.4 Round 3 - `numbers-round-3/` and `plan-wiring/`, `apply-numbers-round-3.sh`

Marker `MCM_NUMBERS_ROUND3_V1` in 45 compiled files, each ending with
`/*MCM_NUMBERS_ROUND3_CUT <cut>*/` (the first 12 hex of `sha256sum
numbers-round-3/patch_dist.py`; live and this branch: `ddf3913f18a2`). Refuses
unless the three earlier fax patches are in (exit 4), refuses another cut of
itself (exit 5), and with `--apply` refuses unless the running sms-api reads
`x-fax-carrier` and has `fax/ledger` - **install sms-api first**. It also
installs 10 helpers:

| Helper | What it decides |
|---|---|
| `numbersRound3.js` (pure) | release and Undo decisions (`storedForms`, `undoDecision`, `voiceReleaseStep`, `numberReuse`, `shelfPutBack`, `stockRowAtWrite`); the call-number charge (`voicePurchaseCharge`, a cent of tolerance); fax arrival (`faxFirstReceived`, `faxReceivedNotice`, `faxNoticePlan`); the ledger (`ledgerRequest`, `ledgerScope`, `ledgerRows`, built field by field); `carrierDetailsOutOfBody` and `CARRIER_HEADER` (F7); `carrierWebhook`, `WEBHOOK_ANSWER`, `webhookFailure` (H1); `redactedStream`, `redactedFormat` (F3); `renewalSignOut` (F2) |
| `numbersRound3Store.js` | `numberInUseAgain`, `shelfGivenUp`, `putBackOnShelf`, `holdStockRow`, `bringBack` (Undo; a fax line under the line lock), `recordRelease`, `isOurNumber`, `keepLegacyFaxEvent`, `tellFaxReceived` (started with `setImmediate`, never fails the webhook), `faxLedger` |
| `voiceCarrier.js` | the voice carrier (DIDWW): `findNumber` (read), `terminateNumber` (never tried against the real carrier) |
| `exposure.js`, `exposureStore.js` | the security pass: sign-out target, order and identity callbacks, own-company checks, `listFilter`, the billing list's 21 columns, the included-number rule, plain ids, retired routes (410) |
| `planWiring.js`, `planWiringStore.js` (from `plan-wiring/`) | plan-change rules (W1), the renewal price (W2), the next bill, putting back held add-ons' switches (W3), each plan's `addons` cell (W4) |
| `faxLicence.js`, `faxLicenceStore.js` | brought to `MCM_FAX_LICENCE_V2`: `spare = continuing - consumed` (A4); a plan with no fax rate card is not on sale and cannot send (A6); a paid add-on recorded from its own catalogue row (`addonDefNow`, W6) |
| `requestLogRedaction.js` | brought up to date: S8 masks (fax document addresses, document address fields by name, signed addresses, the carrier key) |

**The fax files** (port these first):

| Compiled file | Class / router, method | Rule | Behaviour after |
|---|---|---|---|
| `services/SmsApiService.js` | `callSmsApi` | F7 | on `fax/send` the carrier credentials go in the header `x-fax-carrier` (JSON `{"telnyx_api_key","telnyx_fax_connection_id"}`, sent only when both are set and printable) and `telnyx_details` is taken out of the body; its winston logger goes through the redaction (F3) |
| `controllers/FaxController.js` | `handleInboundFaxWebhook` | F5, B1, H1 | the event is stored at once only under `TELNYX_WEBHOOK_MODE=enforce`, otherwise only once it names one of our numbers; after sms-api answers, `tellFaxReceived` (socket notification `fax_received` with `{ type, did_number, from, fax_id, pages }` to the line's person, and an e-mail "New fax from <number> on <line>" with no document attached or linked); answers `{ success: true }` |
| | `handleFaxFailoverWebhook` | F5, H1 | the same keep rule and answer |
| | new `faxLedger` | C | `POST /api/fax/ledger`: validates (422 sentences in FAX-ROUND-3 C1), scopes (strict `virtual_numbers.action.buy` sees the company, anybody else their own lines; somebody with no line gets an empty answer without sms-api being asked), calls sms-api `fax/ledger`, adds `user_uuid`, `user_name`; 502 if the answer cannot be read |
| | `getFaxRate` | A6 | a plan with no fax rate card: 422 "Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not affected." |
| `routers/faxRoute.js` | `/webhook/inbound`, `/webhook/failover` | H1 | wrapped in `numbersRound3.carrierWebhook(handler)`: always 200 `{ "success": true }`, or a bare 503 `{ "success": false }` when the event could not be settled (`FAX_WEBHOOK_NOT_SETTLED`, `FAX_WEBHOOK_NOT_USED`) |
| | new `POST /ledger` | C | session only; the controller decides who sees what |
| `routers/smsV1Route.js` | `/api/v1/webhook/fax`, `/webhook/fax-failover` | F5, H1 | `carrierWebhook(keepLegacyFaxEvent)`: kept only when ours, same bare answers |
| `helpers/PlanEntitlementGuard.js` | `MODULE_BY_PREFIX` | W5 | the entry tying `/api/fax` to `messages.access.FAX` is removed: fax is a licence, not a plan switch |
| `controllers/DID/DidController.js` | `undoRelease` (`POST /api/did/undo-release/:uuid`) | N7, A4 | in order: in use again or back in stock -> 409; the carrier asked (Telnyx for a fax line) -> 503 if it cannot be, 409 if it no longer has the number; a fax line needs a spare licence, counted under the add-line lock -> 409 "No fax licence is spare." |
| | `getUserAssignedDid` | F1 | numbers carry `is_fax_enabled` |
| `controllers/UserController.js` | `info`, `list` | F1 | a person's numbers carry `is_fax_enabled` |
| `controllers/CronController.js` | `cleanupDeletedDIDNumbersCron`, `releaseFaxNumberForPurge` | N8, N9 | a number in use again is archived with no carrier call (`NUMBER_RELEASE_SUPERSEDED`); the fax release passes the row's id; a row whose company database cannot be found is no longer skipped |
| `controllers/DID/DidwwController.js` | `deleteDIDNumber` | A2, N4 | every number (not only fax) is soft-released by row id and company; no carrier call at Release; the sentence says a fax line is "then given back to the carrier" |
| `routers/companyAddonRoute.js` | `/buy`, `/cancel` | A8 | `billing.action.change_plan` (way out `ADDON_PERMISSION_MODE=report`) - this covers buying and stopping fax licences |
| `routers/didRoute.js`, `routers/didWRoute.js` | `delete-did`, `undo-release`, `release-forwarding` | A8 | `virtual_numbers.action.release` (way out `NUMBER_RELEASE_PERMISSION_MODE=report`) |
| `controllers/Stripe/PaymentController.js` | `paymentStatusWebhook` | W6, W3 | a paid add-on (a fax licence) is recorded from its catalogue row read at payment time; held add-ons' switches are put back after a plan write |
| `helpers/AddonRenewal.js` | `chargeHeldAddons` | W3 | "included" is asked of the plan being renewed onto |
| `controllers/PlanController.js` | `list` (`GET /api/plan/list`) | W4 | each plan gains `addons: [{ id, name, per, state, price, setup_fee, purchasable, reason }]` - the pricing page's fax row |

**The rest of the patch** (numbers, plans, security, logs - shipped together
with fax, independent of it):

| Compiled file | Class / router, method | Rules | Behaviour after |
|---|---|---|---|
| `controllers/DID/DidController.js` | `unassignDidNumber`, `assignDid`, `removeAssignedDid`, `removeForwardCallAction`, `callForwarding`, `releaseDid` | A1 | act only on the caller's company's number |
| | `assignNumbers` (`POST /api/did/assign-number`) | S5 | the included-number rule: the seat read `FOR UPDATE`, refused when `did_entitlement_total - did_entitlement_used` is 0 (way out `INCLUDED_NUMBER_MODE=report`), counted in the same transaction |
| | `release` (retired route), `list` | SR1 | company-scoped; filter columns limited |
| `controllers/DID/DidwwControllerOwn.js` | `deleteDIDNumber` | A2, N4 | marked by row id and company |
| | `createOrder` (`POST /api/didw/create-order`) | A3 | charged the server's sum; a browser amount more than a cent away is refused 422; stores the package's monthly price |
| | `claimIncludedNumber` | A3 | `monthly_cost` 0 |
| | `callBack` (`POST /api/didw/callback`, no sign-in) | S4 | acts only on an order this platform placed |
| | `billingDetails` | S7 | `packages_type` checked and passed as a value |
| | `createOrderInternal` | Z1 | a stock number is put back only if this order took it |
| `helpers/CommonHelper.js` | `releaseDidForwarding`, `addDidNumber` | A1, A3 | the row by id and company; the monthly cost stored is the package price |
| `helpers/didInventory.js` | `claimFromInventory`, `returnToInventory` | Z1 | `taken_now`; guarded put-back |
| `models/DIDNumber.js` | hooks `beforeCreate` "stockRowIsTheirs", `beforeBulkCreate` "stockRowsAreTheirs" | R2 | before any number row is written its stock row is taken for that company, in the same transaction; another company's: "That number has just been taken. Please choose another." |
| `controllers/Stripe/PaymentController.js` | `releaseDidServiceForLostDispute`; `addFundV2`, `upgradeTrialPlan`, `renewPlanPayment` | A1, SR1, R1 | the row by id and company; a saved card is the caller's company's |
| `controllers/CronController.js` | new `releaseVoiceNumberForPurge`; `releaseDidForwardingForPurge`; `releaseInactiveDID`; `renewPlanCron` | N10, N5, W2, W3 | the voice release matrix (`VOICE_NUMBER_RELEASE_MODE`), `wholesale_api_logs`; the renewal price from `planWiringStore.renewalPlanCost` |
| `controllers/UserController.js` | `userCurrentPlanDetail`; `list`, `getDeviceSecurities`; `buyCompanyLicense` | W2, SR1, R1 | `next_bill`; filters limited; card by company |
| `controllers/PlanController.js` | `changePlanRequest` | W1 | `IMMEDIATE` refused; requests held to what the renewal can do |
| `routers/planRoute.js` | `/change/request`, `/cancel/request/:uuid`, `/calculate-tax`, `/customize-plan` | W1, S4 | `billing.action.change_plan`; own company when named; rate limit |
| `routers/paymentRoute.js` | `/charge`, `/upgrade-trial-plan` | SR1 | own company only; `/charge` needs `billing.action.change_plan` |
| `routers/didRoute.js`, `routers/didWRoute.js`, `routers/numberRoute.js` | eight routes | S4, S5, SR1 | retired, 410; the stock and reservation routes need a session or the sign-up's token |
| `middlewares/SecurityAlertBarrier.js` | the barrier | S2 | the internal secret from the header or body only, never `?securityCode=` |
| `middlewares/AuthMiddleware.js` | the plan-renewal session branch | F2, S4 | may sign itself out; may call `POST /api/plan/calculate-tax` |
| `controllers/AuthController.js` | `logout` | S3 | only the caller's own sessions |
| `controllers/Media/MediaController.js` | `getUploadSignedUrl`, `getBucketSize` | S6, R1 | the session's own company's storage |
| `controllers/Admin/PlansController.js` | `autoAssignRolePermissionsUpdate` | S7 | plan features passed as a value |
| `controllers/Admin/CompanyOpsController.js` | `plan` | W3 | held add-ons' switches put back after a plan move |
| `controllers/BillingController.js` | `list` | Z3, SR1 | 21 named columns; filter limited |
| `controllers/Ai/AIController.js` | `addDidToReceptionist`, `removeDidToReceptionist`, `aiReceptionistList`, `aiAgentList` | SR1, R1 | own company's number |
| `controllers/Identity/IdentityController.js` | eleven identity, address and proof methods; `assignDidToIdentityCallBack` | Z4, R1, R3 | rows of the caller's company only; the callback acts only on a verification this platform started |
| `app.js` | the access log; `/api-docs` | F3, SR5 | redacted; served only with `SWAGGER_PUBLIC=true` |
| `helpers/responseHelper.js` and twelve `services/*ApiService.js` loggers | the winston format | F3 | every line through the redaction |

Tests (`numbers-round-3/test/` and `plan-wiring/test/`): `rules.test.cjs`,
`exposure-rules.test.cjs`, `plan-wiring/test/rules.test.cjs` (pure);
`patched-fax.test.cjs` (B1, F5, H1, the ledger, A6), `patched-numbers.test.cjs`
(A1, release, Undo, F1), `patched-purchase.test.cjs` (A3 with the real
payment webhook), `patched-cron.test.cjs` (the nightly release; "a number that
has been released, or has expired, never goes back on sale"),
`patched-routes.test.cjs`, `patched-session.test.cjs`, `patched-logs.test.cjs`
(F7, F3, S8), `patched-exposure.test.cjs`, `patched-stock.test.cjs`,
`patched-model.test.cjs`, `plan-wiring/test/patched-plans.test.cjs` (need
`NUMBERS_ROUND3_DIST` / `PLAN_WIRING_DIST`); `retire-stock.test.cjs` and
`retire-released-stock.test.sh` for the one-off script.

#### 3.3.5 Log redaction follow-up - `log-redaction/`, `apply-log-redaction.sh`

Marker `MCM_LOG_REDACTION_V1`; needs round 3. No new file of its own: it
brings `helpers/requestLogRedaction.js` (source
`fax-settlement/requestLogRedaction.js`), `helpers/numbersRound3.js` and
`helpers/exposure.js` up to date and edits 27 console lines in 12 files so
e-mail addresses and phone numbers are masked (`maskEmail`, `maskContact`).
What the redaction now also masks: internal document addresses
`direct/<company>/(fax|video_recording)/<file>` anywhere (plain and
URL-encoded), document file names learned from them, stored fax names
`<uuid>.pdf/.tif/.tiff`, `credential(s)` fields and any JWT, the e-mail on
tagged lines (`[MASTER_OTP]`, `[MFA_REQUIRED]`, ...); an entry over 256 kB is
withheld. Service-log lines are summarised (`SERVICE_LOG_BODIES=full` restores
whole bodies, still redacted).

| Compiled file | Where |
|---|---|
| `controllers/AuthController.js` | `verifyOtp`, `verifyOtpLegacy`, `sendOtp` |
| `services/MasterOtpSettingService.js`, `services/AdminPortalAccessService.js` | `save` |
| `services/UserInviteService.js` | `sendInviteEmail` |
| `services/alerts/QueueAlertService.js` | `runForCompany` |
| `services/CompanySelfService.js` | `writeSelfCompany` |
| `controllers/UserController.js`, `controllers/Admin/UserController.js` | `addMember` |
| `controllers/SmsController.js` | `getInboundSms`, `keywordAutoReply`, `notifyInboundSms` |
| `lib/smsMessagingRules.js` | `isOptedOut`, `recordKeyword`, `replyAllowedOnce` |
| `controllers/MissedCallProcess/index.js`, `controllers/VoicemailProcess/index.js` | `process` |

Tests: `test/patched-logs.test.cjs`, `test/patch-tree.test.sh`,
`test/notice.test.sh`.

#### 3.3.6 Number ageing - `number-ageing/`, `apply-number-ageing.sh` (built, not installed)

Marker `MCM_NUMBER_AGEING_V1`; needs round 3's cut. It carries the owner's
rule of 2 Oct 2026 that replaced "a released number never goes back on sale":
a released **call** number that has a row in the platform's stock
(`did_inventory`) is not given back to the carrier after its 30-day Undo
window; its stock row becomes `released` with an ageing note, and once it has
aged (`NUMBER_AGEING_DAYS`, 45 by default for a +1 number, at least 45 and at
most 365) a new nightly step sets it back to `free`. `NUMBER_RELIST_MODE=relist`
lets it write; anything else (the default) only logs `NUMBER_RELIST_REPORT`.
Fax numbers, and call numbers with no stock row, behave as before.

| Compiled file | Class, method | Behaviour after |
|---|---|---|
| `controllers/CronController.js` | `cleanupDeletedDIDNumbersCron` | an archive snapshot with no `did_country` gets "US" for a +1 number; one missing another required column is kept, not archived; inside the archive transaction a number that is ageing starts ageing (`numberAgeingStore.startAgeing`) instead of being marked given up |
| | `releaseVoiceNumberForPurge` (round 3's) | a stock number is never told to the carrier, whatever `VOICE_NUMBER_RELEASE_MODE` says |
| | new `relistAgedNumbersCron()` | puts aged numbers back on sale under a guarded statement; never throws (`NUMBER_RELIST_NOT_RUN`) |
| `app.js` | the `30 2 * * *` job | runs the release work, then `relistAgedNumbersCron` |

Helpers `helpers/numberAgeing.js` (pure) and `helpers/numberAgeingStore.js`.
It deliberately makes five round-3 tests fail (listed in
`test/superseded-round-3-tests.txt`); `apply-numbers-round-3.sh` skips them on
a tree that carries ageing. Back out ageing before round 3. Tests:
`test/rules.test.cjs`, `test/patched-ageing.test.cjs`, `test/patch-tree.test.sh`,
`test/live-statements.cjs` (SELECT only, against a real database).

#### 3.3.7 Back-office API - `back-office-api/` (round 1, live) and `back-office-api-2/` (round 2, not installed)

Round 1, marker `MCM_BACK_OFFICE_API_V1`. Every route needs an administrator
session and only reads.

| Compiled file | Class, method / route | Behaviour after |
|---|---|---|
| `routers/Admin/index.js` | mounts | `/company-ops` (second mount, `companyOverviewRoute`) and `/fax` (`faxLinesRoute`), each behind `AdminMiddleware` |
| `controllers/PlanController.js` | `list` (`GET /api/plan/list`) | its "shown on the pricing page" condition comes from `backOffice.publicPlanWhere()` (same query) |
| `controllers/Admin/PlansController.js` | `list` (`POST /api/admin/plan/list`) | rows gain `companies_count`, `companies_active_count`, `on_pricing_page: { shown, reason }`, `addons[]` (the public cell plus `override`, `override_price`) |
| `controllers/Admin/AdminAddonController.js` | `list` (`POST /api/admin/addon/list`) | rows gain `does_something` (`fax` is true: its holdings are read) |
| `controllers/Admin/DidController.js` | `getInventoryList` | rows gain `is_fax_line` and `sold_to` |
| new `controllers/Admin/BackOfficeController.js`, `routers/Admin/faxLinesRoute.js`, `routers/Admin/companyOverviewRoute.js`, `helpers/backOffice.js`, `helpers/backOfficeStore.js` | `POST /api/admin/company-ops/overview`, `POST /api/admin/fax/lines`, `POST /api/admin/fax/lines/carrier` | as in [BACK-OFFICE-PLANS.md](BACK-OFFICE-PLANS.md). Fax lines: one row per fax line (live, released, or gone from `deleted_did_numbers`), with company, person, licence (matched to lines in order, oldest line first), and this month's usage asked of sms-api once per company (null if it cannot be asked); never a document field. The carrier route asks Telnyx about one line, read-only |

Round 2, marker `MCM_BACK_OFFICE_API_V2` (not installed):
`CompanyController.info` answers named fields only (no `stripe_token`,
`db_name`, internal id); `AdminController.login` no longer sends the password
hash; `AdminMiddleware.adminAuth` answers 401 to a token with no user id. The
four helper files above are brought to round 2: `X-ORG-ID` read from the
header (an invalid one is 422), `unread[]` in the answers, `licence.included`,
plan counts across the platform, a page above 10000 refused, a fixed sentence
on handler errors, carrier lookups with an 8 s timeout and 10 a minute per
administrator.

Tests: `back-office-api/test/rules.test.cjs`, `patched-admin.test.cjs`,
`patched-routes.test.cjs`, `patch-tree.test.sh`, `round3-state.test.sh`,
`live-statements.cjs`; `back-office-api-2/test/patched-exposure.test.cjs`,
`patch-tree.test.sh`.

#### 3.3.8 Plan-id fix - `plan-id-fix/`, `apply-plan-id-fix.sh`

Marker `MCM_PLAN_ID_V1`. Not fax itself, but needed to save the fax add-on's
per-plan setting for plans whose seeded ids look like GUIDs and are not: three
validators (`CompanyOpsController.plan`, `AddonValidator`'s
`planOverrideSchema.plan_uuid`, `CompanyController.create2`) ask for a plan id
as `helpers/planId.js` defines it (1-64 of letters, digits, `_`, `-`).

#### 3.3.9 Prerequisite - `apply-sms-internal-auth.sh`

Marker `MCM_SMS_INTERNAL_AUTH_V1` in `services/SmsApiService.js`: every call to
sms-api carries `x-secure-code: $PRIVATE_CALL_SECRET`, and a 401 from sms-api
is reported to the browser as 502 (the portal treats any 401 as "signed out").
Without it every fax call through default-api is refused by sms-api.

### 3.4 Admin portal (`admin-portal/`)

| File | Fax part |
|---|---|
| `src/components/FaxLines/` (`index.tsx`, `FaxLinesPanel.tsx`, `UsageMeter.tsx`, `faxLines.ts`, `action.ts`, `route.ts`) | The Fax Lines screen (`/fax-lines`, under Numbers; permission key `fax.view`): number, company, person or "Nobody", added, licence, pages this month, state with days left, "Ask the carrier". Reads `POST admin/fax/lines` and `admin/fax/lines/carrier` and nothing else; reads named fields only, so a document can never reach the screen. Says plainly when the server does not have the route yet |
| `src/components/CompanyPlanDetails/CompanyPlan.tsx` | A company's Plan Details embeds `FaxLinesPanel` for that company |
| `src/lib/addonGrants.ts` | Named fields for the two fax grants, `fax_included_pages` ("Pages included per line per month") and `fax_max_pages_per_fax` ("Most pages in one fax"), with "not set" as a real choice; JSON validation that says what is wrong |
| `src/components/AddOns/UpsertAddOn.tsx`, `AddonsByPlan.tsx`, `index.tsx` | The add-on form's per-plan table (Add-on / Included / Not sold, own price), the Add-ons by plan grid; a plan with no fax rate card is marked "cannot send fax" on the fax row |
| `src/lib/planState.ts`, `src/components/PlanPicker/PlanBadges.tsx` | `hasFaxRates` and the "Fax rate card" / "No fax rate card" badge |
| `src/components/Plans/*` | Plan list filter "Fax rate card"; the plan form's add-ons editor; in `AddPlanDrawer.tsx` the plan's FAX rate card (`fax_rate_card_uuid`, chosen from the FAX rate cards) and fax countries |
| `src/components/DIDInventory/index.tsx`, `stock.ts` | Number Stock's "Fax line" column (`is_fax_line`) |
| `src/components/Layout/PrivateLayout/navigation.tsx`, `src/router/index.tsx`, `src/components/BackOffice/access.ts` | The Fax Lines entry, route and its `fax.view` key |
| `src/components/Dashboard/*` | The "Live fax lines" figure, linking to Fax Lines (same `fax.view` key) |
| `src/components/organisations/addTelnyxDetailsDrawer.tsx` | Pre-existing Telnyx details form (`telnyx_fax_connection_id`). On 695 its API route replaces the whole `telnyx_details` object and would blank the stored API key; use `set-telnyx-fax-connection.sh` there instead |
| tests | `tests/fax-lines-test.cjs`, `tests/addon-grants-test.cjs`, `addon-grid-test.cjs`, `addon-state-test.cjs`, `plan-state-test.cjs`, `stock-test.cjs`, `company-overview-test.cjs`; browser `e2e/11-fax-lines.spec.ts`, `04-plan-form-add-ons.spec.ts`, `05-add-ons.spec.ts`, `06-add-ons-by-plan.spec.ts`, `09-company-plan-details.spec.ts`, `10-number-stock.spec.ts` |

Installer: `server/services-104/install-admin-portal.sh` (report-only unless
`--apply`; proves the repository's baseline rebuilds to what is served before
replacing it).

### 3.5 Operations scripts

All report-only unless `--apply`; none prints a key.

| Script | What it does |
|---|---|
| `backfill-fax-licences.sh [--company <uuid>]` | Gives each company one `fax` licence per fax number it already has (`missing = consumed - held`), priced at what the number was paying, and sets the number's `monthly_cost` to 0. One transaction; prints the back-out SQL |
| `set-fax-licence-config.sh [--price] [--setup-fee] [--included-pages n\|none] [--max-pages-per-fax n\|none] [--max-lines n\|none] [--on-sale yes\|no]` | Writes the named columns of the `fax` catalogue row only; never creates the row, its `reason` or per-plan overrides (those are the back office's) |
| `set-telnyx-fax-connection.sh <application-id> [--website <uuid>]` | Sets `website_settings.telnyx_details.telnyx_fax_connection_id` with `JSON_SET`, leaving the stored API key alone |
| `adopt-fax-number.sh <number> --company --user [--monthly-cost] [--package] [--skip-carrier-check]` | Records a fax number that exists at Telnyx but has no row (bought before the licence model). Checks Telnyx and Stripe first; writes the owner columns itself because a raw insert skips the model's hooks. Does not create a licence |
| `retire-released-stock.sh` | One-off: stock rows that say `free` for a number a company has had become `sold` or `released`; keeps a put-back file |
| `install-log-rotation.sh [--scrub-old]` | logrotate for pm2's logs, a daily job for the services' own logs, owner-only modes; `--scrub-old` rewrites old logs through the redaction and cannot be undone |
| `fix-sms-api-mysql.sh` | 695-specific: copies default-api's MySQL settings into sms-api's `SQL_DB_*` |

### 3.6 Docs

`docs/FAX-HANDOVER.md` (this page), `FAX-LICENCE-MODEL.md`,
`FAX-V2-CONTRACT.md`, `FAX-ROUND-3.md`, `FAX-ROLLOUT-RUNBOOK.md`,
`BACK-OFFICE-PLANS.md`, `TESTING-695.md`.

### 3.7 The manifest script

    bash scripts/fax-handover/fax-files.sh                          # every fax file, by layer
    bash scripts/fax-handover/fax-files.sh --no-shared              # only files that are fax and nothing else
    bash scripts/fax-handover/fax-files.sh --patch <base>           # git diff <base>..HEAD of exactly those paths
    bash scripts/fax-handover/fax-files.sh --patch <base> --output fax.patch
    bash scripts/fax-handover/fax-files.test.sh                     # its self-test

It reads the commit `HEAD` points at, never the working tree, and changes
nothing. Fax-only files are found by path pattern (so a fax file deleted since
`<base>` is in the patch too); shared files by a grep for "fax" at `HEAD` or at
`<base>` - their whole diff goes in the patch, non-fax lines included, which is
what `--no-shared` leaves out. For a sister project that forked from an
earlier commit of this repository, `<base>` is that commit (or its merge-base
with this branch). `git apply --check` says whether it applies as it is;
`git apply --3way` (when that repository has the base's blobs) or
`git apply --reject` shows what conflicts.

---

## 4. Data

### 4.1 MySQL (default-api's database; sms-api reads `did_numbers`)

| Table | Columns fax uses | Read / written by |
|---|---|---|
| `addon_catalogue`, row `addon_key = 'fax'` | `uuid`, `addon_key`, `name`, `price` (per line per month), `setup_fee` (one-off per licence), `per` (`number`), `max_qty` (most licences a company may hold; 0 = no limit), `purchasable`, `status` (`A`; `D` off sale), `reason` (shown instead of a Buy button), `entitlement_key`, `sort_order`, `grants` JSON: **`fax_included_pages`** (pages included per line per month; absent or 0 = every page charged) and **`fax_max_pages_per_fax`** (absent = sms-api's own ceiling, 1000 pages, enforced by its validator) | read by `faxLicenceStore`; written by the back office (`POST /api/admin/addon/upsert`) or `set-fax-licence-config.sh`. If the row is missing, the server says fax is not on sale - it never falls back to a figure |
| `addon_plan_overrides` | `addon_uuid`, `plan_uuid`, `state` (`ADD_ON`, `INCLUDED`, `NOT_AVAILABLE`), `override_price` (null = catalogue price) | read by `faxLicenceStore` and plan wiring; written by the back office (add-on form "On each plan", Add-ons by plan, the plan form's add-ons) |
| `plans` | `fax_rate_card_uuid` (empty = the plan is not sold fax, A6) | the per-page rate card; set in the back office's plan form |
| `sms_rates` | the FAX rate card's rows, by destination prefix | `getFaxRate` when a fax is sent (pre-existing); edited in Rate Cards |
| `company_addons` | `uuid`, `company_uuid`, `user_uuid`, `addon_id = 'fax'`, `name`, `qty`, `unit_price`, `setup_fee`, `per`, `entitlement_key`, `status` (`ACTIVE`, `CANCELLED`), `starts_at`, `ends_at`, `charge_token` | the licences. Inserted by the add-on purchase (in the request or by the Stripe webhook), by an "included" grant, by `backfill-fax-licences.sh`; cancelled by `/api/company-addon/cancel` |
| `billings` | `charge_token` (+ `status = 'Completed'`, read FOR UPDATE: a payment is recorded once), and the usual bill columns | the add-on purchase |
| `companies` | `uuid`, `plan_uuid`, `plan_duration`, `plan_expiration_date`, `is_trial`, `plan_status`, `plan_features` (switches of held add-ons put back) | licence rules, plan wiring |
| `did_numbers` (a fax line) | `uuid`, `company_uuid`, `site_uuid`, `user_uuid` (the one person), `created_by`, `owner_type`, `owner_uuid` (filled by the model's hooks), `did_number` (stored with `+`; always match both forms), `did_country`, `did_city`, `did_state`, `did_name`, `buy_date`, `renewal_date`, `monthly_cost` (**0**: the licence carries the charge), `setup_cost` 0, `type` `P`, `did_type` `L`, **`is_fax_enabled` 1**, `did_order_id`, `did_id` (Telnyx: see the warning below), `package_uuid`, `features` `["fax"]`, `forward_call_actions` and `settings` (null for a fax line), `status` `A`, `deleted_at` (released) | written by `assign-line` through `DIDNumber.create`; `reassign-line`; release; read by sms-api (`company_uuid`, `user_uuid` where `is_fax_enabled = 1 AND deleted_at IS NULL`) |
| `deleted_did_numbers` | the archived row, incl. `features` | the nightly job; the back office's Fax Lines ("gone") |
| `did_inventory` | `status` (`free`, `held`, `ordering`, `sold`, `failed`, `released`), `company_uuid`, `status_note`, `sold_at`, `held_*` | round 3's stock rules (N11), ageing; mostly call numbers |
| `users` | `uuid`, `company_uuid`, `first_name`, `last_name`, `caller_id` (cleared on release), `did_entitlement_total`, `did_entitlement_used` (round 3's included-number rule; not fax) | |
| `website_settings` | `telnyx_details` JSON: `telnyx_api_key` (stored encrypted), `telnyx_fax_connection_id` (the Telnyx fax application), optionally `telnyx_public_key` | `CommonHelper.getTelnyxDetails`; `TelnyxWebhookAuth` reads the public key from `TELNYX_PUBLIC_KEY` first, then here |
| `wholesale_api_logs` | action `releaseNumber` | the nightly release job (round 3) |

**`did_id` warning.** On numbers bought through the old combined purchase the
id stored at purchase was the Telnyx **order line's id**, not the number's
resource id. Releasing by it fails, and the first version of the nightly
release (`MCM_FAX_RELEASE_V1`) read that failure as "already released" - which
would have archived a number Telnyx still bills for. Everything now finds the
number at Telnyx **by its number** and uses the id Telnyx answers with (N9).
Do the same, whatever your rows hold.

### 4.2 MongoDB (sms-api; `DB_CONNECTION_STR`, `DB_NAME`)

| Collection | Key fields | Indexes |
|---|---|---|
| `fax_messages` | `faxId` (unique), `faxMessageId` (thread), `companyId`, `userUuid`, `direction`, `from`, `to`, `localNumber`, `remoteNumber`, `status`, `failureReason`, `failureDetail`, `pageCount` (asked), `carrierPageCount`, `settledPages`, `settledCost`, `settledChargedPages`, `allowancePages`, `allowancePeriod`, `allowanceReturned`, `fileName`, `mediaUrl`, `storedMediaUrl`, `originalMediaUrl`, `previewUrl`, `previewRequested`, `faxRate`, `faxCost`, `usageChargeDeducted`, `usageWebhookFulfilled` (the atomic "settled once" flag), `usageCreditsDeducted`, `usageWalletDeducted`, `usageRefunded`, `unreadCounted`, `eventIds[]`, `lastEventAt`, `finishedAt` | `faxId` unique; `(companyId, faxMessageId, createdAt -1)`; `(companyId, localNumber, createdAt -1)`; `(companyId, createdAt -1)` |
| `fax_threads` | `faxMessageId`, `companyId`, `from` (always our number), `to`, `users[]`, `metaData { lastMessage, direction, timestamp, unread }` | `(companyId, faxMessageId)` unique; `(companyId, from, metaData.timestamp -1)` |
| `fax_send_claims` | `_id = <company>:<key>`, `key`, `userUuid`, `from`, `to`, `token`, `claimedAt`, `faxId` | TTL on `claimedAt`, 86400 s |
| `fax_allowances` | `_id = <company>:<line digits>:<YYYY-MM>`, `companyId`, `line`, `period`, `used`, `updatedAt` | `_id` only |

The allowance and claim code needs MongoDB 4.4 or later (pipeline updates with
`$$NOW`, `$unionWith`) and the MongoDB Node driver 6 (`findOneAndUpdate`
returning the document itself; with driver 5 or older it returns `{ value }`
and `used` would silently read as 0). The live server's MongoDB version was not
checked.

### 4.3 Every setting the provider edits, and where

| Setting | Stored in | Edited in |
|---|---|---|
| Licence price per line per month | `addon_catalogue.price` | Back office > Add-ons > `fax` > Edit; or `set-fax-licence-config.sh --price` |
| One-off fee per licence | `addon_catalogue.setup_fee` | the same; `--setup-fee` |
| On sale, and the sentence when not | `addon_catalogue.purchasable`, `status`, `reason` | the same; `--on-sale` (not `reason`) |
| Most licences a company may hold | `addon_catalogue.max_qty` | the same; `--max-lines` |
| Pages included per line per month | `addon_catalogue.grants.fax_included_pages` | the add-on form's named grant field; `--included-pages` |
| Most pages in one fax | `addon_catalogue.grants.fax_max_pages_per_fax` | the same; `--max-pages-per-fax` |
| Per plan: not sold / own price / included | `addon_plan_overrides` | the add-on form's "On each plan" table, Add-ons by plan, the plan form's add-ons |
| Price per page beyond the allowance | the plan's FAX rate card (`plans.fax_rate_card_uuid` -> `sms_rates`) | Back office > Rate Cards and the plan form |
| Name of the add-on | `addon_catalogue.name` | the add-on form |
| Which Telnyx fax application numbers go on | `website_settings.telnyx_details.telnyx_fax_connection_id` | `set-telnyx-fax-connection.sh` (on 695 the admin form would blank the API key) |
| Carrier API key | `website_settings.telnyx_details.telnyx_api_key` | the organisation's Telnyx details |
| The switches in section 5 | default-api's and sms-api's `.env` | by hand, then a restart |

---

## 5. Configuration

Names only. Each is a line in the service's `.env`, read at start; change it and
restart the service. A switch is off when its line is absent, and any value but
the one named is not the switch.

**default-api**

| Name | What it switches |
|---|---|
| `TELNYX_WEBHOOK_MODE` | `enforce`: a carrier event whose Ed25519 signature does not verify (or with no key configured) is refused 401 before the handler, and a verified event is kept at once. Otherwise (`observe`, the default) the verdict is logged and an event is kept only once it names one of our numbers (F5) |
| `TELNYX_PUBLIC_KEY` | The Telnyx public key the signature is checked with (falls back to `telnyx_details.telnyx_public_key`) |
| `PERMISSION_ENFORCE` | `enforce` makes the permission guards answer 403; otherwise they only log |
| `FAX_PERMISSION_MODE` | `report`: the fax buy / assign guards log instead of refusing. It does not widen what the fax history or usage show |
| `ADDON_PERMISSION_MODE` | `report`: buying or stopping an add-on no longer needs `billing.action.change_plan` (logged) |
| `NUMBER_RELEASE_PERMISSION_MODE` | `report`: release, Undo and release-forwarding no longer need `virtual_numbers.action.release` (logged) |
| `PLAN_CHANGE_PERMISSION_MODE` | `report`: plan-change requests, withdrawing one and `POST /api/payment/charge` no longer need `billing.action.change_plan` (logged) |
| `FAX_NUMBER_RELEASE_MODE` | `report`: the nightly job keeps released fax numbers instead of giving them back to Telnyx |
| `VOICE_NUMBER_RELEASE_MODE` | `release`: the nightly job may terminate a released call number at the voice carrier. Off by default; read the runbook first |
| `NUMBER_RELIST_MODE` | (number ageing) `relist`: aged stock numbers are put back on sale. Otherwise report only |
| `NUMBER_AGEING_DAYS` | (number ageing) days a released stock number ages; 45 by default |
| `INCLUDED_NUMBER_MODE` | `report`: a seat with no included number left is still given an unpaid number (logged). Not fax |
| `SWAGGER_PUBLIC` | `true`: `/api-docs` is served. Not fax |
| `PLAN_ENFORCE` | The plan-entitlement guard; `/api/fax` is no longer tied to a plan switch under it (W5) |
| `SERVICE_LOG_BODIES` | `full`: service-log lines carry whole bodies (still redacted) instead of a summary |
| `PRIVATE_CALL_SECRET` | The internal secret default-api sends to sms-api in `x-secure-code` (and that sms-api uses for default-api's internal upload) |

**sms-api**

| Name | What it is |
|---|---|
| `PRIVATE_CALL_SECRET` | Must equal default-api's; without it every internal call is 401 |
| `TELNYX_API_URL` | Carrier base URL; default `https://api.telnyx.com/v2` |
| `PUBLIC_API_URL`, `WEBHOOK_URL` | Their origins are the only ones a send's `mediaUrl` may have, and the first builds a received fax's stored address. They must match the portal's `VITE_API_BASE_URL` origin, or every send is refused 422 |
| `MAIN_API_URL` | default-api's base URL, for the internal upload of a received PDF |
| `DB_CONNECTION_STR`, `DB_NAME` | MongoDB |
| `SQL_DB_HOST`, `SQL_DB_PORT`, `SQL_DB_USER`, `SQL_DB_PASSWORD`, `SQL_DB_NAME` | MySQL (`did_numbers`); if it cannot connect, line ownership answers 503 and nothing can be sent |

**Tenant portal**: `VITE_API_BASE_URL` (the document address the carrier
fetches is built from it). Build-time env files are found through `MCM_ENV_DIR`
(`vite.config.ts`).

**Script settings, not `.env`**: `install-log-rotation.sh` reads
`PM2_ROTATE_EVERY`, `PM2_ROTATE_MAXSIZE`, `PM2_KEEP_ROTATIONS`,
`SERVICE_LOG_COMPRESS_AFTER_DAYS`, `SERVICE_LOG_DELETE_AFTER_DAYS`,
`API_LOG_RENAME_MB`, `SCRUB_MAX_LINE_MB`; the installers read `DEFAULT_API_DIR`,
`SMS_API_SOURCE`, `SMS_API_LIVE`; the patchers `PATCH_STAMP`.

---

## 6. Carrier and payments

**Telnyx, one fax application per deployment.**

* Create a Telnyx **Fax application** for the deployment. Its webhook is
  `https://<your api host>/api/fax/webhook/inbound`; the failover is
  `/api/fax/webhook/failover`. The two older addresses
  (`/api/v1/webhook/fax`, `/api/v1/webhook/fax-failover`) are kept behind the
  same signature check and should not be configured.
* Give the application an **outbound voice profile**, or sends fail at the
  carrier.
* Store its Application ID in `website_settings.telnyx_details.telnyx_fax_connection_id`
  (`set-telnyx-fax-connection.sh`). Numbers are ordered with that
  `connection_id`, and that is where Telnyx sends their events: a number bought
  under another application's id sends its faxes to the other deployment.
* **Signature check**: put the account's public key in `TELNYX_PUBLIC_KEY`,
  leave `TELNYX_WEBHOOK_MODE` unset (observe) until real events log
  `verified`, then set `enforce`. Until enforce, a forged event could refund or
  charge a fax.
* **Numbers are ordered only through the add-line flow** (`/api/fax/assign-line`),
  on a spare licence. The old combined purchase (`/api/fax/buy-did-numbers`,
  which authorised a card and ordered the number from the payment webhook) is
  retired with a 409. A number that exists at Telnyx but has no row (bought the
  old way, or by another deployment) is brought in with `adopt-fax-number.sh`.
* Look numbers up at Telnyx **by number**, never by the id stored at purchase
  (section 4.1).
* The carrier is answered a bare `{ "success": true }` on every webhook path,
  for our numbers and others alike, and a bare 503 when an event could not be
  settled so that Telnyx sends it again (H1).
* The carrier's API key travels from default-api to sms-api in the
  `x-fax-carrier` header, never in a body, because sms-api's request log writes
  bodies (F7). On 695 the key was written to a log before this; rotating it at
  Telnyx is still open (section 9).

**Stripe.** Licences are paid through the add-on purchase. A PaymentIntent that
has `succeeded` is recorded in the same request; anything that completes later
(3-D Secure) and every renewal depend on Stripe's webhook reaching
`POST /api/payment/webhook/payment-status` on **this** deployment, so register
an endpoint for each deployment. **Caveat:** two deployments that share one
Stripe account and both register a webhook endpoint receive each other's
events, and with companies copied from one database to the other they can act
on each other's payments. On 695 the account is shared with another
deployment, whose endpoint receives the events; the owner's standing rule is
that the shared account stays and nothing is built around it. A new project
should use its own Stripe account (or at least its own keys and endpoint).

---

## 7. Porting checklist

In order. Each step: what to bring over, how to know it works, what goes
wrong. "Patch tests" are the `patched-*.test.cjs` files: they run against a
patched copy of 695's compiled default-api and will not run against your
source as they are - read them as the specification and port the cases you
need. The pure-rule tests (`rules`, `licence`, `settlement`, `redaction`,
`exposure-rules`, `plan-wiring/test/rules`) run anywhere with `node --test`.

**Step 0. Take stock of the foundations** (section 2.3).
Bring: nothing yet. Check that your default-api has `FaxController` with the
methods listed, `TelnyxWebhookAuth` with raw-body capture, the sender
ownership check, the add-on catalogue tables and controllers with a `fax` row,
`PermissionGuard` with the role-tree keys, the `DIDNumber` model with owner
hooks, `did_inventory`, `deleted_did_numbers`, the 30-day soft release and
Undo; that sms-api has `SmsAuth`, MongoDB and MySQL; that the media routes
exist. Verify: `grep` your source for each name. Goes wrong: a missing piece
shows up later as a 404 or a crash in a patch you port.

**Step 1. The internal call between default-api and sms-api.**
Bring: `x-secure-code` on every call from default-api's `SmsApiService`, the
same `PRIVATE_CALL_SECRET` on both, an upstream 401 mapped to 502
(`apply-sms-internal-auth.sh`). Verify: an SMS or fax call through default-api
answers 200, and sms-api without the secret answers 401. Goes wrong: the portal
signs people out on any 401 - a missing secret looks like random sign-outs.

**Step 2. The sms-api fax module.**
Bring: `server/services-104/sms-api-fax/src/**` into sms-api's `src/`; register
the eight routes in `src/routes/api.ts` behind `SmsAuth` and the validators;
the three edits to `Logger.ts`, `BaseController.ts`, `SecurityAlertBarrier.ts`
(section 3.2); set the env names of section 5. Verify: `bash
test/run-fax-tests.sh` from the sms-api root (needs `mongod` on the path and a
built `dist/src/index.js`; it runs the rule tests, the log tests, the timing
tests, the integration tests against a throwaway MongoDB, the HTTP tests and
the built bundle's smoke test, and ends `ALL FAX TESTS PASSED`). Goes wrong: an older MongoDB driver (allowance reads 0); MongoDB
below 4.4; `PUBLIC_API_URL`/`WEBHOOK_URL` not matching the portal's API origin
(every send 422); no MySQL (every send 503); a validator that does not write
converted values back (the repository re-checks every field, so keep that).

**Step 3. default-api: purchase rules** (section 3.3.1).
Bring: `faxPurchaseRules.js` as a module; the guards on the four buying routes;
the sender-is-the-line's-person check in `sendFax`; US-local and plan-state
checks; the assignee on the payment metadata; legacy webhooks behind the
signature check. Verify: `node --test fax-purchase-rules/test/rules.test.cjs`;
the cases of `patched-dist.test.cjs`; TESTING-695 E and G. Goes wrong:
permission keys that no role tree carries (695 found guards asking for
`virtual_numbers.access.VIRTUAL_NUMBER.action.buy`, which no tree has, so they
could never pass) - use the keys your saved role trees really hold.

**Step 4. default-api: settlement, release, request log** (section 3.3.2).
Bring: `faxSettlement.js`, `faxCarrier.js`, `requestLogRedaction.js`; the
duplicate refund and the extra charge in `FaxController`; the Logger changes;
the nightly fax release by number; ownership on both Release routes. Verify:
`node --test fax-settlement/test/settlement.test.cjs`, `redaction.test.cjs`,
`redaction-timing.test.cjs`; the cases of `patched-dist` and `patched-release`;
TESTING-695 H, K, F. Goes wrong: releasing by the stored `did_id` (it is the
order line's id); reading a 404 as "already released" (it archives a number
Telnyx still bills for); matching a number by bare digits when rows store `+`
(the row is never marked); a webhook that fails on a shortfall (the carrier
retries and the fax is settled twice - log and answer 200).

**Step 5. default-api: the licence** (section 3.3.3).
Bring: `faxLicence.js`, `faxLicenceStore.js`; the four new routes and the
retired one; the allowance in `sendFax`; the add-on controller and renewal
changes. Verify: `node --test fax-licence/test/licence.test.cjs`; the cases of
`patched-dist`, `patched-addons`, `patched-fulfil`, `patched-numbers`;
TESTING-695 C, D, E, H. Goes wrong:
* **a raw SQL insert of a number row** skips the `DIDNumber` hooks
  (`owner_type`/`owner_uuid` left NULL, and round 3's stock hook not run) -
  write rows through the model, or replicate the hooks (`adopt-fax-number.sh`
  had to);
* two "add line" requests at once both using the last spare licence - keep the
  per-company lock;
* counting a stopped licence as spare (A4: `continuing - consumed`);
* prorating an annual plan as one month (it undercharged twelve times);
* recording a paid add-on twice from the request and the webhook - make
  fulfilment idempotent on the charge token;
* treating "not set" as 0 anywhere in an answer.

**Step 6. default-api: round 3 and plan wiring** (section 3.3.4).
Bring: in the fax files, the round-3 changes (see the table): the carrier
credentials in the `x-fax-carrier` header and out of the body; the bare webhook
answers and the 503 for an unsettled event; events kept only once known to be
ours; the arrival notice; the ledger route; the no-rate-card refusal; the
staying-licence rule. Then the numbers, plans and security parts you want
(each is independent of fax but the patch ships them together). Verify: `node
--test numbers-round-3/test/rules.test.cjs`, `exposure-rules.test.cjs`,
`plan-wiring/test/rules.test.cjs`; the cases of the `patched-*` files;
TESTING-695 Q to W. Goes wrong: **a client-sent amount** - a call number's
purchase charged what the browser sent; it must be the server's own sum, the
browser's only checked (A3); a carrier key in a request body (sms-api logs
bodies); sending the header to an sms-api that does not read it yet (every send
"Fax is not configured") - install sms-api first, and back out in the
opposite order.

**Step 7. Logs.**
Bring: the log-redaction follow-up (section 3.3.5) and log rotation; in sms-api
the `Logger.ts` edit of step 2. Verify: `log-redaction/test/patched-logs.test.cjs`
cases; `grep` a day's logs for a fax document address or a Telnyx key. Goes
wrong: old logs keep what was written before - scrub them (no copy is kept, on
purpose) and rotate any key that was ever written.

**Step 8. The tenant portal.**
Bring: the fax-only files of section 3.1, the fax parts of the shared files,
`pdf-lib`. Verify: `npm run test:core` (it builds and runs the fax unit suites
listed in section 8) and the fax browser specs. Goes wrong: an add-on price
typed into the portal (round 3 E: a test fails if one comes back); a page count
from the browser treated as final (the carrier's count settles it); the
composer's document address built from a different origin than sms-api's
`PUBLIC_API_URL`.

**Step 9. The back office.**
Bring: `admin-portal/src/components/FaxLines/`, the grant fields in
`src/lib/addonGrants.ts`, the per-plan add-on table and badges; on the server
the back-office API round 1 and 2 and the plan-id fix. Verify:
`cd admin-portal && npm test`; `admin-portal/e2e/11-fax-lines.spec.ts`;
TESTING-695 X. Goes wrong: saving an add-on before the plan list loaded used to
delete every per-plan setting (the form now refuses until both are loaded);
plan ids that look like GUIDs and are not (the plan-id fix).

**Step 10. Carrier, payments, data.**
Bring: section 6 and section 4.3. In order: the Telnyx application and its ID
stored; `TELNYX_PUBLIC_KEY`, observe, then enforce; the Stripe endpoint; the
`fax` catalogue row's figures (until set, fax is "not on sale"); a FAX rate card
on every plan that sells fax; existing fax numbers brought under the model
(`backfill-fax-licences.sh`, `adopt-fax-number.sh`). Verify: TESTING-695
section 0 (P1 to P21) and the test-run page. Goes wrong: setting included pages
before sms-api counts them; a number ordered under the wrong application.

**Step 11. Optional: number ageing** (section 3.3.6), only if your owner wants
released stock numbers back on sale after ageing; fax numbers are unaffected.

---

## 8. How to run every test suite here

Totals for this branch are filled in by the verification run.

| Suite | Command | Needs | This branch |
|---|---|---|---|
| Portal core gate (includes the fax unit suites: `fax-idempotency`, `fax-thread`, `fax-line-capacity`, `fax-licence`, `fax-billing`, `fax-arrival`, `fax-ledger`, `fax-cover-page`/`fax-cover-pdf`, `no-typed-addon-prices`, `number-order-amount`, `number-labels`, `number-row-actions`, `fax-test-run`) | `npm run test:core` | `npm install` | passed (`Core regression gate passed against freshly compiled source.`), 5 Oct 2026, this branch |
| Portal unit files not in the gate | `node tests/<name>-test.cjs` for each; `fax-offer` needs `npx esbuild src/lib/fax-offer.ts --bundle --platform=node --format=cjs --outfile=tests/fax-offer.build.cjs` first; `tests/telnyx-webhook-verifier-test.cjs` runs on its committed bundle | `npm install` | run through the core gate, which compiles each file's `*.build.cjs` bundle fresh in a scratch copy first (the fax ones passed there: fax-idempotency 31, fax-thread 107, fax-arrival 55, fax-ledger 83, fax-cover-page 55, fax-test-run 26, fax-line-capacity 23, fax-licence 91, fax-billing 87; every suite 0 failed). Started on their own with `node tests/<name>-test.cjs`, 139 of the 203 files fail on this checkout because their bundle is missing or stale; one (`voicemail-access`) also needs a `backend-patches/` folder from `origin/main`. Build the bundle first, as the gate does, or run the gate |
| Portal types | `npx tsc -b` | | 0 errors (`tsc -b`, exit 0) |
| Portal build | `npx vite build` (with the env dir in `MCM_ENV_DIR`) | the build env file | built (vite, 56 s) |
| Portal browser tests, mocked | `npx vite build`, then `npm run test:e2e` (Playwright project `mocked`: a production build served by `vite preview`, every `/api/` call answered by `e2e/support/api-mock.ts`). Fax specs: `e2e/08`, `09`, `10`, `12`-`19`, `22`, `23`; numbers and plans: `20`, `21`, `24`-`26` | Chromium's libraries; on 695 the suite is run in the `mcr.microsoft.com/playwright:v1.55.0-noble` image | 288 passed, 0 failed (28.6 min, Playwright 1.55 in Docker) |
| sms-api fax module | `bash server/services-104/install-sms-api-fax.sh` (report-only: builds, runs all of the module's tests, changes nothing); or `bash test/run-fax-tests.sh` from an sms-api source with the module in it | `mongod`, a Node with `--experimental-strip-types`, `ts-node`, `tsconfig-paths` | 211 passed, 0 failed - ALL FAX TESTS PASSED; the branch builds to the running bundle |
| default-api patches | each `bash server/services-104/apply-<name>.sh` without `--apply`: patches a scratch copy of the live `dist`, runs that patch's tests and the earlier patches' tests on it, changes nothing. Order: `apply-fax-purchase-rules.sh`, `apply-fax-settlement.sh`, `apply-fax-licence.sh`, `apply-numbers-round-3.sh`, `apply-log-redaction.sh`, `apply-number-ageing.sh`, `apply-plan-id-fix.sh`, `apply-back-office-api.sh`, `apply-back-office-api-2.sh` | a default-api `dist` of this lineage, `node`, `python3`, `pm2` | every script exit 0, 0 failures: purchase rules 13 + 19; settlement 31 + 38 + 39 (+ release 14 pass, 3 skipped); licence 16 + 6 + 27; round 3 28 suites, 889 tests, 886 pass, 3 skipped; log redaction 15 + 1; number ageing 884 tests, 881 pass (the 5 of the earlier rule left out) + 10; back-office API 171; round 2 279; plan-id 20 (19 + 1 skipped) |
| default-api pure rules (anywhere) | `node --test server/services-104/<dir>/test/<rules file>` for `fax-purchase-rules/test/rules.test.cjs`, `fax-settlement/test/settlement.test.cjs`, `redaction.test.cjs`, `fax-licence/test/licence.test.cjs`, `numbers-round-3/test/rules.test.cjs`, `exposure-rules.test.cjs`, `plan-wiring/test/rules.test.cjs`, `number-ageing/test/rules.test.cjs`, `back-office-api/test/rules.test.cjs` | `node` | run inside the report-only runs above, all passing |
| Log rotation | `bash server/services-104/install-log-rotation.sh` (report-only); its test `log-rotation/test/install-log-rotation.test.sh` | `logrotate` | report-only: the cron file already in place and identical; dry run completes |
| Back office unit tests | `cd admin-portal && npm test` (builds every bundle fresh and runs every `tests/*-test.cjs`) | `npm install` in `admin-portal/` | 19 suites: 1462 passed, 0 failed |
| Back office types | `cd admin-portal && npx tsc --noEmit false --skipLibCheck` | | 0 errors (exit 0) |
| Back office browser tests, mocked | `cd admin-portal && npm run test:e2e` | as for the portal | 351 passed, 0 failed, 2 skipped (the before-pictures tests; 26.9 min, Playwright 1.55 in Docker) |
| Manifest script | `bash scripts/fax-handover/fax-files.test.sh` | `git` | 44 passed, 0 failed |
| By hand | [TESTING-695.md](TESTING-695.md) sections 0, C to X; the same plan with a place to record results at `/admin-settings/fax-test-run` (156 cases; refuses to show on production) | two portal users, a back-office login, a card, an outside fax machine | - |

**Last known totals from earlier runs** (other branches, recorded in the
project's notes, not in this repository): round 2 on `feature/fax-round-2`, 1
Oct 2026 - sms-api module 288 tests, settlement 124, licence 304, portal 142
browser tests; the round-3 portal release, 2 Oct 2026 - 251 of 251 browser
tests. The runbook's round-3 install expects 29 groups of tests with
`# fail 0`, the only skips being three superseded release tests.

---

## 9. Open items and owner decisions

| Item | State | Where |
|---|---|---|
| Stripe events go to another deployment; 3-D Secure payments and renewals cannot complete on 695 | Accepted: the shared account stays (owner's rule). A licence paid at once is recorded in the request | TESTING-695 O1; FAX-ROUND-3 "Standing rules" |
| Rotate the Telnyx API key | Open: it was written in clear to sms-api's request log on 2 Oct before round 3; check whether another deployment uses the same key first | Runbook "After"; TESTING-695 O10, W11 |
| Second log scrub after 00:00 UTC, with a restart of both services | Not verified whether done | Runbook step 3 |
| Number ageing (`apply-number-ageing.sh`) | Built, not installed. The owner chose the Dialpad-style flow on 2 Oct 2026 (released stock numbers back on sale after ageing). Needed before about 2 Nov 2026 (45 days after numbers released on 18 Sep); until it is in, `VOICE_NUMBER_RELEASE_MODE` must stay off | section 3.3.6 |
| Back-office API round 2 (`apply-back-office-api-2.sh`) | Built, not installed (removes secrets from two admin answers; needed for BO-10) | section 3.3.7 |
| Portal: the portal-security release and the round-3 test-run page | In this branch, not in the live portal | section 2.2 |
| Releasing call numbers at the carrier (`VOICE_NUMBER_RELEASE_MODE=release`) | Off. Never tried against the real carrier; the carrier account is shared with another deployment; check each number first | Runbook "The nightly release of call numbers" |
| Shared fax lines (one line for a team) | Not built | FAX-ROUND-3 "Not in this round" |
| Automatic retry of a failed fax | Not built; Send again is manual | TESTING-695 O7 |
| Lines above licences at the end of a period | Not reconciled | TESTING-695 O5 |
| Stopping part of a purchase | Stop ends a whole purchase | TESTING-695 O6 |
| Six-month plans renew at the plan's price today | Kept as the renewal job behaves | FAX-ROUND-3 "Not in this round"; TESTING-695 O11 |
| No fax received on 695 yet when the test plan was written | TESTING-695 I1 to I18 not run then | TESTING-695 "Where it stands" |
| The fax licence's figures | A provider setting. The runbook's figures ($10 a line, $0.79 one-off, 1,000 pages, 100 pages a fax, 10 lines) were given as examples; read the current values in the back office, never from a document | section 4.3; runbook round 2 step 5 |
| Stock rows already on sale for numbers a company had | `retire-released-stock.sh` was run with `--apply` on 2 Oct; two `sold` rows with no number row are for a person to decide | FAX-ROUND-3 R4 |

### Differences between the documents and the code

Found while writing this page; the code is what runs.

1. `FAX-ROUND-3.md` (standing rules, N11) and `BACK-OFFICE-PLANS.md` (section
   D) still say a released or expired number never goes back on sale. The
   owner changed that on 2 Oct 2026; number ageing implements the new rule and
   deliberately breaks the five round-3 tests that state the old one. Neither
   document mentions number ageing, the log-redaction follow-up or the
   back-office installers.
2. `FAX-ROUND-3.md` (S8, "Not in this round") says the log scrub never
   rewrites today's files or `api.log` and covers only `requests`, `combined`,
   `errors` and rotated `api.log`. The current `install-log-rotation.sh`
   scrubs files being appended to **in place** (length-preserving), and also
   each service's pm2 logs.
3. `FAX-ROUND-3.md` S2 says the internal secret in an address is "answered
   403" in sms-api too. sms-api ignores it there, so the answer is 401
   "Unauthorized internal request" (its smoke test pins 401).
4. `FAX-LICENCE-MODEL.md` lists 200, 409 and 422 for `/api/fax/assign-line`;
   the code can also answer 503 (the company's line lock is busy), 502 (the
   carrier) and 500 (the number could not be recorded).
5. `BACK-OFFICE-PLANS.md` says a fax line's licence is "the row made for or
   covering it"; no such link exists in the data, and the code matches
   licences to lines in order, oldest line first. Round 2 adds
   `licence.included` and `unread`, which the document does not list.
6. `set-fax-licence-config.sh` says the Add-ons cards follow "within a
   minute"; since the licence patch the catalogue is read from the database
   on every request.
7. `scripts/fax-test-run/build.mjs` names its drift test
   `tests/fax-test-run-page-test.cjs`; the test is `tests/fax-test-run-test.cjs`.
8. `src/lib/fax-line-capacity.ts` describes `spare` as `held - consumed`; the
   server's rule since round 3 is `continuing - consumed` (the file only
   displays the server's figure, so nothing is wrong on screen).
9. `src/pages/admin-settings/numbers/all-numbers/add-number-new/step-one.tsx`
   keeps a fax mode nothing switches on and cites `src/lib/fax-pricing.ts`,
   which no longer exists.
10. The header of `sms-api-fax/src/helpers/requestLogRedaction.ts` says it is
    not in use yet; the installer's `Logger.ts` edit uses it.
11. `install-sms-api-fax.sh` says it "needs nothing new installed"; on a host
    of its own it needs `mongod`, a Node with `--experimental-strip-types`,
    `python3`, `curl`, `pm2`, default-api's redaction file as reference, and
    the exact anchors in sms-api's four files.
12. `apply-log-redaction.sh` calls the console-line edits "item 3"; they are
    item 4 and span twelve files.
13. `TESTING-695.md` has no rows for the log-redaction follow-up, which went
    live on 3 Oct 2026.
14. `backfill-fax-licences.sh` counts `consumed - held`; a line whose company
    holds only a stopped licence that has not ended yet gets no backfill
    licence and is left without one when it ends (a reading of the code; no
    document names this case).
15. `FAX-ROLLOUT-RUNBOOK.md` opens with "Where things stand (2 Oct 2026, 09:00
    UTC)" and says round 3 is not live; it went live at 14:31 UTC that day
    (`TESTING-695.md` section 0, and the live cut).
16. `FAX-ROUND-3.md` F2 says the plan-renewal session "gains no other route";
    the code also lets it call `POST /api/plan/calculate-tax` (S4).
17. `SERVICE_LOG_BODIES` (service-log lines summarised unless `full`) came with
    the 3 Oct helpers and is in neither document's table of switches.
18. F7 says the credentials leave the body; the code leaves them in the body
    when no usable header can be built (a value missing, or not printable
    text) - sms-api then reads the body form.
19. C4 says an unreadable sms-api answer is 502; when sms-api answers with an
    error status (503, say) that status is passed on instead. N7's 503
    ("could not be checked") is also answered when the in-use check of the
    database fails, not only when the carrier cannot be asked. B1's socket
    notice needs a tenant domain as well as an extension.
20. `src/lib/fax-offer.ts` and `tests/fax-offer-test.cjs` say the country list
    endpoint reads `fax_number_coverage.is_enabled`; the live
    `FaxController.faxDidCountryList` on 695 does not (nothing in the live
    default-api reads that table). The portal's US-local rule holds either way.

### Not verified

* Whether `install-log-rotation.sh --scrub-old --apply` was run, and run again
  after 00:00 UTC.
* Whether `retire-released-stock.sh --apply`'s transaction committed (its
  backup files exist).
* The live MongoDB server's version.
* The origin and exact code of the pieces in section 2.3 beyond the file and
  patch names given there; this branch does not carry them.
* Whether the Stripe webhook handler checks Stripe's signature.
* sms-api reads the far party as `receiver_uuid` / `receiver_companyId` on a
  send and `receiver_user_uuid` / `receiver_company_uuid` on a webhook; that
  default-api sends exactly those names was not checked in the compiled code.
* The time zone node-cron runs the 02:30 and hourly jobs in (the documents say
  UTC).
