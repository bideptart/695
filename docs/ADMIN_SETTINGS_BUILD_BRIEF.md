# Admin Settings — Large-Tenant Readiness Build Brief

**Repo:** `mycountrymobile-web` (frontend only) · **Serves:** unified.mycountrymobile.com
**Target:** one tenant with ~1,000 users and ~2,000 phone numbers; ~1,000 tenants on the platform
**Stack:** React 19, Vite, `@tanstack/react-query` 5.80.5, `@tanstack/react-table` 8, react-hook-form + yup
**Date of audit:** 2026-09-06
**Sections audited:** Company & Locations, Company Rules, My Account (Profile / Preferences / My Phone / Notifications / Greetings / Security), People, Roles, Admin scope, Numbers (all 7 views), Phone System (Call Queues, Groups, IVR Menus). **Not audited:** Media Files page, Billing, Compliance, Knowledge Base, everything outside `src/pages/admin-settings` and `src/pages/settings`.

---

## 0. How to read this brief

Every item is one row with the same six facts:

| Field | Meaning |
|---|---|
| **ID** | Stable handle. Reference it in commits and PRs. |
| **Class** | `BUG` (broken now) · `REGRESSION` (worked before a rewrite/upgrade, the old behaviour is the spec) · `GAP` (never existed, needs design) · `SCALE` (works small, fails large) · `STRUCTURE` (works, but not to standard) |
| **Today** | Observed current behaviour, with `file:line`. |
| **Build** | What to change. |
| **Files** | Where it lives. |
| **Shape** | The data/type contract the change must honour. |
| **Test** | The check that decides "done". A different person runs it — not the builder. |

Do the **S-series (systemic) first** — several later items get simpler or disappear once those land.

Items marked **[needs backend]** cannot be finished in this repo alone. Do the frontend-only interim named in the item, and open a separate API ticket.

---

## 1. What is observed vs inferred

- **Observed (source read directly):** every `file:line` in the S-series and B-series; the `invalidateQueries` call-site list in §3; the `fetchAllPages` call-site list in §5; `setTabData` (B-08); `releasedNumbersList` cache-key omission (B-13); the queue greeting builder shape (B-21).
- **Inferred (read 2–3 similar screens and generalised):** the re-render cost estimates ("200 rows re-render on every tick"); "this is the biggest win" rankings; the claim that no backend endpoint exists for server-side grouping/coverage/headcount (frontend calls only `allNumbersList` + client-side grouping — a suitable endpoint *may* exist unused).
- **Not verified at all:** runtime behaviour on the live site (this is a static audit); whether narrowing an `invalidateQueries` call breaks a screen currently relying on the accidental full-cache refresh (see Ground Rule 7); the **Media Files** page; all backend/API code.

---

## 2. Ground rules (every item is read against these)

1. **Nothing is "done" on the builder's say-so.** The builder reports a state as *claimed*; a second party confirms it by running the item's Test with a control. Do not close an item without its Test passing.
2. **Ship the consumer with the control.** If an item adds or fixes a setting, the code that *reads* that setting ships in the same PR, or the control ships with a visible "not active yet" label. Do not leave a save that nothing reads.
3. **Merge, never replace, on shared records.** The user record (`/api/user/info` → `settings`, `call_forwarding`) and the company record are written by multiple screens. Use the existing merge helpers — `src/pages/settings/basic-info/profile-update-payload.ts`, `src/lib/call-forwarding-record.ts` (`mergeCallForwarding`), `src/pages/admin-settings/company/company-defaults.ts` — never read-modify-write the whole object.
4. **Number-list cache invalidation goes through one helper.** After any number change call `invalidateNumberLists(queryClient)` from `src/lib/number-list-cache.ts`. Do not hand-roll `invalidateQueries` for number lists.
5. **react-query v5 call signature only.** `queryClient.invalidateQueries({ queryKey: [...], exact: true })`. The positional-array form (`invalidateQueries(['x'], { exact: true })`) is **v4** and silently invalidates the whole cache under v5 (see S-01). This is the single most common defect in the audited code.
6. **Do not cast `queryClient` to `any`.** `const queryClient = useQueryClient()` — typed. The `any` casts are why S-01 went unnoticed. New code must be `any`-free for the query client and for mutation payload builders.
7. **When you narrow an `invalidateQueries` call, prove every dependent list still updates.** Some screens currently rely on the accidental full-cache refresh. For each narrowed call, list the screens that were being refreshed as a side effect and confirm each still refreshes from its own invalidation or refetch.
8. **No competitor / reference-product names** in UI text, comments, or migration names. Describe the behaviour instead.
9. **`fetchAllPages` is not a scaling strategy.** It is a sequential page-walker capped at 5,000 rows (`src/lib/fetch-all-pages.ts`). Any *new* screen that needs "all of something" gets a server-side aggregate or an explicit paginated picker — not another `fetchAllPages` call.
10. **Large lists use `TableManager`** (`src/components/custom/table-manager.tsx`) with a real server `fetcherFn`. It already does server-side pagination + debounced search correctly. Do not build a raw `<table>` over a client-filtered array for anything that grows with tenant size.

---

## 3. S-series — Systemic fixes (do first)

### S-01 · `invalidateQueries` uses the react-query v4 signature — every Save/Delete refetches the entire cache
- **Class:** REGRESSION (v4→v5 upgrade left the old call form in place)
- **Today (observed):** ~20 call sites pass a positional array: `queryClient.invalidateQueries(['fetchUsersList'], { exact: true })`. Under v5 the first arg is the *filters object*; an array has no `.queryKey`, so `matchQuery` matches **every** query in the cache and refetches every mounted query. `{ exact: true }` is consumed as the options arg and ignored. Hidden because `queryClient` is `any` at every call site.
  Confirmed call sites in scope:
  - `src/pages/settings/basic-info/index.tsx:86`
  - `src/pages/settings/general/index.tsx:93`
  - `src/pages/settings/phone/index.tsx:44`
  - `src/pages/settings/greetings/index.tsx:73`
  - `src/pages/settings/notification/index.tsx:32` (also **wrong key** — see B-06)
  - `src/pages/admin-settings/people/add-users/index.tsx:100-101`
  - `src/pages/admin-settings/people/role-change-modal.tsx:92-93`
  - `src/pages/admin-settings/people/update-forwarding/index.tsx:286`
  - `src/pages/admin-settings/roles/index.tsx:33`
  - `src/pages/admin-settings/roles/add-new-role/index.tsx:54`
  - `src/pages/admin-settings/roles/default-permissions/index.tsx:172-173`
  - `src/pages/admin-settings/roles/assign-users-modal.tsx:75-76`
  - `src/pages/admin-settings/phone-systems/call-queue/index.tsx:117`
  - `src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/index.tsx:334`
  - `src/pages/admin-settings/phone-systems/ivr-menus/index.tsx:62`
  - `src/pages/admin-settings/phone-systems/ivr-menus/add-edit-ivr/index.tsx:167` (also **wrong key** — see B-24)
  - (out of audited scope but same bug: `knowledge-base/*`, `billing/plan/change-plan.tsx`, `compliance/*`, `templates/user-settings/*`, `numbers/set-number-forwarding/index.tsx:128`)
- **Build:**
  1. Add an ESLint rule or a `grep` CI check that fails on `invalidateQueries(\[` and `invalidateQueries('`.
  2. Convert every in-scope call to `queryClient.invalidateQueries({ queryKey: [...], exact: <keep-or-drop> })`. Where two keys were passed in one array (`['getUsersDetails', 'getUserDetailsQueryFn']`) that was *always* a bug — it was a compound queryKey `['getUsersDetails','getUserDetailsQueryFn']` that matches nothing; replace with the screen's real single key (see S-04 for what those keys should become).
  3. Remove the `const queryClient: any` cast at each site; fix the type errors that surface.
  4. For number lists, replace the hand-rolled call with `invalidateNumberLists(queryClient)`.
- **Files:** all of the above + `.eslintrc` / CI script.
- **Shape:** `InvalidateQueryFilters` = `{ queryKey?: QueryKey; exact?: boolean; predicate?: ...; type?: 'active'|'inactive'|'all' }`.
- **Test:** With React Query Devtools open, save a Person's role. Before: nearly every query in the cache flips to `fetching`. After: only `fetchUsersList` (+ `rolesList` if role names changed) refetch. Repeat for: My Account → Profile save, Call Queue save, IVR save, Add User. Each must refetch only its own list(s). Run Ground Rule 7 for each narrowed call.

### S-02 · `fetchAllPages` full-list walks block first paint and truncate at 5,000 rows
- **Class:** SCALE / GAP
- **Today (observed):** `src/lib/fetch-all-pages.ts` walks a list endpoint 200 rows at a time, sequentially, `MAX_PAGES = 25` (hard cap 5,000 rows). Called on mount in:
  - `src/pages/admin-settings/numbers/by-line/index.tsx:65` — `fetchAllPages(allNumbersList)` (whole estate)
  - `src/pages/admin-settings/call-coverage/index.tsx:90,95,100` — numbers + users + greetings
  - `src/pages/admin-settings/roles/admin-scope/index.tsx:97,102` (+ departments) — users + sites + departments
  - `src/pages/admin-settings/company/company-holiday-apply.tsx:229,235,241,247` — queues + IVRs + users + numbers
  - `src/pages/admin-settings/company/company-away-dates.tsx:259` — users
  - `src/hooks/use-location-numbers.ts:43`, `src/hooks/use-group-caller-id-options.ts:246` — numbers
  - `src/pages/admin-settings/phone-systems/call-queue/index.tsx:100`, `.../add-edit-call-queue/index.tsx:282`, `.../basic-info/queue-numbers-panel.tsx:99` — numbers
  - `src/pages/admin-settings/billing/statement/index.tsx:115` (out of scope)
- **Build:** Per screen, one of:
  - **(preferred, [needs backend])** replace with a purpose-built aggregate endpoint (see R-series items for each).
  - **(frontend-only interim)** do not walk on mount. Render an explicit **"Load coverage" / "Load line map"** button; on click, walk with a visible progress count and a hard "showing first N of M" banner when the cap is hit; render the result through a paginated/virtualised table, not an unbounded map.
  - For the *picker* uses (caller-id options, queue numbers panel) replace with a server-searched async select (see R-06).
- **Files:** the call sites above + `src/lib/fetch-all-pages.ts` (add a `onProgress` callback and return `{ rows, truncated }` instead of a bare array).
- **Shape:** `fetchAllPages` returns `{ rows: T[]; truncated: boolean; total: number | null }`.
- **Test:** Seed a tenant (or mock the endpoint) with 4,000 numbers and 1,200 users. Open Numbers → By line, Call Coverage, Admin scope, Company → Away dates, Company → Holiday apply. Network tab: **zero** list requests fire until the user asks. After "Load": a progress indicator, then a paginated table, plus a "showing first 5,000 of 4,000" style banner only when truncated. Time-to-interactive for each screen < 1s on open.

### S-03 · `watch(v => setState(v))` copies the whole form into state on every keystroke
- **Class:** STRUCTURE (anti-pattern, causes re-render storms)
- **Today (observed):** `formInstance.watch((value) => setSchemaContext(value))` (or equivalent) in:
  - `src/pages/admin-settings/company/company-rules-form.tsx:59-62`
  - `src/pages/settings/general/index.tsx:73`
  - `src/pages/settings/phone/index.tsx:32-37` **and again `:373-378`** (duplicate)
  - `src/pages/settings/greetings/index.tsx:156`
  - `src/pages/admin-settings/people/update-forwarding/index.tsx:~135` and a second `watch` subscription lower in the file (duplicate)
  Each re-renders the form and its large shared children (`CallRules` ~694 lines, the `SettingPermission` tree) on every character.
- **Build:** Feed yup's `context` from `getValues()` at validate time instead of mirroring into state. Pattern: pass a resolver wrapper that reads `getValues()` when it runs, or debounce the `setState` to 300ms if a live context is genuinely needed. Delete the duplicate subscription in `phone/index.tsx` and in `update-forwarding`.
- **Files:** the five files above.
- **Shape:** yup schema `context` object shape is unchanged; only *when* it is computed changes.
- **Test:** React DevTools Profiler, "Preferences" screen. Type 10 characters into a text field. Before: ~10 full-subtree commits. After: field-local commits only; the `SettingPermission` / `CallRules` subtree does not re-commit on keystroke. Validation still fires and still blocks Save on invalid input.

### S-04 · `/api/user/info` fetched under 4 keys with no `staleTime`
- **Class:** SCALE / STRUCTURE
- **Today (observed):** the same record is fetched under `['getUserDetailsQueryFn']`, `['userInfoForPhoneSettings']`, `['getUserDetailsForNotification']`, `['getUserDetailsForGreetings']`. `QueryClient` (`src/App.tsx:32-40`) sets `retry:false`, `refetchOnWindowFocus:false`, **no `staleTime`** → every mount refetches.
- **Build:**
  1. One hook `src/hooks/use-user-details.ts` → `useUserDetails()`, `queryKey: ['userInfo']`, `staleTime: 60_000`. Replace the four bespoke queries.
  2. Set a default `staleTime` (30–60s) on the `QueryClient` in `src/App.tsx`.
  3. Each My Account screen invalidates `['userInfo']` on its own save (this also fixes B-06).
- **Files:** `src/App.tsx`, new `src/hooks/use-user-details.ts`, `src/pages/settings/{basic-info,general,phone,notification,greetings,security}/index.tsx`.
- **Shape:** hook returns the same object today's `getUserDetails()` returns; no shape change for consumers.
- **Test:** Fresh login, open DevTools Network, click through all six My Account tabs once. Before: ≥4 `/api/user/info` requests. After: exactly 1, and revisiting a tab within 60s fires 0. Save on each screen → exactly one `['userInfo']` refetch, and the other tabs show the new value when visited.

---

## 4. B-series — Concrete bugs

> Grouped by section. Severity in brackets. All `file:line` observed unless noted "inferred".

### Company & Locations

**B-01 · "Name" field on Company Rules blocks Save** — [HIGH] · Class: BUG
- **Today:** `src/pages/admin-settings/company/company-rules-form.tsx:131,157` renders an editable, `requiredString` "Enter template name" input; `onSubmit` hardcodes `name: COMPANY_DEFAULT_TEMPLATE_NAME` and `buildTemplatePayload` (`settings/index.tsx:150-157`) ignores the field. Clearing it fails yup (`settings/schema.ts:9`) and blocks Save.
- **Build:** For the *company* rules context, hide the Name field (a `showName={false}` prop on the shared form) and drop `name` from the schema branch used here. The field stays for the per-template editor if one reuses this form.
- **Files:** `company-rules-form.tsx`, `settings/index.tsx`, `settings/schema.ts`.
- **Shape:** payload to the save endpoint keeps `name: COMPANY_DEFAULT_TEMPLATE_NAME` — unchanged.
- **Test:** Company → Company Rules. The Name input is gone. Toggle any rule, Save → success. No validation error path exists for a hidden field.

**B-02 · "Make main" location reports a false failure past 200 locations** — [MED] · Class: BUG
- **Today:** `src/pages/admin-settings/company/index.tsx:144` — `makeMainLocation` onSuccess verifies via `fetchSiteList({ page: 1, limit: 200 })` while the page's own list loads `limit: 1000` (`index.tsx:64`). Above 200 sites the changed site is absent from the verification read and the user is told *"The server did not accept the change…"* on a save that succeeded. `location-management.tsx:323` does the same check correctly with `limit: 1000`.
- **Build:** Verify with a uuid-filtered read (`fetchSiteList({ filters:[{ key:'uuid', value: siteUUID }] })`) or `limit: 1000` to match. Better: trust the mutation response if it returns the updated row; only re-read on a non-2xx.
- **Files:** `company/index.tsx`.
- **Shape:** unchanged.
- **Test:** On a tenant with >200 locations, "Make main" on any non-main site → success toast, the main badge moves, no "server did not accept" message. Repeat with <200 locations — still works.

**B-03 · Multi-section company save is not atomic** — [MED] · Class: BUG
- **Today:** `src/pages/admin-settings/company/company-defaults.ts:272-299` — `saveViaSections` loops `await saveSection` over up to 5 sections. A failure on section 3 leaves 1–2 persisted, the mutation throws, the UI shows a generic error with no indication of what landed.
- **Build:** Two-phase: preflight all section version numbers in one pass; if any is stale, abort before writing. On a mid-write failure, collect which sections succeeded and surface *"Saved: Hours, Caller ID. Failed: Recording (retry)."* Reuse the company record merge helper; do not widen scope to a real transaction (backend concern).
- **Files:** `company-defaults.ts`, the calling component's error handler.
- **Shape:** each section save already carries `{ section, version, data }`; add a preflight `GET` of current versions.
- **Test:** Force section 3's endpoint to 500 (devtools override). Save with edits in sections 1–4. Result: a message naming sections 1–2 as saved and 3–4 as failed; re-opening the screen shows 1–2 persisted, 3–4 reverted to server state.

### My Account

**B-04 · Profile fetches the assigned-DID list twice** — [LOW] · Class: BUG
- **Today:** `src/pages/settings/basic-info/index.tsx` — `HowCallsReachYou` calls `useGetAssignedDIDNumbers()` (key `['getAssignedDIDNumbersQuery', null]`); `CallSetupGuide` (`call-setup-guide.tsx:53`) calls `useGetAssignedDIDNumbers(uuid)` (key `['getAssignedDIDNumbersQuery', <uuid>]`). Two `limit:200` requests for the same person's numbers on one page.
- **Build:** Call the hook with the same argument in both places (prefer no argument / the current user). One query key, one request.
- **Files:** `basic-info/index.tsx`, `basic-info/call-setup-guide.tsx`.
- **Test:** Open Profile. Network tab shows one `getAssignedDIDNumbers` request, not two.

**B-05 · Avatar upload treats only HTTP 200 as success** — [LOW] · Class: BUG
- **Today:** `src/pages/settings/basic-info/index.tsx:152` — presigned S3 `PUT` returns `204`; the code checks `status === 200` only, so a successful upload is a silent no-op.
- **Build:** Accept `status >= 200 && status < 300`.
- **Files:** `basic-info/index.tsx`.
- **Test:** Upload a new profile photo. It persists after reload.

**B-06 · Notifications save invalidates the wrong query key** — [MED] · Class: BUG
- **Today:** `src/pages/settings/notification/index.tsx:32` invalidates `['userInfo']`, but the screen's query key is `['getUserDetailsForNotification']` (`:18`). The screen never re-confirms its own data after save; it only looks correct because RHF keeps the submitted values.
- **Build:** Folded into **S-04** — after migration the screen reads `['userInfo']` and invalidates `['userInfo']`. If S-04 is deferred, fix the key in isolation now.
- **Files:** `notification/index.tsx`.
- **Test:** Change a notification toggle, Save, hard-reload. The new value is shown. (Before S-04/B-06 it reverts.)

**B-07 · Security device rows render without a React `key`** — [LOW] · Class: BUG
- **Today:** `src/pages/settings/security/index.tsx:~202` (inferred line) — the card `<div>` inside `ownDevices?.map(...)` has no `key`. Console warning + full remount of every row on any list change.
- **Build:** `key={device.id ?? device.uuid ?? device.fingerprint}`.
- **Files:** `security/index.tsx`.
- **Test:** No React key warning in console on the Security page; revoking one device does not flash the others.

**B-08 · Every forwarding save from the People list throws `TypeError: setTabData is not a function`** — [HIGH] · Class: BUG
- **Today (observed):** `src/pages/admin-settings/people/update-forwarding/index.tsx:289` — mutation `onSuccess` calls `setTabData(data?.data?.data?.result)` unconditionally. `UpdateForwardingProps.setTabData?` is optional (`:87`). `src/pages/admin-settings/people/index.tsx:596` renders `<UpdateForwarding drawerState setDrawerState data />` — **`setTabData` is not passed**. The drawer closes (line 288 runs first) then line 289 throws.
- **Build:** `setTabData?.(data?.data?.data?.result);`
- **Files:** `update-forwarding/index.tsx:289`.
- **Shape:** `setTabData?: (result: unknown) => void` — keep optional.
- **Test:** People → open a person → Update Forwarding → change a rule → Save. Success toast, drawer closes, **no uncaught error in the console**. The row reflects the change (from the `fetchUsersList` invalidation).

**B-09 · `personal` failure-action flag can never hydrate as `false`** — [MED] · Class: BUG
- **Today (observed):** `src/pages/admin-settings/people/update-forwarding/index.tsx:665` — `personal: action?.personal || true` → `false || true === true`. The dead `closed_hour_action` branch in the same `['failureAction'].forEach` loop (`:650-667`) never iterates.
- **Build:** `personal: action?.personal ?? true` (or `?? false` if the product default is off — confirm with the closed-hours model). Remove the dead branch.
- **Files:** `update-forwarding/index.tsx`.
- **Shape:** `failureAction.personal: boolean`.
- **Test:** Set a person's failure action with "personal" off, Save, reopen. The toggle is off. Set it on, Save, reopen — on.

**B-10 · `onSubmit` can crash instead of showing a validation error** — [LOW] · Class: BUG
- **Today (observed):** `update-forwarding/index.tsx:293-300` — `onSubmit` does `const { ..., settings, ... } = watch()` with no default, then `const { display_number... } = settings`. The hydration effect is wrapped in try/catch and only `console.error`s, so `settings` can be `undefined` and Save throws.
- **Build:** Default `settings = {}` in the destructure and guard the nested destructure; if `settings` is empty, block Save with a toast ("Could not load this person's settings — reopen the drawer").
- **Files:** `update-forwarding/index.tsx`.
- **Test:** Mock the person-settings fetch to 500. Open the drawer, click Save. A toast appears; no uncaught exception.

### People / Roles

**B-11 · Role list cached under 3 keys; invalidation misses one** — [MED] · Class: BUG
- **Today (observed):** the `/api/user/role/list` result is cached under `['useRolesList', <bool>]`, `['useRolesListQueryFn']`, and `['rolesList']`. `src/pages/admin-settings/roles/add-new-role/index.tsx:54` invalidates only two → `RoleChangeModal` and `UpdateForwarding` role pickers stay stale until GC. Also two API wrappers (`getRoleList` at `api/index.tsx:268`, `userRolesList` at `:359`) hit the identical endpoint.
- **Build:** One hook `useRoleList()` with a single key `['roleList']`. Delete the duplicate wrapper. All role mutations invalidate `['roleList']`.
- **Files:** `src/services/api/index.tsx`, new `src/hooks/use-role-list.ts`, `roles/index.tsx`, `roles/add-new-role/index.tsx`, `roles/default-permissions/index.tsx`, `people/role-change-modal.tsx`, `people/update-forwarding/index.tsx`.
- **Shape:** unchanged result shape.
- **Test:** Create a new role. Without reloading, open People → change a person's role → the new role is in the dropdown. Open Update Forwarding → new role is in the role selector.

### Numbers

**B-12 · Verifications tab is dead** — [MED] · Class: BUG
- **Today (observed):** `src/pages/admin-settings/numbers/identities-and-address-page-layout/verification/index.tsx:29` — `mutationFn: deleteAddress` is commented out; the "View Verification" `onClick` body is commented out (`~:70`); `console.log(...)` on every render (`:11`). The tab renders and accepts clicks but does nothing.
- **Build:** Either wire the two actions to their endpoints, or, if the backend isn't ready, hide the tab / render it with a visible "Coming soon" empty state (reuse whatever disabled-with-note pattern the codebase already uses — do not invent a new one). Remove the render-time `console.log`.
- **Files:** `verification/index.tsx`, the parent tab config.
- **Test:** Either the delete + view actions work end to end, or the tab is not reachable / clearly labelled unavailable. No console noise.

**B-13 · Released numbers tab doesn't refresh after a release** — [MED] · Class: BUG
- **Today (observed):** `src/pages/admin-settings/numbers/number-list/index.tsx:133` uses `fetcherKey: 'releasedNumbersList'`. `src/lib/number-list-cache.ts` `NUMBER_LIST_QUERY_KEYS` (`:26-34`) does **not** include `'releasedNumbersList'`. `releaseDidToCarrier` onSuccess calls `invalidateNumberLists`, which therefore never marks Released stale.
- **Build:** Add `'releasedNumbersList'` to `NUMBER_LIST_QUERY_KEYS`.
- **Files:** `src/lib/number-list-cache.ts`.
- **Shape:** `NUMBER_LIST_QUERY_KEYS` is `readonly string[]`.
- **Test:** Release a number on All numbers. Switch to Released — the number is there without a manual refresh.

**B-14 · Spare-number picker on "assign DID" loads only ~25 rows** — [MED] · Class: BUG / SCALE
- **Today (observed):** `src/pages/admin-settings/numbers/assign-did/index.tsx:47-51` — `allNumbersList({ type: 'inventory' })` with no `page`/`limit`/`search`; only the server's first page (~25) of unused numbers is selectable. Bespoke query key `['numbersInventoryTable']` not covered by `number-list-cache.ts`.
- **Build:** Replace with a server-searched async select (debounced `search`, `limit: 25`, paged on scroll). Align the query key with `number-list-cache.ts` (`inventoryNumbersList`) or add the bespoke key to it.
- **Files:** `assign-did/index.tsx`, possibly `number-list-cache.ts`.
- **Shape:** `allNumbersList({ type:'inventory', page, limit, search })`.
- **Test:** Tenant with 300 unused numbers. Open the assign picker, type a digit string that only matches numbers on page 4 — it appears. After assigning, the Unused list and this picker both drop the number.

**B-15 · Add-number wizard leaks DID reservations on cancel / Back** — [HIGH] · Class: BUG
- **Today (observed):** `src/pages/admin-settings/numbers/all-numbers/add-number-new/index.tsx:206-231` — `reserveDid` / `reserveDidQuantity` / `reserveFaxDidNumber` are called on "Next" from step 1. Nothing releases them on drawer close, unmount, or Back. Abandoned wizard holds DIDs until the backend TTL; Back→forward re-reserves without freeing the prior hold.
- **Build:** Track the active reservation id(s) in a ref. On unmount, drawer close, and Back-past-step-1, call the release endpoint (if one exists — [needs backend to confirm]). If no release endpoint exists: make "Next" idempotent — if the selection is unchanged, reuse the existing reservation instead of creating a new one; and document the TTL reliance.
- **Files:** `add-number-new/index.tsx`, `add-number-new/step-one.tsx`.
- **Shape:** reservation response shape (`{ reservation_id | reservationId }`) — capture whatever the reserve calls return.
- **Test:** Start Add number, select numbers, Next (reservation created — check backend / network). Close the drawer. The reserved numbers return to inventory within seconds (not after the TTL). Re-open, select the same numbers, Next → exactly one reservation exists, not two.

**B-16 · Add-number country dropdown capped at 100** — [MED] · Class: BUG / SCALE
- **Today (observed):** `src/pages/admin-settings/numbers/all-numbers/add-number-new/step-one.tsx:108-118` — `getDidCountryList({ limit: 100, page: 1 })` with no search/pagination. Countries past 100 are unreachable. (Matches the known "Add Number area codes capped at 100" issue.)
- **Build:** Server-searched async select for country, and the same for area-code / state / prefix lists on this step.
- **Files:** `step-one.tsx`.
- **Shape:** `getDidCountryList({ search, page, limit })`.
- **Test:** In the country picker, search for a country alphabetically after the 100th — it is selectable and yields DID results.

**B-17 · Order payload sends `did_type` as an object and `did_city` as a prefix label** — [MED] · Class: BUG
- **Today (observed):** `src/pages/admin-settings/numbers/all-numbers/add-number-new/modal/payment-modal/index.tsx:150` — non-fax branch sends `did_type: data?.numberType` (the whole `{label,value}`); the fax branch correctly sends `'T'` / `'L'`. `did_city` (`:120-125,151`) is the NPANXX prefix label, not a city.
- **Build:** Send `did_type: data?.numberType?.value` (the code string). Populate `did_city` from a real city field (add one to the selection state if the API needs it) or omit it if optional. Confirm the accepted shape of `/api/didw/create-order` against the fax branch and any backend contract.
- **Files:** `payment-modal/index.tsx`.
- **Shape:** `{ did_type: 'T' | 'L' | <string code>, did_city?: string, ... }`.
- **Test:** Buy one local number and one toll-free number. Both orders succeed; the created rows show the correct type and a sane city (or none), matching what a fax-number order writes.

**B-18 · `needs_registration` assign is fire-and-forget after payment** — [MED] · Class: BUG
- **Today (observed):** `payment-modal/index.tsx:49-60` — for `needs_registration` numbers the post-payment `mutateDIDAssign` has no `onError`/`onSuccess`; `handleClose()` + `invalidateNumberLists` run immediately, racing the assign.
- **Build:** Await the assign; on success close + invalidate; on error keep the modal open with a retry and a clear message ("Number purchased. Assignment pending — retry."). Do not show a success state until the assign resolves.
- **Files:** `payment-modal/index.tsx`.
- **Test:** Force the assign endpoint to 500. Buy a `needs_registration` number. The modal stays open with a retry; the number shows as purchased-but-unassigned, not as "done".

**B-19 · `number-list` column id collisions** — [LOW] · Class: BUG
- **Today (observed):** `src/pages/admin-settings/numbers/number-list/index.tsx` — `accessorKey: 'uuid'` on both "Assigned to" (`:376`) and "Forwarded to" (`:398`); `'type'` reused for the Site column (`:486`) while the Type column uses `did_type`.
- **Build:** Give each column a distinct `id` (`assigned_to`, `forwarded_to`, `site`); keep `accessorFn` for the value.
- **Files:** `number-list/index.tsx`.
- **Test:** Sort by "Forwarded to" — it sorts that column, not "Assigned to". Column visibility toggles hit the right column.

### Phone System — Call Queues

**B-20 · `handleAddNumber` / trial guard is a silent no-op** — [LOW] · Class: BUG
- **Today:** `number-list/index.tsx` `handleAddNumber` starts `if (isTrial) return;` with no feedback. (Also present in the add-number entry points.)
- **Build:** Show the upgrade/trial message the rest of the app uses for gated actions instead of returning silently.
- **Files:** `number-list/index.tsx`.
- **Test:** As a trial tenant, click "Add number" → a message explains why it's unavailable.

**B-21 · Queue greetings drop `uuid` / `is_default` — stock recordings fail to play after reload** — [HIGH] · Class: REGRESSION
- **Today (observed):** `src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/index.tsx:466-503` (payload) and `:605-656` (hydrate) write/read only `{ enabled, value, label }` per greeting slot. IVR does this correctly at `add-edit-ivr/index.tsx:325-345` (`getGreetingConfig`) which carries `{ enabled, value, label, uuid, is_default }`; its comment explains that without them a stock/default recording resolves to the wrong path and the player shows *"Unable to load this recording."* after reload. The account-level and per-extension greeting screens were already fixed the same way.
- **Build:** Port `getGreetingConfig` (or its logic) into the queue payload builder and hydrator so every greeting slot round-trips `uuid` and `is_default`. This is a restore of behaviour that already exists elsewhere — copy the IVR shape exactly.
- **Files:** `call-queue/add-edit-call-queue/index.tsx`, shared `src/pages/admin-settings/phone-systems/.../common-greetings/` if the builder lives there.
- **Shape:** greeting slot = `{ enabled: boolean; value: string; label: string; uuid: string | null; is_default: boolean }`.
- **Test:** Create a queue, set the waiting greeting to a **stock/default** recording, Save, reload the edit screen. The greeting still shows the stock recording and the inline player plays it. Compare against the same flow on an IVR menu — identical behaviour.

**B-22 · Editing a pre-existing queue on the Greetings tab has a dead Save** — [HIGH] · Class: BUG
- **Today (observed):** `src/pages/admin-settings/phone-systems/call-queue/schema.ts:219-232` makes `greetings.waiting.value.value` **unconditionally required** (no `.when('enabled')` gate, unlike every other slot). The waiting picker only renders when `greetings.waiting.enabled` is true; hydration sets that from stored `media.waiting.enabled`, which is `false` for any queue saved before the waiting slot existed (`add-edit-call-queue/index.tsx:620-626`). Net: the Greetings step can't validate and there is no visible control to fix it.
- **Build:** Gate the `waiting` rule on `enabled` like the other slots: `.when('enabled', { is: true, then: s => s.required(...) })`. Optionally, on hydrate, if the queue has no stored waiting config, default `waiting.enabled = true` and pre-select its stock default so new + old queues behave the same.
- **Files:** `call-queue/schema.ts`, `add-edit-call-queue/index.tsx` (hydrate).
- **Shape:** as B-21.
- **Test:** Open a queue created before this change, go to the Greetings tab without touching anything, click Save → success. Turn the waiting greeting on, leave it empty → Save is blocked with a visible field error on the now-visible control.

**B-23 · Duplicate React key in the queue greetings list when hours = weekly** — [MED] · Class: BUG
- **Today (observed):** `src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/greetings/index.tsx:68-74` — when hours is `weekly` a second list entry with `name: 'waiting'` is pushed; rows render with `key={name}` (`common-greetings/index.tsx:111`). Two controls bind to the same form path.
- **Build:** Give the after-hours entry a distinct `name` (`waiting_after_hours` or similar) and its own form path, or key rows by index+name. Ensure the payload builder reads both paths.
- **Files:** `greetings/index.tsx`, `common-greetings/index.tsx`, the payload builder.
- **Test:** Set queue hours to weekly. The Greetings tab shows two distinct waiting controls; setting one does not change the other; both persist and round-trip.

**B-24 · IVR list invalidation uses the wrong key (and v4 form)** — [MED] · Class: BUG (+ S-01)
- **Today (observed):** `src/pages/admin-settings/phone-systems/ivr-menus/add-edit-ivr/index.tsx:167` invalidates `['ivrList']` while the list's `fetcherKey` is `'fetchIvrList'` (`ivr-menus/index.tsx:62`). So the IVR list never refreshes after an edit, on top of the S-01 whole-cache issue.
- **Build:** `queryClient.invalidateQueries({ queryKey: ['fetchIvrList'] })`.
- **Files:** `add-edit-ivr/index.tsx`.
- **Test:** Edit an IVR menu's name, Save, return to the list without reloading — the new name is shown.

### Phone System — Groups (Departments)

> The Groups wizard is an **un-migrated older copy** of the Call Queue wizard. The Queue side was rewritten around the pure, tested helpers in `src/lib/queue-members.ts` and `src/lib/queue-groups.ts`; Departments still carries the bugs that rewrite fixed. **B-25–B-28 are one job: port the Groups member picker onto `lib/queue-members.ts`.** Treat the Queue implementation (`call-queue/add-edit-call-queue/add-members/`) as the spec.

**B-25 · Department collapses to one member when the roster uses the other id spelling** — [HIGH] · Class: REGRESSION
- **Today (observed):** `src/pages/admin-settings/phone-systems/departments/new-department/index.tsx:340` (submit) and `:429` (hydrate) de-dupe with `new Map(members.map(m => [m.user_uuid, m]))` — keyed on `user_uuid` only. When the roster returns the id under a different field, every `user_uuid` is blank/undefined and the Map collapses every member to one entry. `src/lib/queue-members.ts:78` `dedupeMembers` already fixes this with an extension fallback.
- **Build:** Replace the inline de-dupe with `dedupeMembers` from `lib/queue-members.ts`.
- **Files:** `departments/new-department/index.tsx`.
- **Shape:** member key = `user_uuid || uuid || String(extension)` (whatever `dedupeMembers` uses — match it exactly).
- **Test:** Create a department with 5 members, Save, reopen. All 5 are present. Force the roster fetch to return members with `user_uuid` absent (devtools override) — all 5 still present.

**B-26 · A custom-role MANAGER can never be selected as department manager** — [HIGH] · Class: REGRESSION
- **Today (observed):** `departments/new-department/add-members.tsx:87` — manager-enable check reads `memberData?.role_data?.name || memberData?.role`, ignoring `custom_role_data`. The name cell at `:152` shows `custom_role_data?.name` first. The Queue side fixed this with `roleOf` (`add-members/index.tsx:44-51` / `lib/queue-members.ts:124-128`).
- **Build:** Use the shared `roleOf` / `canManage` from `lib/queue-members.ts`.
- **Files:** `departments/new-department/add-members.tsx`.
- **Test:** Give a user a custom role that maps to MANAGER. In the department member picker, the "make manager" radio is enabled for that user and can be selected and saved.

**B-27 · Member writes use `setValue` off the watched value, not `getValues` at click time** — [MED] · Class: REGRESSION
- **Today (observed):** `departments/new-department/add-members.tsx:57,112,206` — `setValue('members', [...members, newValue])` where `members` comes from `useWatch`. Under select-all-then-toggle and rapid clicks this loses writes (the "screen can only ever hold one person" class the Queue rewrite eliminated by reading `getValues('members')` at click time).
- **Build:** Read `getValues('members')` inside each handler; write the computed next array.
- **Files:** `departments/new-department/add-members.tsx`.
- **Test:** In the picker, click "select all", then rapidly toggle 5 individuals off and on. The final member list matches the visible checkboxes exactly. Save and reopen — same list.

**B-28 · Drag-reorder keys entirely on `user_uuid`** — [LOW] · Class: REGRESSION
- **Today (observed):** `departments/new-department/selected-member-list.tsx:46,99-110` — `useSortable({ id: user_uuid })` and `SortableContext items={members.map(m => m.user_uuid)}`. Blank/duplicate `user_uuid` silently breaks reordering.
- **Build:** Use the same member-key helper as B-25 for `useSortable` id and `SortableContext` items.
- **Files:** `selected-member-list.tsx`.
- **Test:** With the roster override from B-25 (no `user_uuid`), drag to reorder members — the order changes and persists.

### Phone System — IVR Menus

**B-29 · A menu can be saved pointing at a deleted queue / group / extension / greeting** — [HIGH] · Class: GAP
- **Today (observed):** `src/pages/admin-settings/phone-systems/ivr-menus/add-edit-ivr/key-presses/index.tsx:69-80` + `schema.ts:74-105` — navigation and submit run only the yup shape schema (key present, type present, value present when required). `useIvrMenuChecks` findings are rendered as advisory text; `finding.level` only changes CSS. Dangling targets are written to a live menu.
- **Build:** Promote `error`-level findings from `useIvrMenuChecks` (dangling target, self-loop, duplicate digit) to blocking: disable "Next"/"Save" and mark the Key Presses tab trigger with an error state while any `error` finding is present. Keep `warning`-level advisory.
- **Files:** `add-edit-ivr/key-presses/index.tsx`, `add-edit-ivr/index.tsx` (step gating), `useIvrMenuChecks`.
- **Shape:** `finding = { level: 'error' | 'warning' | 'info', code, message, digit? }`.
- **Test:** Build an IVR menu, point digit 3 at a queue, save. Delete that queue. Reopen the menu → digit 3 shows an error, Save is disabled until digit 3 is repointed. Duplicate two digits → error. Point a digit at the menu itself → error.

---

## 5. R-series — Scale reworks

> Each fixes a screen that works at demo size and fails at ~1,000 users / ~2,000 numbers. Several need a backend endpoint; the frontend-only interim from S-02 unblocks them meanwhile.

**R-01 · People table re-renders every visible row on every socket tick** — [HIGH]
- **Class:** SCALE
- **Today (observed/inferred):** `src/pages/admin-settings/people/index.tsx:166-455` — `columns` is rebuilt every render and passed to `MemoizedTableManager` (`table-manager.tsx` `memo`), so the memo compare always fails. Up to 200 rows re-render on every `usersOnlineStatus` / `liveCalls` socket event, each running `getAgentLiveState` (`src/pages/performance/agent-rows.ts:39-57`) which does linear `.find()` over online users + active calls **per row**.
- **Build:**
  1. `useMemo` the `columns` array with explicit deps (`role`, access flags, and the presence/live-call **lookups** — not the raw maps).
  2. Build `Map<userId, presence>` and `Map<userId, liveCall>` once per tick (memoised); pass a `getLiveState(userId)` that does O(1) lookups. Refactor `getAgentLiveState` to accept the maps.
  3. Memoise `pendingInviteByUuid` (`people/index.tsx:113`) and `iamOnCall` (`:52`).
- **Files:** `people/index.tsx`, `src/pages/performance/agent-rows.ts`.
- **Shape:** `getAgentLiveState(userId, { presenceById, liveCallById })`.
- **Test:** DevTools Profiler on People with 200 rows visible and a script emitting a presence event every 2s. Before: a ~200-row commit every 2s. After: only the rows whose presence actually changed commit. Scrolling and search still work.

**R-02 · "Numbers by line" walks the whole estate on mount** — [HIGH] · [needs backend for the preferred fix]
- **Class:** SCALE
- **Today (observed):** `src/pages/admin-settings/numbers/by-line/index.tsx:63-67` — `fetchAllPages(allNumbersList)` (no `type`), 60s `staleTime`; `groupByLine` `JSON.parse`s `forward_call_actions` for every row inside a render-path `useMemo`; every group/row rendered unpaginated.
- **Build:**
  - **Preferred [needs backend]:** a `numbers/by-line` endpoint that returns numbers already grouped by line with server-side paging.
  - **Interim (S-02):** explicit "Load line map" button; walk with progress; parse `forward_call_actions` once when rows arrive (not in a render `useMemo`) and store the parsed shape; render groups through a virtualised/paginated list; show a truncation banner at the 5,000 cap.
- **Files:** `by-line/index.tsx`, `src/lib/fetch-all-pages.ts` (progress + `truncated`).
- **Shape:** parsed row carries `forward_call_actions: ParsedAction[]` (use the existing `parseForwardActions` from `lib/call-standard`; standardise on one parser — see A-03).
- **Test:** 4,000-number tenant. Open By line — no request until "Load". After Load: progress, then a paginated grouped view in <1s render, truncation banner shown. `forward_call_actions` parsed once (add a counter/log in dev).

**R-03 · "Call Coverage" triple full-list load + O(users×greetings) recompute** — [HIGH] · [needs backend]
- **Class:** SCALE
- **Today (observed):** `src/pages/admin-settings/call-coverage/index.tsx:86-101` — `fetchAllPages` for in-use numbers, users, and greetings on mount; `visibleNumbers` / `visibleUsers` / `peopleNeedingGreeting` / `greetingExistsFor` recomputed every render (O(users × greetings)); unpaginated tables. `runGeneration` loops AI generate+assign sequentially with a single `generating` flag and no cancel.
- **Build:**
  - **Preferred [needs backend]:** a `coverage/summary` endpoint returning per-number coverage state + a paged list of gaps.
  - **Interim:** "Run coverage check" button (S-02); memoise every derived array with correct deps; build `Set`/`Map` lookups for `greetingExistsFor`; paginate the results table; give `runGeneration` a cancel and per-item progress.
- **Files:** `call-coverage/index.tsx`.
- **Test:** 4,000 numbers / 1,200 users. Screen opens instantly with a "Run coverage check" CTA. Running it shows progress and a paginated gap list. Cancelling mid-run stops further generate calls.

**R-04 · "Admin scope" — 5-request serial waterfall before paint** — [MED] · [needs backend for the clean fix]
- **Class:** SCALE
- **Today (observed):** `src/pages/admin-settings/roles/admin-scope/index.tsx:95-108` — `fetchAllPages(getUserList)` + `fetchAllPages(siteList)` + `fetchAllPages(getDepartmentList)`, each a sequential 200/page walk; `roster` (`:131-145`) runs `parseMembers` per department. Only MANAGER / SUB-ADMIN rows are shown.
- **Build:**
  - **Preferred [needs backend]:** `user/list?role=MANAGER,SUB-ADMIN` (server filter) — one small page instead of the whole roster.
  - **Interim:** run the three queries in parallel (they already are, via separate `useQuery`) but page the users list with a server `search`/filter for admins only if the API supports any role filter; memoise `roster`; show a skeleton while loading rather than a blank screen.
- **Files:** `admin-scope/index.tsx`, `src/services/api` (add the role filter param).
- **Test:** 1,000-user tenant, 20 admins. Screen paints a skeleton immediately and resolves in ≤2 requests, not ≥15.

**R-05 · Company Locations list + headcount N+1** — [HIGH] · [needs backend for headcount]
- **Class:** SCALE
- **Today (observed):** `src/pages/admin-settings/company/index.tsx:59-68` fetches `limit: 1000` sites and renders every one as a card, client-side search only. `src/pages/admin-settings/company/location-management.tsx:126-131` renders a raw `<table>` of all rows with client-side search/filter/CSV. `src/pages/admin-settings/company/use-site-headcount.ts:26-49` fires one `getUserList` request **per location** via `useQueries`; the `counts` object is rebuilt every render, cascading `rows → visible` recompute and a full table re-render as each of the N requests resolves.
- **Build:**
  1. **[needs backend]** one "people count grouped by site" endpoint; replace `useSiteHeadcount`'s N requests with one. Interim: gate each row's headcount query behind an `IntersectionObserver` so only visible rows fetch.
  2. Memoise `counts` inside `use-site-headcount.ts`.
  3. Move `location-management.tsx` (and the card list if practical) onto `TableManager` with a server `fetcherFn`; surface a total and a "truncated" state instead of `limit: 1000`.
- **Files:** `company/index.tsx`, `company/location-management.tsx`, `company/use-site-headcount.ts`, `company/location-facts.tsx`.
- **Shape:** headcount endpoint → `{ [siteUuid: string]: number }`.
- **Test:** 1,200-location tenant. Opening Company → Locations fires ≤2 requests (list page + counts), not 1,200. Scrolling loads more pages. A "showing 50 of 1,200" total is visible. The table doesn't re-render wholesale as counts arrive.

**R-06 · Queue / group caller-ID & number pickers walk the whole number list** — [MED] · [needs backend]
- **Class:** SCALE
- **Today (observed):** `src/hooks/use-group-caller-id-options.ts:246`, `src/hooks/use-location-numbers.ts:43`, `src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/basic-info/queue-numbers-panel.tsx:99`, `.../call-queue/index.tsx:100`, `.../add-edit-call-queue/index.tsx:282` — all `fetchAllPages(allNumbersList)` to populate a picker or a column.
- **Build:** Server-searched async selects (debounced `search`, paged on scroll). For `call-queue/index.tsx`'s "Numbers" column, a per-queue number **count** from the list endpoint, not the full number set.
- **Files:** the five above.
- **Test:** 2,000-number tenant. Each picker opens instantly and finds a number by typed search regardless of its page. The queue list shows a numbers count without loading 2,000 rows.

**R-07 · Queue member / group picker re-render storm** — [MED]
- **Class:** SCALE
- **Today (observed/inferred):** `src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/add-members/index.tsx:65-215,274-314` — every cell (`MemberCheckboxCell`, `ManagerRadioCell`, `MemberRatingCell`, `MemberNameCell`) calls `useWatch({ name: 'members' })` / `'manager'`; `columns` memo keyed only on `[currentMembers]`; page size to 200. One toggle re-renders 200 rows, each recomputing `isOnQueue` O(members); `SelectAllHeader` is O(currentMembers × members). `group-picker.tsx:69-296` — loads all groups at `limit: 200` **including each group's full member JSON**; groups past 200 unreachable; `searchGroups` (`lib/queue-groups.ts:282-294`) rebuilds every group's member-label array per keystroke, no debounce.
- **Build:**
  1. Build `Set<memberKey>` once per `members` change; pass it to cells; cells read O(1). Memoise each cell component.
  2. Give `columns` a stable identity (don't reference `selectedCount` inside a memo keyed only on `[currentMembers]`).
  3. `group-picker`: paginate/virtualise the group list; don't pull member JSON until a group is expanded; debounce the search; memoise member-label arrays in `toQueueGroup`.
  4. `lib/queue-groups.ts` `toQueueGroup`: `uuid: uuid || name` risks a React-key collision for two id-less groups — use a stable synthetic key.
- **Files:** `add-members/index.tsx`, `add-members/group-picker.tsx`, `src/lib/queue-groups.ts`.
- **Test:** Queue member picker at page size 200. Toggling one member commits ~1 row, not 200 (Profiler). A tenant with 250 groups can reach group #240 via search. Typing in group search does not lag.

**R-08 · IVR "Forward to Group / Queue" target lists silently truncate** — [MED] · [needs backend awareness]
- **Class:** SCALE
- **Today (observed):** `src/hooks/common.ts:136-161` (used by `src/components/custom/forward-action-all.tsx:124-126`) — `useGetIVR` `limit: 9999`, `useGetQueueList` `limit: 200`, `useGetDepartment()` **with no page/limit** (server default applies). Every key-press row re-runs the unmemoised `departmentData` / `IVRData` / `QueueData` / `forwardTypesOptions` `.map`s on every `watch('ivrActions')` change.
- **Build:** Real pagination or an explicit high limit (matching the platform's own cap — note `limit` is clamped to 200 at the axios layer, so `9999` already silently becomes 200; use `fetchAllPages` **only if** the count is bounded, otherwise an async search select). Memoise the option arrays; lift them out of the row.
- **Files:** `src/hooks/common.ts`, `src/components/custom/forward-action-all.tsx`.
- **Shape:** target option = `{ label, value, type: 'queue'|'group'|'ivr'|'extension'|'voicemail' }`.
- **Test:** Tenant with 300 groups and 250 queues. In an IVR key-press "Forward to Group", all 300 groups are reachable (search or paged). Editing one key-press row does not re-render the others.

---

## 6. A-series — Structural / architecture improvements

**A-01 · One `<WizardShell>` for Queue / IVR / Department** — Class: STRUCTURE
- **Today:** three wizard shells (`call-queue` 911 lines, `department` 628, `ivr` 610) each re-implement the stepper and forward-gating **differently**: queue uses `trigger()` + a `schemaIndex` map that deliberately doesn't line up with `TABS_ORDER` (`add-edit-call-queue/index.tsx:62-78`); IVR and Department hand-roll a `schema.validate` loop feeding `form.setError` (`add-edit-ivr/index.tsx:108-144`, `new-department/index.tsx:212-248`).
- **Build:** Extract `<WizardShell steps={[...]} onFinish={...}>` owning tab state, forward-gating via one validation strategy (`trigger(fieldsForStep)`), and the error-tooltip-on-tab UI. Migrate all three. Expect a few hundred lines net removed.
- **Test:** All three wizards still gate Next on the current step's validity, still show the per-tab error marker, still submit the same payloads (snapshot the request bodies before/after).

**A-02 · Merge the two `create-identity.tsx` copies** — Class: STRUCTURE
- **Today (observed):** `src/pages/admin-settings/numbers/all-numbers/add-number-new/create-identity.tsx` (~1,008 lines, buy flow step 2) and `src/pages/admin-settings/numbers/all-numbers/add-number-2/create-identity.tsx` (~1,020 lines, Identities edit drawer) differ by ~34 lines, all responsive layout classNames. `add-number-2/` contains only this one file, kept alive by one import in `identities-and-address-page-layout/Identities/index.tsx:13`.
- **Build:** One component with a `layout`/`className` prop. Point both importers at it. Delete `add-number-2/`.
- **Test:** Buy-a-number step 2 and the Identities edit drawer both render and submit identically to today.

**A-03 · One parser for `forward_call_actions`** — Class: STRUCTURE
- **Today (observed):** `parseForwardActions` (`src/lib/call-standard`) and `parseActions` (`src/lib/number-labels`) both `JSON.parse` the same `forward_call_actions` blob with slightly different guards.
- **Build:** Keep one (the more defensive), re-export the other name from it as a deprecated alias, migrate call sites, then remove the alias.
- **Test:** By line, number-list labels, and set-number-forwarding all show the same forwarding summary for the same row.

**A-04 · Shared account-settings form skeleton** — Class: STRUCTURE
- **Today:** each of the six My Account screens re-implements `useQuery(getUserDetails, bespoke key)` + `useForm` + `watch→state` + `useMutation(updateUserSettings)` + `handleAlert` + `invalidateQueries` + `invalidateGlobalUsersDirectory`.
- **Build:** `useAccountSettingsForm({ schema, toForm, toPayload })` on top of S-04's `useUserDetails()`. Adopt the working hydration guard from `src/pages/settings/greetings/index.tsx:120` (one-shot ref + `reset(..., { keepDirtyValues: true })`) for all of them — the other four currently re-hydrate on any background refetch and can wipe in-progress edits.
- **Files:** new `src/hooks/use-account-settings-form.ts`, the six screens.
- **Test:** On each screen: start editing a field, trigger a background refetch of `['userInfo']` (focus another tab and back, or invalidate from devtools) — the in-progress edit is **not** overwritten. Save still writes a correctly-merged payload.

**A-05 · Extract `update-forwarding` hydrate + serialise into a tested lib** — Class: STRUCTURE
- **Today:** `src/pages/admin-settings/people/update-forwarding/index.tsx` is 1,097 lines; the hydration effect is ~316 lines (`:293-808` region) and `onSubmit`'s payload builder ~138 lines. Most of B-08–B-10 live here.
- **Build:** Move the pure mapping (server record ⇄ form values) into `src/lib/user-forwarding-record.ts` with unit tests covering: missing `settings`, custom-role manager, failure-action `personal` on/off, greeting `uuid`/`is_default` round-trip. Type `settings` and `callRules` (they are `any` today at `:79-82`).
- **Test:** New unit tests pass. The screen produces byte-identical payloads to today for a set of captured real records (snapshot test).

**A-06 · Type the mutation payload builders** — Class: STRUCTURE
- **Today (observed):** 5,776 `: any` + 434 `as any` in `src/`. The payload builders (add-number order, queue save, forwarding save, company sections) are where shape bugs (B-17, B-09, B-21) originate.
- **Build:** Introduce `DidRow`, `QueueMember`, `GreetingSlot`, `OrderPayload`, `ForwardingRecord` types and apply them to the builders touched by this brief. Not a codebase-wide sweep — just the files in scope, plus a lint rule forbidding new `queryClient: any`.
- **Test:** `tsc -b` passes with the new types; the builders no longer contain `any` in their signatures or return types.

---

## 7. I-series — Industry-standard gaps

**I-01 · No default `staleTime` / caching policy** — covered by **S-04**. Standard practice is a non-zero default `staleTime` and a small number of well-known query keys, not per-screen bespoke keys.

**I-02 · Query-client error handling is toast-only, no typed error surface** — `src/services/api/axios.tsx` maps HTTP status → toast globally. There is no per-mutation typed error object screens can branch on (e.g. B-18 needs "assignment failed" vs "payment failed"). Add a normalised `ApiError` (`{ status, code, message, fields? }`) thrown by `apiClient`, and let mutations attach `onError` handlers that act on `code`. Keep the global toast as the fallback.

**I-03 · `console.log` shipped in production paths** — remove render-time / success-path logs:
- `src/pages/admin-settings/numbers/all-numbers/add-number-new/modal/payment-modal/index.tsx:118`
- `src/pages/admin-settings/numbers/all-numbers/add-number-new/create-identity.tsx:87-88` and `add-number-2/create-identity.tsx:87-88`
- `src/pages/admin-settings/numbers/identities-and-address-page-layout/verification/index.tsx:11`
- `src/pages/admin-settings/numbers/set-number-forwarding/index.tsx:483`
- `src/pages/admin-settings/numbers/all-numbers/add-number-new/index.tsx:156` and `identities-and-address-page-layout/Identities/index.tsx:116` (these are `catch { console.log(err) }` — replace with real error handling or a silent `captureException`)
- `src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/index.tsx:362,530,540,671`
- **Test:** `grep -rn "console\.\(log\|info\)" src/pages/admin-settings src/pages/settings` returns nothing (or only explicitly-allowed dev-only guarded lines). Note `src/App.tsx:64` already silences `console.log` in prod builds — but the calls should still be removed from source.

**I-04 · Silent `catch` blocks** — `add-number-new/index.tsx:156`, `Identities/index.tsx:116`, the `update-forwarding` hydration try/catch (B-10). A caught error must either be shown to the user, retried, or reported to an error tracker — never only logged.

**I-05 · No list virtualisation anywhere** — `TableManager` paginates server-side (good) but renders the full page (25–200 rows) into the DOM with no windowing, and several screens render *unbounded* client arrays (By line, Call Coverage, Locations, group-picker). Adopt a virtualised row model (`@tanstack/react-virtual`) for `TableManager`'s body and for any remaining client-rendered list over ~100 rows.

**I-06 · No optimistic-update / rollback pattern** — every mutation is fire-then-invalidate. For high-frequency toggles (presence, queue member on/off, notification switches) add optimistic updates with rollback on error, using react-query's `onMutate`/`onError`/`onSettled`. Lower priority than S/B/R.

**I-07 · Accessibility: missing `key`s (B-07), radio groups without `name`, drag lists without keyboard support** — sweep the audited screens for `map` without `key`, form controls without labels, and dnd-kit lists missing `KeyboardSensor`. Not blocking, but standard.

---

## 8. Do NOT touch / already correct

- **`src/components/custom/table-manager.tsx`** — server-side pagination, `manualPagination`, debounced search, `totalPages` handling are all correct. Extend it (virtualisation) but do not rewrite its fetch/pagination logic.
- **`src/services/api/axios.tsx`** — the `limit` clamp to 200, the post-logout request guard (`isSessionTerminated`), and the `X-ORG-ID` header injection are deliberate and load-bearing. Leave them. (Note the clamp means any `limit: 9999` in code is already 200 — see R-08.)
- **`src/lib/number-list-cache.ts`** — the helper is well-built and uses the correct v5 signature. Only change: add `'releasedNumbersList'` (B-13).
- **`src/lib/queue-members.ts` and `src/lib/queue-groups.ts`** — pure, documented, tested. These are the **spec** for the Groups migration (B-25–B-28), not something to change. Minor nit only: `queue-groups.ts` `toQueueGroup` synthetic key (R-07.4).
- **`src/pages/settings/greetings/index.tsx` hydration guard** (`:120`, one-shot ref + `keepDirtyValues`) — this is the correct pattern; copy it into the other account screens (A-04), don't "simplify" it away.
- **People list server-side pagination** (`getUserList` → `POST /api/user/list` with `{ page, limit, search }`) — correct end to end. The People problems are re-render cost (R-01) and the `setTabData` bug (B-08), not the data layer.
- **The three main Numbers views** (All / In use / Unused) — one component, one paginated endpoint differing only by `type`. Correct. Do not "split" them.
- **Route code-splitting** in `src/router/index.tsx` — everything is `lazy()`. Fine.
- **`calculatePlanTax` / signup** — out of scope, and it has a known separate issue; do not touch from this brief.

---

## 9. Suggested sequencing

1. **S-01** (invalidateQueries sweep + lint rule) — unblocks clean testing of everything else.
2. **B-08, B-13, B-21, B-22, B-01, B-24** — one-to-few-line high-impact bugs; ship as one PR per section.
3. **S-04** (`useUserDetails` + `staleTime`) → then **B-06** falls out, then **A-04**.
4. **R-01** (People re-render) — biggest perceived-performance win at 1,000 users.
5. **B-25–B-28** as one PR (Groups → `lib/queue-members.ts`).
6. **B-29** (IVR dangling-target blocking).
7. **S-02** interim (explicit-load + paginate) applied to **R-02, R-03, R-05, R-04**.
8. **R-06, R-07, R-08** (pickers).
9. **S-03**, then **A-01 / A-02 / A-03 / A-05 / A-06**, then **I-series**.
10. Backend tickets (headcount-by-site, coverage summary, by-line grouping, admins-only filter, per-queue number count, DID reservation release) — file early, land when ready and swap the interims out.

---

## 10. Open questions for the product owner (not for the builder to decide)

- **B-09:** is the product default for a failure-action "personal" flag on or off?
- **B-15:** does a DID reservation *release* endpoint exist? If not, is TTL-only acceptable short-term?
- **B-12:** should the Verifications tab be built now or hidden until the backend supports it?
- **R-02/R-03/R-05:** approve the "explicit Load button" interim UX, or wait for the backend endpoints?
- **S-01 Ground Rule 7:** any screen known to *depend* on the current full-cache refresh that must keep updating?
