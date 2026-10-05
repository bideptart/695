# PA-9 — the platform console

**Branch** `build/platform-console-20260921`, on top of the snapshot commit
(see `SNAPSHOT-NOTE.md`). **Status: TESTED.** Not confirmed, not merged, not
deployed. Nothing was run against 181 and nothing was deployed anywhere.
**Nothing here has been seen in a browser.**

Two lanes, one branch:

- **PA-9a** — standing defects **D-2**, **D-5** and **D-6**, the broken ESLint
  config, and the permission-aware foundation. Sections 1 to 9 below.
- **PA-9b** — the console screens for the whole platform account service, in
  eight navigation groups. Sections 10 onwards.

---

## 1. D-2 — a refused request no longer signs the administrator out

### What it did before

`src/services/axios/apiInstance.tsx` had the same seven lines in both clients:

```
case 401:
  localStorage.clear();
  sessionStorage.clear();
  window.location.reload();
```

and, above the switch, an unconditional `showErrorToast(...)`. So **any** route
that answered 401 — including ones the administrator simply had no business
touching — signed them out, threw away the organisation they had selected, sent
them back to a login screen that gave no reason, and reloaded the page a moment
after raising the toast that would have explained it. That is why `/dnc` was
commented out of the navigation: opening it "dropped the session".

### What it does now

One pure decision function, `src/services/session/sessionPolicy.ts`:

| Answer | What happens | Session |
|---|---|---|
| **403** | "You do not have access to: *the act*." The act comes from the permission key when the server sends one | untouched |
| **401 on an auth endpoint** (`admin/login`, `auth/me`, `auth/reauth`, `auth/logout`, …) | signed out with a notice | ended |
| **401 anywhere else** | one session probe, de-duplicated across every request that failed at the same moment | kept unless the probe proves otherwise |
| — probe says alive | shown as a refusal | untouched |
| — probe says dead | signed out once, with a notice | ended |
| — probe unreachable | "we could not check your session either. You are still signed in." | **untouched** — a network blip must never cost a session |
| **202** | "Sent for approval. Another administrator has to approve this…" — neither a success toast nor an error one | untouched |

An auth endpoint is matched on the request **path**, so
`admin/company/login-with-token/abc` is not mistaken for `admin/login` and a
query string cannot disguise one.

Signing out now:

- clears auth state only, and **keeps `organisation_uuid` / `organisation_name`**;
- writes the reason and the page the administrator was on to session storage;
- **navigates** to the login screen (`router.navigate`) — it never reloads;
- happens **once**, however many requests failed together.

The login screen shows the reason, and `PublicRoute` sends them back to the page
they lost once they have signed in and an organisation is selected. The return
path is rejected unless it is a relative path inside this console, so it cannot
become an open redirect.

### Refusal as a screen state

- `<AccessDenied permission="…" />` — a page state (`src/components/AccessDenied/`).
- `<AccessDeniedRow />` — the same fact inside a table. `CommonTable` now draws
  this instead of the red "Unable to load this data right now / **Try again**"
  box when the failure was a refusal. "Try again" on a refusal is a lie, and the
  red styling is a different one.

---

## 2. Permission-aware UI foundation

- `src/services/session/permissions.ts` — the key catalogue from pack §5 plus the
  keys the existing routes need, each mapped to the **business act** it refuses
  ("view carriers", "play a recording") so a refusal reads as a sentence.
- `usePermissions()` (`src/hooks/usePermissions.ts`) and `<Can permission="…">`
  (`src/components/Can/`).
- `visibleNavSections()` filters the sidebar; a section left with nothing in it
  disappears along with its heading.

**Corrected in PA-9b.** The first pass was written against an assumed
`/auth/me` shape because the `platform-api` repo had not been found. It exists,
and the real answer is
`{ uuid, email, session_uuid, last_reauth_at, roles[], permissions[] }` — read
from the service's own source, not from the document. The catalogue is now the
one the service enforces (`packages/authz`), with the two-person, re-auth,
top-level-only and audited-as-a-read markers on each key, and the eight system
role bundles.

**It still degrades safely.** When the platform service is not in front of this
console the legacy login answer carries no `permissions` array and a role of
`SA`, which `derivePermissions` reads as **legacy-all**: every key allowed,
nothing hidden, the console behaves exactly as it does today. An answer with no
role at all degrades the same way.

**Hiding a control is a convenience; the server gate is the control.** That
sentence is in the code as a comment in four places, because a reviewer who
mistakes `<Can>` for protection will build a hole.

---

## 3. D-5 — the navigation

| Route | Before | Now | Key |
|---|---|---|---|
| `/carrier` | commented out of the nav | listed under Settings | `carrier.view` |
| `/dnc` | commented out of the nav | listed under Security | `dnc.view` |
| `/organisations` | unlisted, though every session is forced through it | listed under Management | `organisation.view` |

`/dnc` was restored **because the reason it was hidden is gone**: the page calls
`admin/campaign/dnc/list|add|remove|upload` through `apiClient`
(`src/components/DNC/actions.ts` + `routes.ts`). None of those is an auth
endpoint, so a 401 from them now goes to the probe and leaves the session alone.
Both routes are additionally wrapped in `<Can>` with an `<AccessDenied/>`
fallback. Every nav item carries a key, and a test asserts each of the eighteen
is in the catalogue (with a control: an invented key is not).

`/upsert-organisation-setting` gained a page title; it has no nav entry of its
own because it is reached from Organisations.

---

## 4. D-6 — cost, charge, profit, tokens, DID cost

`src/utils/honestFigures.ts`. The rule: **a number is shown only when the row
carries the thing that produced it.**

| Screen | Before | Now |
|---|---|---|
| Call Analytics · Cost | `0.000` on a real call | "Not yet available" + tooltip: *cost recording is not switched on … this is not a cost of zero* |
| Call Analytics · Profit | blank | "Not yet available" + tooltip naming the missing cost |
| Call Analytics · Charge | `0.000` | the figure, including a genuine zero — outbound rating really does run (pack C2). Only an **unrated** call reports itself as unrated |
| AI Management · Token Used | `---` | the count, including a genuine zero; an agent with no sessions says "Not yet available" |
| DID Cost | a grid of editable placeholder figures | a banner above the table: *placeholders, not carrier costs. They save, but there is no buy-side rate card behind them and no charge on the platform is worked out from them.* |

Cost and profit become real automatically: `hasCostSource()` looks for
`cost_source`, `cost_micros`, `usage_cost`, `usage_cost_id`, `vendor_cost` or
`carrier_uuid` on the row, so the day PA-4/PA-6 start writing cost rows the
columns start printing figures without another change here.

**What was not claimed.** The DID cost save posts `packages_cost` to
`admin/did/update-did-country` (`src/components/DIDNumber/action.ts:108`, route
`UPDATE_DID_COUNTRY_STATUS`), with a hand-written comment saying the endpoint is
shared with the status update. What the backend does with that payload **cannot
be proved from the console source**, so the banner says only what is provable —
that nothing downstream prices from these figures (pack D1: zero buy-side rate
card rows; C7: every metering row is `mode='report'`). Somebody with database
access should confirm whether the payload is stored at all.

---

## 5. ESLint

`eslint.config.js` line 10 read `...tsConfigs.recommended` — a name defined
nowhere, so `npm run lint` crashed before linting a single file. There was no
lint baseline in this repo because lint had never run. It is now
`...tseslint.configs.recommended`.

The codebase was **not** mass-fixed.

---

## 6. Numbers (both lanes)

| Measure | Before this branch | Now |
|---|---|---|
| `tsc --noEmit -p tsconfig.app.json` | **39 errors** | **38 errors** |
| `npm run lint` | crashed, linted nothing | runs |
| ESLint on the 67 files this branch **adds** | — | **0 problems** |
| ESLint on the 18 files this branch **modifies** | 78 errors, 8 warnings | 74 errors, 8 warnings |
| Plain-node tests | 3 suites, 157 assertions | **12 suites, 531 assertions**, all passing |
| Platform routes checked against the API documents | — | **184**, all found |

The "before" lint figure was measured by checking out the pre-branch copy of
each modified file into a scratch directory inside the worktree and linting
that, so it is the same rule set on the same files. The 74 that remain are
pre-existing (`//@ts-nocheck` headers, unused imports, explicit `any`) in large
legacy files this branch only touched in a few places; removing their
`@ts-nocheck` raises the `tsc` count, which the brief forbids. Four files
(`navigation.tsx`, `PublicRoute.tsx`, `LeftSidebar.tsx`, and `TextInput`'s prop
type) were typed properly instead, which is where the one-error improvement
against baseline comes from.

`npx vite build --mode unified` succeeds. `dist/` is removed and not committed.

The `.build.cjs` files in `tests/` are esbuild bundles of the source modules,
regenerated with, for example:

```
npx esbuild src/services/session/sessionPolicy.ts --bundle --format=cjs \
  --platform=node --outfile=tests/session-policy.build.cjs
```

---

## 7. Files

**Added**

```
src/services/session/sessionPolicy.ts     the decision, pure, no dependencies
src/services/session/sessionProbe.ts      the de-duplicated session probe
src/services/session/sessionEnd.ts        signing out without losing the place
src/services/session/apiFailure.ts        what the axios clients call
src/services/session/permissions.ts       the key catalogue and nav filter
src/hooks/usePermissions.ts
src/components/Can/index.tsx
src/components/AccessDenied/index.tsx
src/components/HonestCell/index.tsx
src/utils/honestFigures.ts
src/utils/readPath.ts                     safe reads out of four API envelopes
tests/session-policy-test.cjs + .build.cjs
tests/permissions-test.cjs + .build.cjs
tests/honest-figures-test.cjs + .build.cjs
```

**Changed**

```
eslint.config.js
src/services/axios/apiInstance.tsx        both interceptors
src/services/redux/userSlice.ts           endSession: auth state only
src/Widgets/Toaster/index.ts              refusal and pending-approval toasts
src/router/index.tsx                      navigator registration, Can on /dnc and /carrier
src/components/Layout/PrivateLayout/navigation.tsx
src/components/Layout/PrivateLayout/LeftSidebar.tsx
src/components/Layout/PublicRoute.tsx
src/components/Login/index.tsx            the "your session ended" notice
src/components/CommonTable/index.tsx      refusal is not a retryable error
src/components/CallHistory/index.tsx
src/components/AiStatistics/SystemAiAgent.tsx
src/components/DIDNumber/DIDPackageList.tsx
src/components/index.ts, src/hooks/index.ts
```

`/home/ucaas/UCAAS/mcm-repos/admin-portal` was not touched. `node_modules` is a
symlink into it and nothing was installed, updated or removed through it. No new
dependency was added.

---

# PA-9c — what the independent audit sent back

`docs/PA-AUDIT-2026-09-22.md` returned PA-9 **OPEN**. Four defects, all fixed
here. The audit was right on every one, and two of them falsified sentences in
this very document.

**D-PA9-1 (HIGH) — `AiUsage.tsx` rendered `$0.0000` for an AI cost nobody
counted.** The exact defect this lane exists to remove, in a file I never
opened, while its sibling in the same directory was fixed. It failed in both
branches: `undefined` took the `"$0.0000"` literal, and `null` passed the
`!== undefined` test because `Number(null)` is `0`. Three count columns beside
it read `?? 0`. All four now use `HonestCell`. That falsified section 4 of this
document, which claimed the D-6 pass was complete.

**Then the whole console was searched**, not just that file. `moneyFigure()` was
added to `honestFigures.ts` for money in ordinary units (micros already had
its own formatter), and every remaining renderer that could print a zero for a
value the API did not send now uses it:

| File | What it printed | What it prints now |
|---|---|---|
| `AiStatistics/AiUsage.tsx` | `$0.0000`, `0`, `0`, `0` | "Not yet available" with a tooltip |
| `Billing/index.tsx` | `0.00` from `parseFloat(value ?? 0)` | the same honest cell |
| `Company/index.tsx` (Wallet) | `0.00` | the same |
| `UserInfo/Screens/TopupBilling/index.tsx` | `0.00` | the same |
| `Plans/CostDetails.tsx` | `$0.00` from a shared `money()` | the same |
| `Plans/AddPlanDrawer.tsx` | `$0.00` from a shared `money()` | the same |
| `AddOns/index.tsx` | `$0.00` | the same |
| `UserInfo/Screens/PlanDetails/index.tsx` | `$0 / mo` | the same |
| `UserInfo/Screens/Profile/index.tsx` | `$0` | the same |

Form defaults were deliberately left alone: a number input that starts at 0 is
a value on its way **to** the API, not a claim about one that came back.
`CompanyPlanDetails/index.tsx:50` was left alone too — the line the search found
is inside commented-out markup.

`moneyFigure` and `countFigure` both refuse anything that is not a number or a
numeric string, because `Number(false)` and `Number([])` are both `0` and would
otherwise have printed as an amount. **19 new assertions**, including controls
that a real figure and a genuinely measured zero still print.

**D-PA9-2 (MEDIUM) — the re-auth replay was dead code.** `apiFailure.ts` read
`config.mcmClient`; nothing in `src/` ever wrote it. After a correct password
the original request was dropped with no toast. All three axios instances now
stamp themselves onto the config, the lookup is a pure `clientFor()` that can be
tested, and a failure to find a client now says so out loud instead of
disappearing. That falsified section 8 item 4 of this document.

This was caught by a browser test that does not exist, so the replacement is a
test that reads the source and asserts the key is written as well as read, with
the same control the auditor used (`mcmReplay` was written and read; `mcmClient`
was only read). **Proved against the unfixed tree: 3 of the new assertions fail
there and pass here.**

**D-PA9-3 — legacy money renderers.** The six files the audit named are in the
table above. The audit put them outside PA-9's claimed scope and inside standing
defect D-6's wording; they are fixed.

**D-PA9-4 — `TrustAndSafety.tsx` named `retention.view`** on the data-subject
request list, so a refusal there would have told the admin they could not view
retention policies. It now names `dsr.export`.

**Numbers after the audit fixes:** tsc **38** (unchanged; `AiUsage.tsx` lost its
`@ts-nocheck` and was typed properly at no cost). Lint on the 15 touched files:
66 problems before, 66 after, with `AiUsage.tsx` itself going from 2 errors to
0. **12 suites, 564 assertions, 0 failed** (was 531). Build succeeds; `dist`
removed.

**Still true, and still the reason this is TESTED and not CONFIRMED:** nothing
here has run in a browser, and D-PA9-2 is exactly the class of defect only a
browser would have caught. The source-level test narrows that gap; it does not
close it.

---

# PA-9b — the console screens

## 8. What the first pass got wrong, and what corrected it

PA-9a was written before the `platform-api` repository had been found, so parts
of it were built against an assumed contract. PA-9b read the service's own
source and documents and corrected four things. They are listed first because a
reviewer should know which claims were replaced.

1. **`/auth/login` answers `{ token, expires_at, mfa_required }`.** When a
   passcode is required that token is a **partial** one: it opens
   `/auth/mfa/verify` and nothing else. The login screen now has that second
   step.
2. **`/auth/me` answers `{ uuid, email, session_uuid, last_reauth_at, roles[],
   permissions[] }`** — not the assumed `{ admin, permissions, scope }`.
3. **A 401 from an auth endpoint is not automatically a dead session.** A wrong
   password, a rejected passcode and a fat-fingered re-auth all answer 401.
   Signing somebody out for a typo would have been defect D-2 in a new place.
   Only `SESSION_NOT_LIVE`, `NO_TOKEN`, `SESSION_MISMATCH`, `SESSION_REVOKED`,
   `ADMIN_NOT_ACTIVE` and the like end a session now; `BAD_CREDENTIALS` and
   `MFA_CODE_REJECTED` are failed attempts and are shown in place.
4. **403 `REAUTH_REQUIRED` is neither a refusal nor a sign-out.** It opens one
   re-auth dialog, shared by every request refused at the same moment, and
   replays the request **exactly once**. Cancelling refuses it for good: nothing
   is retried behind somebody who said no.

Two of PA-9a's own test assertions encoded the wrong behaviour and were
corrected, not weakened — each carries a comment saying so.

---

## 9. The eight navigation groups, and what is in them

26 screens and panels. Every list prints the row count and the `data_as_of`
stamp the service sent, never one from the browser's clock (pack G6). Every page
has loading, empty, error and refused states; a refusal is never dressed as a
breakage with a "Try again" button.

| Group | Screens | Files |
|---|---|---|
| **People & access** | Staff, Roles, Grants, Approvals, Audit log, Sessions & security, My account | `src/components/platform/people/` |
| **Customers** | Customers list, Customer detail (service state + impersonation), Impersonations, Provisioning | `src/components/platform/customers/` |
| **Pricing** | Rate cards + versions, Import rates wizard, Plan versions, Subscriptions + migration + drift | `src/components/platform/pricing/` |
| **Cost & margin** | Margin, carrier buy-card bindings, vendor price book, AI cost, number cost | `src/components/platform/cost/` |
| **Money** | Invoices + runs, Payments & collections (payments, dunning, credits, wallet), Revenue | `src/components/platform/money/` |
| **Reports** | Platform overview, Reports & collection (catalogue, views, schedules, collector, carrier quality) | `src/components/platform/reports/` |
| **Support** | Call trace, Company 360, Guided checks | `src/components/platform/support/` |
| **Trust & safety** | Fraud alerts, rules, high-cost destinations, spend caps, recording access log, retention, legal holds, registry, data-subject requests | `src/components/platform/trust/` |

The shared kit every screen is built from is `src/components/platform/kit/`:
`PlatformPage` (shell and the five states), `PlatformTable` (keyboard-reachable
rows, horizontal scroll rather than squeezed columns) and `usePlatformList`.

### Charts

None were added. Every figure on these screens is either a single measurement
with its coverage, or a table. Drawing a chart over a ledger that does not exist
would have produced exactly the kind of picture this branch exists to stop — a
flat line at zero that reads as a measurement. `recharts` remains available and
unused by this lane.

---

## 10. The honest-label inventory

`src/services/platform/honesty.ts` holds **49 entries**, each quoted from a lane
handover with the document it was read from. A screen offering one of these
capabilities carries its note at the control, not in a footnote.

The ones that matter most, because the control looks exactly like a working one:

| Capability | What the screen says |
|---|---|
| Company purge | Dry run. Records a decision and reports what it would drop. No code path deletes anything |
| Data-subject erasure | Two-person, and still a manifest only. The button says "deletes nothing" on its face |
| Provisioning retry | The executor ships disabled. The button reads "Retry (does nothing yet)" |
| Payments | No call is made to any provider. Every attempt is tagged as settled by a stand-in |
| Refunds | Recorded and executed only through the stand-in |
| Dunning | Shadow mode. Per event row: whether the customer was actually affected |
| The dunning tick | Nothing runs it on a timer; somebody has to start it |
| Notifications | Written to an outbox and never sent |
| Scheduled reports | Rendered into an outbox; recipients recorded and never contacted |
| Retention policies | Recorded; nothing deletes aged data |
| Messaging registry | Submits nothing anywhere |
| Fraud auto-restrict | Off on all six rules; the table prints "no — an alert only" |
| Spend caps | The engine works; nobody has set one |
| Margin | No buy rates exist, so "not available" with the reason — never zero |
| Number cost | Every row flagged as a placeholder, with a count of how many are real |
| AI cost | Input and output tokens priced the same; the price book is empty |
| Plan migration | Records the change; the running system still serves the old plan until a switch nobody has turned on |
| Invoice tax | "Tax not configured. It is not a zero-rated invoice" |
| Invitations | Nothing sends mail; the link is shown to copy |
| Staff IP allow list | An empty list allows **every** address |
| Audit append-only | Rests on the hash chain; the database privileges are a script nobody has run |
| Legal hold "blocked" | Distinguishes a hold in force from a register that could not be read |

---

## 11. The contract test

`tests/openapi-contract.cjs` reads every `route*.ts` under
`src/services/platform/` and `src/components/platform/`, and fails on any
method+path the API documents do not contain. It checks its own reader against
controls first — paths that must be found, one that must not — because a scanner
that silently found nothing would pass for the wrong reason. It refuses to read
a document that still has merge-conflict markers, and says so, rather than
inventing endpoints from half a merge.

**Run on 22 September 2026 against:**

| Document | Operations | Result |
|---|---|---|
| `platform-api` **main**, git HEAD `705fae6` | 200 | all 184 console routes found |
| lane PA-6 cost and versions | 99 | — |
| lane PA-8 ops | 111 | — |

The integrator has now merged PA-6, PA-7 and PA-8 into main, so **merged main
alone covers every route the console calls** — there is a separate assertion for
exactly that, and it passes. Re-run it after any further regeneration.

---

## 12. Permission keys

The final keys landed while this lane was running and are adopted:

- **`rollup.view` / `rollup.run`** — the collector has its own keys. It used to
  borrow `provisioning.view` / `provisioning.retry`, which meant granting
  "retry provisioning" silently also granted the right to start and stop fact
  collection. The Reports screens and the role bundles now use the new keys, and
  `provisioning.retry`'s wording no longer mentions collection.
- **`notification.edit`** — in the catalogue.
- **`plan.migrate` is conditional two-person.** A migration that raises
  anybody's price answers 202; one that does not, does not. The catalogue marks
  it `twoPerson: "conditional"`, the role builder shows "needs a second platform
  admin sometimes", and the migration screen says the request will wait in
  Approvals and move nobody. There are tests for all three.

202 handling: the shared success interceptor announces any 202 as "sent for
approval" and links to the approval request it names. The migration screen adds
its own wording because "nobody has moved" is the part that matters there.

---

## 13. What was NOT built

Said plainly, so nobody assumes otherwise:

1. **No browser verification of anything.** Running the console against a live
   `platform-api` needs a throwaway MySQL container, the service's environment
   and a seeded admin. That was judged too large to do inside this lane, so **it
   was not attempted**. Everything here is TESTED — unit tests, a contract test
   and a successful build — and nothing more.
2. **Report builder.** `POST /reports/run` is wired in `actions.ts` and there is
   no query-building screen over it; the catalogue and saved views are there.
3. **Saving a new view or schedule from the screen.** Both lists are read-only
   in this pass; `saveView` and `createSchedule` exist in `actions.ts`.
4. **Editing a dunning policy ladder.** The states, events, overrides and the
   tick are built; `saveDunningPolicy` is wired and has no form.
5. **Per-company charging mode, with the two-person enable flow.** The
   `charging.enable` key is in the catalogue and the screen is not built: the
   table behind it, `company_billing_mode`, belongs to the metering lane and
   does not exist on 181. There was nothing honest to draw.
6. **Company 360 and the diagnostics findings render as formatted JSON.** The
   shapes were not measurable from the documents, and inventing a layout for
   fields that may not exist would have been a guess on screen.
7. **The Service state panel is on the new customer screens, not spliced into
   the existing company pages.** Those belong to another agent's work in
   progress. The one existing page this branch does change is the companies
   list, where the old "log in to dashboard" dialog is replaced by the governed
   one — and the old code path is kept, reached only on the legacy fallback.
8. **`buildDiff` on the import wizard rebuilds the service's own three lists.**
   If the service later sends a diff in a different shape, that mapping is the
   thing to check first.

---

## 14. What an auditor should retest

**PA-9a**

- A 403 on any route: the toast names the act, the session survives, the
  organisation is still selected. Control: the same session still loads another
  page afterwards.
- A 401 on a data route with a live session: no sign-out. Control: a 401 from
  `admin/login` with a bad password still lands on the login screen.
- A genuinely expired session: signed out **once**, notice shown, organisation
  still selected afterwards, and the network tab shows **one** probe request even
  when several list calls failed together.
- `/carrier`, `/dnc` and `/organisations` appear in the sidebar and open.
- Call Analytics shows no `0.000` in Cost or Profit on a real call.

**PA-9b**

- Sign in with a platform admin that has MFA enrolled: the passcode step
  appears, a wrong code says so **and does not sign you out**.
- Play a recording or export a report with personal data: the re-auth dialog
  opens once, the request is replayed once, and cancelling does nothing.
- Any two-person action: the toast says "sent for approval" and the item appears
  in Approvals, where its own requester cannot approve it.
- A scoped grant: the top-level keys are refused by the server, and the form
  showed that warning before the request was sent.
- Every list: the row count and "Data as of" match what the service returned.
- A screen whose ledger is missing reads "not available" with a reason, and
  nowhere prints a zero in its place.

---

## 15. Commits on this branch

```
5cc6d4d  Make npm run lint run at all
fc8af71  D-2: a refused request no longer signs the administrator out
350bee6  D-5: permission keys, and the three pages missing from the navigation
072a24f  D-6: no column reports a figure nobody measured
8c8989d  Platform foundation: the real auth handshake, money in micros, honest labels
844f07c  People and access: staff, roles, grants, approvals, audit, sessions
05ec208  Customers: service state, governed impersonation, provisioning
61fc265  Pricing: rate card versions, the import wizard, plan versions, subscriptions
292cafd  Cost and margin: buy cards, price book, AI cost, number cost, margin
1b8f571  Money: invoices, payments, dunning, credits, wallet, revenue
586195a  Reports, Support, Trust and safety
```

`/home/ucaas/UCAAS/mcm-repos/admin-portal` was never touched. `node_modules` is
a symlink into it; nothing was installed, updated or removed through it, and no
new dependency was added. Nothing was deployed. Host 181 was not contacted.
