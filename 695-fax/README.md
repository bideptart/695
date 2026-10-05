# 695 Fax build

The complete fax module as built and run on the 695 deployment, laid out for
developers bringing it into another project: tenant portal (frontend), SMS
service and main API (backend), the back office's fax screen, and the docs.

| | |
|---|---|
| Source | `bideptart/695`, branch `fax/complete-build`, commit `766f9862` |
| Model | Dialpad-style per-line fax licence: a company buys fax-line licences (an add-on); each line is a dedicated fax number given to one person; pages beyond the monthly allowance are charged per page |
| Checked on that commit | portal core gate passed, type-check 0 errors, build OK, 288 browser tests passed; SMS fax module 211 tests passed; every default-api patch's report-only run passed with 0 failures |
| Detailed guide | **`docs/FAX-HANDOVER.md`** - flows, every file and patch, data, configuration, porting checklist, open items |

## What is in this folder

```
695-fax/
  frontend/
    tenant-portal/      fax files at their paths in the portal (src/, tests/,
                        e2e/, scripts/fax-test-run/) - copy them into the portal root
    admin-portal/       the back office's fax files (Fax lines screen, its tests)
                        - the whole back office is in 695-super-admin
    integration/
      fax-wiring.patch        the changes to 6 shared files the fax code calls
      695-versions/           those 6 files, the router and the browser-test mock as they are on 695, for reference
      fax-module-paths.txt    the 232 paths of the module (used by the git route below)
      fax-wiring-paths.txt    the 6 shared files
  backend/services-104/  the server side, in the layout the scripts expect
    sms-api-fax/             the SMS service's fax module (TypeScript source + tests)
    install-sms-api-fax.sh   695's installer for it
    fax-purchase-rules/, fax-settlement/, fax-licence/, numbers-round-3/,
    number-ageing/, log-redaction/, plan-wiring/, back-office-api*/, plan-id-fix/
                             default-api changes, each with its apply-*.sh, helpers and tests
    log-rotation/ + install-log-rotation.sh, backfill-fax-licences.sh,
    set-fax-licence-config.sh, set-telnyx-fax-connection.sh, adopt-fax-number.sh,
    retire-released-stock.sh, fix-sms-api-mysql.sh, apply-sms-internal-auth.sh
                             operations scripts
  docs/                 FAX-HANDOVER.md, FAX-LICENCE-MODEL.md, FAX-V2-CONTRACT.md,
                        FAX-ROUND-3.md, FAX-ROLLOUT-RUNBOOK.md, TESTING-695.md,
                        BACK-OFFICE-PLANS.md; tools/fax-files.sh (the manifest script)
```

## Implementing the frontend (tenant portal)

This was rehearsed on mycountrymobile-web's `main` as of 1 Oct 2026:
- 217 files are new, 9 older fax files are replaced and 6 are already identical;
- `tsc -b` gives 0 errors and `vite build` succeeds.
Run these from the portal's root, in Git Bash on Windows.

1. Copy the files into place:
   `cp -r 695-fax/frontend/tenant-portal/. .`
2. Add the PDF library the fax cover page needs:
   `npm install pdf-lib@1.17.1 --save-exact`
3. Wire the six shared files. The patch changes:
   - `src/services/api/index.tsx` and `routes.tsx`: the fax API calls;
   - `src/lib/number-labels.ts`: `isFaxLine`, `withoutFaxLines`;
   - `src/lib/addon-purchase.ts`: the free-quote helpers;
   - `src/lib/csv-download.ts`: `csvSafeCell`;
   - the number checkout's payment dialog, which stops calling the retired
     fax purchase routes.

   Run `git apply --3way 695-fax/frontend/integration/fax-wiring.patch`.
   A three-way merge needs 695's objects: if git says the repository lacks
   them, first run `git fetch https://github.com/bideptart/695.git fax/complete-build`.
   Resolve any conflict by keeping both sides' functions; the files in
   `integration/695-versions/` show the target. The patch also carries a few
   non-fax lines from 695 (unused API functions). Review it.
4. The router: do not merge 695's router, because its diff brings non-fax
   pages. The only fax route is the optional hand-run test plan, under the
   admin settings routes:
   `const FaxTestRun = lazy(() => import('@/pages/admin-settings/fax-test-run'));`
   and a route `path: 'fax-test-run'`, `guard={{ adminOnly: true }}`. Copy
   the block from `integration/695-versions/src/router/index.tsx`.
5. Check: `npx tsc -b`, `npm run build`, `npm run test:core`, `npm run test:e2e`.
   The fax browser specs answer every call from `e2e/support/api-mock.ts`.
   That is a shared file, so it is not copied: take its fax answers from
   `integration/695-versions/e2e/support/api-mock.ts` into your mock first.

## Implementing the backend

On 695 the main API ("default-api") runs from compiled JavaScript, so every
change is a dist patch. Each script is report-only by default: it patches a
scratch copy, runs the tests and changes nothing. `--apply` installs it.
The scripts are written for the 695 server layout; elsewhere, use them as
the specification. Each patch folder holds the original code it looks for,
its replacement, new helper files and tests. `docs/FAX-HANDOVER.md` section 3
names, for every patch, the controller and method it changes and why, so the
same change can be made in a TypeScript source repository.

| Order | Piece | What it does | On 695 |
|---|---|---|---|
| 1 | `install-sms-api-fax.sh` + `sms-api-fax/` | the SMS service's fax module: send (idempotent), history, inbound webhook, settlement by the carrier's page count, page allowance per line, usage | live |
| 2 | `apply-fax-purchase-rules.sh` | who may buy and assign a fax line; US local only; no trial or expired plan | live |
| 3 | `apply-fax-settlement.sh` | charge or refund by the carrier's page count; release a number by looking it up at Telnyx | live |
| 4 | `apply-fax-licence.sh` + `backfill-fax-licences.sh` + `set-fax-licence-config.sh` | the per-line licence (spare licences, add a line, allowance) | live |
| 5 | `apply-numbers-round-3.sh` | tenant scoping of number handlers, release with a 30-day cooling-off, server-computed number price, permissions, inbound-fax notification, fax ledger, carrier key in a header | live |
| 6 | `install-log-rotation.sh`, `apply-log-redaction.sh` | rotate and scrub logs; keep secrets and documents out of them | live |
| 7 | `apply-number-ageing.sh` | released call numbers from the platform's stock age 45 days and go back on sale; fax numbers go back to the carrier after 30 | built, NOT installed |
| - | `apply-back-office-api*.sh`, `apply-plan-id-fix.sh` | the back office's API (Fax lines and more) - see 695-super-admin | round 1 and plan-id live, round 2 not installed |

They stand on foundations mycountrymobile-web already has under
`backend-patches/`:
- `fax-hardening`: the Telnyx webhook signature check, sender ownership and
  raw-body capture;
- `addon-catalogue`: the add-on tables and the `fax` row.

**Settings and data** (details in the guide, sections 4-6):
- The `addon_catalogue` row `fax`: price, setup fee, `max_qty`, and `grants`
  with `fax_included_pages` and `fax_max_pages_per_fax`.
- Per-plan `addon_plan_overrides`, and each plan's fax rate card for pages
  beyond the allowance.
- Environment variable names only - never commit values:
  - `TELNYX_WEBHOOK_MODE`, `TELNYX_PUBLIC_KEY`;
  - `PRIVATE_CALL_SECRET`;
  - `VOICE_NUMBER_RELEASE_MODE`, `NUMBER_RELIST_MODE`;
  - `ADDON_PERMISSION_MODE`, `NUMBER_RELEASE_PERMISSION_MODE`,
    `PLAN_CHANGE_PERMISSION_MODE`.
- Carrier and payments:
  - Telnyx: one fax application per deployment, with its webhook set to
    `<api>/api/fax/webhook/inbound`.
  - Stripe: one webhook endpoint per deployment. Two deployments sharing a
    Stripe account process each other's events.

## Known pitfalls (from building it on 695)

* Insert numbers through the API's model, not raw SQL. The `DIDNumber` save
  hook fills the owner columns.
* Telnyx's order-line id is not the number's id: look a number up by its
  number.
* Never trust an amount the browser sends; compute it on the server.
* A paid add-on is fulfilled once, keyed on the payment, whether the webhook
  or the request gets there first.
* `docs/FAX-HANDOVER.md` lists 20 places where the older docs and the code
  differ, and what is still open.
