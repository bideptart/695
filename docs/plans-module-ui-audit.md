# Plans module — UI audit and what was changed

19 September 2026. **Status: TESTED, not CONFIRMED.** The author does not mark
their own work confirmed (`docs/WORKING-AGREEMENT.md` §3).

The super-admin Plans module is **not in this repository.** It lives in
`/root/UCAAS/mcm-repos/admin-portal`, which has a Bitbucket remote we do not own
and do not push to. This file is the record here so the work is not lost.

---

## Where the change is

| | |
|---|---|
| Repository | `/root/UCAAS/mcm-repos/admin-portal` (remote `git@bitbucket.org:mycountry/admin-portal.git`) |
| Branch created | `claude/plans-drawer-responsive-2026-09-19` |
| Commit | `26a3d4a`, parent `81a413a` (`main`) |
| Pushed? | **No.** The remote is not ours |
| Deployed? | **No.** The live bundle is `/var/www/admin-unified/dist` on 104.194.8.181 and was not touched |
| `HEAD` after the work | still `main` at `81a413a` — unmoved |

That repo had ~37 uncommitted files belonging to someone else, including a live
Plans rebuild. **None were touched.** No `checkout`, no `stash`, no `restore`, no
branch switch. The commit was built with plumbing — a temporary index seeded from
`HEAD`, eight files added by explicit path, `commit-tree`, `update-ref` — so the
working tree and `HEAD` never moved. `git status` before and after the commit is
byte-identical (45 entries: their 37, my 8).

Files changed (8):

```
src/components/TextInput/index.tsx
src/components/CustomSelect/index.tsx
src/Widgets/Dialog/index.tsx
src/Widgets/SideDrawer/index.tsx
src/components/Plans/AddPlanDrawer.tsx
src/components/Plans/schema.ts
tests/plan-schema.build.cjs      (regenerated from schema.ts with esbuild)
tests/plan-schema-test.cjs
```

---

## The root cause behind most of it

`admin-portal/tailwind.config.ts` defines custom screens:

```ts
screens: { xs: "280px", sm: "768px", md: "1024px", lg: "1280px",
           xl: "1500px", xxl: "1600px" }
```

**That file is never loaded.** The build uses `@tailwindcss/vite` (Tailwind v4),
which does not read a JS config unless the CSS asks for it with `@config`, and
`src/index.css` does not. Verified against the production bundle rather than
assumed — `dist/assets/index-*.css` contains:

- `@media(min-width:40rem)`, `48rem`, `64rem`, `80rem`, `96rem` — Tailwind's own
  defaults (640 / 768 / 1024 / 1280 / 1536), **not** the configured ones.
- **Zero** `.xs\:` or `.xxl\:` rules. Those two variants generate nothing.

Consequences, both of them live today:

1. **225 `xs:` / `xxl:` class usages across the app are dead**, in 20+ files.
2. Every `sm:` fires at 640px where the author meant 768px, and `md:`/`lg:`/`xl:`
   are each one notch off from the intent.

The dangerous half of this is a pattern that appears throughout: a class ladder
written `xxl: xl: lg: md: sm: xs:` with **no unprefixed rung**. Because `xs:` is
dead, there is nothing at all below 640px. Measured on the real drawer at 360px
before the change: every text input and select had `padding-top: 0px;
padding-bottom: 0px` and was **19px tall**, against 31px at 768px — text against
the border.

**This commit does not add `@config`.** Switching 225 dormant classes on and
moving every breakpoint in the console at once is a separate, deliberate change
that needs its own regression pass. It repairs only the ladders on the Plans
drawer's own path.

---

## Defects found, and what was done

| # | Defect | Measured before | After | Fix |
|---|---|---|---|---|
| 1 | `TextInput` / `CustomSelect` default padding ladder has no base rung → no vertical padding below 640px | input 19px tall, padding `0px` at 360 | 31px, `6px` | base `py-1.5` added (= what `sm:` already says); dead `xxl:` restored as `min-[1600px]:`, which resolves to the same `py-2` `xl:` already gave |
| 2 | `Dialog` footer buttons: same missing base rung → Cancel/Submit have no vertical padding on a phone | `py` = 0 below 640 | `py-1` | base rung added |
| 3 | `Dialog` panel takes a percentage width from callers (`w-2/4`, `w-[35%]`) → a 130–180px panel at 360px | — | full width below 640 | `max-sm:w-full!` + `max-sm:p-4` |
| 4 | `SideDrawer` height and top-margin ladders have no base rung → below 640px the drawer has no height and no top margin, and sits under the app header | `drawerTop` **0** at 360 | 48 | base `h-[calc(100vh-3rem)] mt-12`; `xxl:` → `min-[1600px]:` |
| 5 | `SideDrawer` inline width has no floor — 75% of a 360px phone is 270px | drawer **270px** at 360 | **352px** | `min(100%, max(<width>, 22rem))` — the identity at 470px and above |
| 6 | With the drawer near full width the close button, pinned outside its left edge, would be clipped off-screen | would be at x = −4.8px | on screen, top-right | moves inside below 640px only |
| 7 | `SideDrawer` content box is `h-[calc(100vh-3.5rem)]` while the drawer is the viewport *minus a top margin* → always taller than its own parent: a dead white strip under every drawer footer | ≈73px at 360, ≈25px at 768/1024 | **0px at all four widths** | measured against the parent (`100%`); `AddPlanDrawer`'s form, pinned to `h-[calc(100vh-8rem)]` to work around exactly this, becomes `h-full` |
| 8 | Rate cards grid is `lg:grid-cols-4` — a **viewport** rule on a container that is 75% *of* the viewport | 4 columns in a 768px drawer at 1024 → 176px per control, of which the `$` and `/ min` boxes take ~90px | 2 columns, **335px** per control; still 4 at 1440 | `xl:grid-cols-4`. **Deliberate layout change** — the only one |
| 9 | Drawer footer says *"The plan is created inactive; activate it from the list when it is ready."* Commit `f9c5b81` made a new plan **Active** on save, and the sub-header at the top of the same form already says so | contradicts the payload it sends | corrected | copy only |
| 10 | Licences may be set below minimum seats — a plan whose cheapest legal order already exceeds its own cap. The two fields are in different drawer sections | saveable, invisible afterwards | refused, with a reason | new rule in `schema.ts` + 6 tests |

Two non-blocking warnings were added, shown **before** the save rather than as a
server error after it:

- "Show on the pricing page" together with "Plan is active = off" now says that
  nothing will appear there, and where to turn it on.
- The licences hint names the minimum seats the value has to clear.

**Nothing about the contract changed.** No field name, no `setValue`, and no part
of the submit payload in `onSubmit` was altered. Every existing action still
posts what it posted before.

---

## Test and build numbers

| | Before | After |
|---|---|---|
| `tests/plan-schema-test.cjs` | **71 passed, 0 failed** | **77 passed, 0 failed** |
| `tests/company-stats-test.cjs` | 38 passed, 0 failed | 38 passed, 0 failed |
| `tests/series-test.cjs` | 42 passed, 0 failed | 42 passed, 0 failed |
| `npm run build` | exit 0, built in 20.06s | exit 0, built in 17.69s |
| bundle CSS | 166.77 kB (gzip 45.42) | 167.75 kB (gzip 45.58) |
| bundle JS (entry) | 2,166.07 kB (gzip 591.02) | 2,167.03 kB (gzip 591.32) |

`tests/plan-schema.build.cjs` is an esbuild bundle of `schema.ts` and was
regenerated, because the tests import the bundle and not the source:

```
npx esbuild src/components/Plans/schema.ts --bundle --platform=node \
    --format=cjs --outfile=tests/plan-schema.build.cjs
```

The six new cases: a cap below the minimum seats is caught; equal is fine; above
is fine; unlimited licences ignore it; a pool plan is not checked at all; and a
licence count of 0 still reports its own rule rather than this one.

---

## How responsiveness was verified

Not by eye, and not by reading class names.

The admin console needs an API and a login, so the two Plans screens were
mounted in an isolated Vite harness inside the repo under `tmpclaude-harness/`
(a path `.gitignore` already covers with `tmpclaude-*`), driven by a headless
Chromium through Playwright, and the harness was deleted afterwards. It:

- mounted the **real** `SideDrawer` + `AddPlanDrawer` and the **real** Plans list
  with the real Redux store and the real compiled `src/index.css`;
- seeded the React Query cache with rate-card rows, and resolved
  `services/axios/apiInstance` to a stub, so nothing reached the network;
- measured at **360, 768, 1024 and 1440 px** and screenshotted each.

What was measured at each width: document scroll width vs viewport (horizontal
overflow), drawer width / top / height, computed padding and height of a real
input, close-button position and whether it is on screen, Save-button position
and whether it is in view, dead space between the footer and the drawer's bottom
edge, grid column counts, the widest element overhanging the right edge, and any
uncaught page errors.

Drawer, before → after:

| | 360 | 768 | 1024 | 1440 |
|---|---|---|---|---|
| drawer width | 270 → **352** | 576 → 576 | 768 → 768 | 1080 → 1080 |
| drawer top | 0 → **48** | 48 → 48 | 48 → 48 | 56 → 56 |
| input padding | 0px → **6px** | 6 → 6 | 6 → 6 | 8 → 8 |
| input height | 19 → **31** | 31 → 31 | 31 → 31 | 37 → 37 |
| gap under footer | ≈73 → **0** | ≈25 → **0** | ≈25 → **0** | ≈7 → **0** |
| rate control width | — → 270 | — → 239 | 176 → **335** | 238 → 238 |
| page overflow | 0 | 0 | 0 | 0 |
| page errors | none | none | none | none |

Every 768/1024/1440 figure is unchanged except the rate-card grid, which is the
one deliberate change. That is the evidence for "no-op above 640px", not a claim.

Plans **list** screen, after (6 stub rows, all four widths): no page errors, no
page-level horizontal overflow at any width. The table is 995px wide and its
container is 326px at 360 and 718px at 768 — it **scrolls inside its own box**
rather than breaking the page. That is a degradation, not a failure, and it is
left alone (see below).

### What this did not verify

- The **real** API, real data volumes, long plan names, and error/empty states.
- Any screen other than the Plans list and the Add/Update Plan drawer, even
  though `TextInput`, `CustomSelect`, `Dialog` and `SideDrawer` are shared by the
  whole console. The changes to those four are additive below 640px and
  identical at or above it, but that is an argument, not a measurement.
- Touch behaviour, keyboard navigation, and screen readers.
- Anything on the live console. **Nothing was deployed.**

---

## Not done — prioritised

1. **`tailwind.config.ts` is not loaded.** The single highest-value fix in the
   whole console, and the most dangerous: adding `@config` turns on 225 dormant
   classes *and* moves every breakpoint at once. Needs its own branch, its own
   before/after screenshots of every screen, and its own review. **Do not do it
   casually.**
2. **The same missing-base-rung bug in ~20 other files** — `FormSelect`, `Tab`,
   `SideDialog`, `PhoneInput`, `CommonButton`, `DateDropdown`, `CallHistory`,
   `Rates/*`, `Carrier/*`, `Login`, `Header`, `DIDNumber/*`. Every one of them is
   unstyled below 640px in the same way the inputs were. Mechanical, but it is
   20 files across modules other agents are editing.
3. **The Plans list table below 640px.** It scrolls horizontally inside its own
   box, which is survivable but not good — 9 columns in 326px. A card layout
   below `sm` would be the right answer. **Not attempted**: `Plans/index.tsx` and
   `CommonTable/index.tsx` both currently carry another person's uncommitted
   work.
4. **`Features.tsx`, `accessFeatures.tsx`, `CostDetails.tsx`,
   `TrialPlanFields.tsx`** — the four other Plans screens. All four are under
   active edit by someone else right now and were deliberately not touched. They
   need the same audit once that work lands.
5. **`AddPlanDrawer.tsx` is 1,241 lines with `//@ts-nocheck` at the top.** Nine
   sections in one file, no types. Splitting it per section would make every
   future change to this screen cheaper, and it is exactly the kind of change to
   do while nobody else is in the file.
6. **`planValidationSchema(hasSMSAccess, hasFAXAccess, hasAiChatAccess,
   hasAiVoiceAccess)`** is called with four arguments by `AddPlanDrawer`, and
   `planValidationSchema` takes none. The real mechanism is the `context` prop on
   `useForm`. Harmless, and misleading to the next reader.
7. **No end-to-end tests exist for this console**, so "every existing action
   still works" rests on the payload being unchanged by inspection plus a passing
   build — not on a test that clicks Save.
