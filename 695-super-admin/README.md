# 695 Super-admin (back office): fixes and improvements

The complete source of the provider's back office ("super admin") as built
and run on the 695 deployment, with the admin API changes it needs. Use it to
bring the same screens and behaviour into your project.

| | |
|---|---|
| Source | `bideptart/695`, branch `feature/back-office`: `admin-portal/` at commit `803f8d5e` (its history from the first snapshot `c1fda8f1` is on that branch); backend from `fax/complete-build` at `766f9862` |
| Live on 695 | not yet: verified and waiting for its install. admin-695 still serves `a5092ea5` (the dashboard and Manage-drawer owner details), which this version contains |
| Checked | on commit `803f8d5e`: type-check 0 errors; `npm test` 23 suites, 1556 passed, 0 failed; browser suite 512 passed, 0 failed (8 picture-only tests skipped), at 9 widths and the short laptop heights (1366x625, 1280x600, 1440x720, 1536x730, 1920x940, 768x900, 390x664); `npm run lint` runs (about 1,088 problems, all in older code) |

## What it does (what was built)

* **Dashboard** - a platform overview. Headline figures for companies, billing
  this month (all records), new users, numbers in use and live fax lines.
  Charts for billing, growth and activity. Plan mix, number stock, a "needs
  attention" list and links to each screen. A figure the server does not send
  says "Not available", never 0.
* **Companies → Manage** - a drawer with Status, Plan, Validity, Funds and
  History tabs; each change asks for a reason and is kept in the history.
  - Who the company is: the account owner (or earliest user) with name,
    e-mail, phone, a copyable company ID, customer since, location, counts and
    the verified marks.
  - Plan change through a shared plan picker that shows each plan's state.
  - Unsaved changes ask before they are lost.
* **Company Plan Details** - what a company is on, holds and will be billed
  next, its pending plan change and the last admin actions.
* **Plans**
  - Every plan's state at a glance: active or deactivated, on the pricing page
    or not and why, has a fax rate card, companies on it, and its add-ons in
    one line.
  - Filters, and a **Pricing page** view laid out as the public page.
  - The plan form keeps the Support (CX) line and has included
    minutes/texts/MMS and "sold by sales only".
  - Add-ons can be set per plan in place, with an **Add-ons by plan** grid.
* **Add-ons**
  - A per-plan table of every plan: Add-on / Included / Not sold, with an
    optional own price. Saving is refused until both lists have loaded.
  - Named grant fields (fax pages included, most pages per fax) with JSON
    validation, and the list order.
  - A warning for an add-on that can be bought and changes nothing.
* **Number stock** - paged and responsive. Each number says what it is:
  on the shelf, held, sold (and to whom), released, failed, fax line.
* **Fax lines** - every fax line on the platform: company, holder, licence,
  pages used this month, state (live, released and waiting, gone). A carrier
  lookup per line, on demand.
* Plan ids are treated as opaque keys, so the plans whose seeded ids are not
  real GUIDs can be chosen.

**Round 2 and the foundations round (in this version):**
* **Companies list** - count chips (Total, Active, Trial, Expired, Inactive,
  Registration pending), status pills in words (never a bare dash), plan with
  its cycle and price, "Ends ... · n days left / Overdue n days", "11 of 12
  used" seats, and cards below 1024px. The table fits 1280 and 1366 with no
  sideways scroll.
* **Every drawer** (Manage, Manage selected, Add company, Assign number, and
  the plan and add-on forms) has:
  - a fixed heading and one scroll area;
  - the close button inside the panel;
  - the tab's action and its Reason box docked at the bottom and always in
    view, saying why it is disabled when it is;
  - a compact owner card first.
  - On phones every drawer scrolls and has a sensible minimum width.
* **Plans** - one state pill plus the pricing-page visibility in words,
  readable monthly and annual prices with the saving, separate Companies and
  Add-ons columns, an icon row menu, and cards on phones. The Pricing page
  view has cards that never spill.
* **Add-ons** - on sale or not and why, price and one-off fee, the named
  grants (e.g. pages per line and per fax), per-plan reach in colour, the
  "does nothing" warning, and a compact "Add-ons by plan" grid.
* **Number stock** - one row of count chips (sold, not in use, held, failed,
  expired, released "never back on sale", carrier cost), each number's state
  in words with its company, fax-line tag.
* **Fax lines** - led by the company and its holder, then the number, pages
  used of included as a bar, the licence and its state.
* **Foundations:**
  - the `xs`/`xxl` breakpoints are defined, so inputs and buttons keep their
    size on phones;
  - the number input's pattern no longer logs a console error;
  - `npm run lint` works again.

## What is in this folder

```
695-super-admin/
  frontend/admin-portal/      the whole back-office app (React 19, Vite 6,
                              Tailwind 4, TanStack Query, Redux Toolkit)
    src/components/           one folder per screen (Dashboard, Company,
                              CompanyPlanDetails, Plans, PlanPicker, AddOns,
                              DIDInventory, FaxLines, BackOffice = shared helpers)
    tests/                    unit tests (node, run by tests/run.cjs)
    e2e/                      browser tests (Playwright, mocked API, 9 widths)
    HANDOVER-PA9.md, SNAPSHOT-NOTE.md   notes from the original snapshot
  backend/services-104/       the admin API changes (default-api), as dist patches
    apply-back-office-api.sh  + back-office-api/     round 1 (live on 695)
    apply-back-office-api-2.sh + back-office-api-2/  round 2 (built, NOT installed)
    apply-plan-id-fix.sh      + plan-id-fix/         plan ids as keys (live)
    plan-wiring/              helpers round 1 relies on (next bill, per-plan add-on cell)
    install-admin-portal.sh   695's installer for this app (reference)
    tests/install-admin-portal-sandbox-test.sh
  docs/BACK-OFFICE-PLANS.md   the specification the screens and API were built to
```

## Implementing it in your project

### 1. Frontend (the app)

`frontend/admin-portal` is a complete, standalone app.

1. Compare it with your back-office app. The fastest route is to diff the
   folders, e.g. `git diff --no-index <your-admin-app>/src frontend/admin-portal/src`.
   Then bring the screens over folder by folder (`src/components/<Screen>`),
   plus the shared helpers they import: `src/components/BackOffice`,
   `src/components/PlanPicker`, `src/lib/*`.
2. Or run it as it is:
   ```
   cd frontend/admin-portal
   npm ci
   cp env.example .env       # then fill in the four variables below
   npm run dev
   ```
   The variables are `VITE_API_BASE_URL`, `VITE_API_BASE_URL_DUP`,
   `VITE_WEB_APP_URL` and `VITE_TURNSTILE_SITE_KEY`. Never commit an `.env`.
3. Check it:
   ```
   npm test                  # unit tests
   npx tsc --noEmit false --skipLibCheck
   npm run build
   npm run test:e2e          # browser tests; needs Chromium (Playwright 1.55)
   ```
   The browser tests answer every request from `e2e/support/api-mock.ts`.
   Nothing reaches a real server, and the env file they build with
   (`e2e/env/.env.e2e`) holds only made-up hosts.

### 2. Backend (default-api)

The screens call these admin endpoints. All are behind the admin guard.

| Endpoint | Where it comes from |
|---|---|
| `admin/dashboard`; `admin/company/list`, `create`, `info/:uuid`, `member/list`, `assign-did`; `admin/plan/list`, `info`, `create`, `update`, `upsert`, `delete`, `change-status`, `get-rate`, `role-features`; `admin/addon/list`, `upsert`, `delete`, `change-status`; `admin/billing/info`, `delete`; `admin/did/inventory/list`, `levels`; `api/admin/login-with-token`; `did/country-list`; `plan/calculate-tax` | the existing default-api (the routes the original back office already called) |
| `admin/company-ops/status`, `plan`, `validity`, `funds`, `history` | existing admin company-ops (mycountrymobile-web: `backend-patches/admin-company-ops-104-131`) |
| `admin/plan/list` gains `companies_count`, `companies_active_count`, `on_pricing_page`, `addons[]` with `override`; `admin/addon/list` gains `does_something`; new `admin/company-ops/overview`, `admin/fax/lines`, `admin/fax/lines/carrier`; stock rows gain `is_fax_line`, `sold_to`, `state` | `apply-back-office-api.sh` (marker `MCM_BACK_OFFICE_API_V1`) |
| `admin/company/info` and `admin/login` answer named fields only (no payment id, db name or password hash); fax-line licence `included`; `unread` where a part could not be read; a limit on the carrier lookup | `apply-back-office-api-2.sh` (marker `MCM_BACK_OFFICE_API_V2`) |
| plan ids accepted as keys in `company-ops/plan` and `addon/upsert` | `apply-plan-id-fix.sh` (marker `MCM_PLAN_ID_V1`) |

Every screen also works, saying less, against a server WITHOUT these
additions: they were installed as separate steps.

**Porting the backend.** On 695, default-api exists only as compiled
JavaScript, so every change is a "dist patch". Each folder's `patch_dist.py`
(or equivalent) holds the exact original code it looks for and what replaces
it, plus new helper files (e.g. `back-office-api/helpers/backOffice.js`) and
tests. Each script's header names the controller and method it changes and
why. In a TypeScript source repository, make the same change in the same
controller. Then use the tests under each folder's `test/` as the
specification.

* Round 1 refuses to install unless the fax round-3 markers are present. They
  are in `695-fax/backend/services-104/numbers-round-3`, on the
  `695-Fax-Build-Fixes` branch: install or port round 3 first.
* Order on a 695-like server: round 3 → `apply-plan-id-fix.sh` →
  `apply-back-office-api.sh` → `apply-back-office-api-2.sh`.
  - Each script is report-only by default: it patches a scratch copy, runs
    the tests and changes nothing.
  - `--apply` installs. It restarts default-api, probes it, and puts the
    previous files back if the probe fails.
* The scripts are written for the 695 server layout (compiled default-api in
  `/var/www/prod/default-api/dist`). Elsewhere, read them as the
  specification rather than run them.

## Known issues and open items

* `tailwind.config.ts` is still not loaded on purpose: it redefines sm/md/lg/xl
  (768/1024/1280/1500) away from the Tailwind defaults every screen was built
  and tested on. Only its `xs` and `xxl` breakpoints are taken, in `@theme`.
* `npm run lint` reports about 1,088 problems, all in older code; the files
  changed by this work are clean.
* Not in this version yet: the redesign of a company's own pages (Companies →
  a company → its tabs). It will be added to this branch when it passes review.
* Backend requests found while building (not done; frontend only):
  1. the owner's name and e-mail on the companies list row, and a real owner
     flag;
  2. suspended vs deactivated on the list row;
  3. quarterly and half-yearly plan prices;
  4. the platform call series of `admin/dashboard` is always a stand-in of
     zeros;
  5. billing totals count every status;
  6. `admin/company/member/list` has no organisation check;
  7. `MeetingController.dashboard` can answer twice.
