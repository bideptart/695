# Audit — C11 route guards and the two hidden company screens

Branch audited: `build/c11-route-guards-20260921`, tip `0ab89b8b`, single commit.
Base compared against: `origin/main` = `ce734c30`.
Auditor worktree: `/home/ucaas/mycountrymobile-web/.claude/worktrees/agent-a3491a9e39eae75d2`.
**Every check below ran on host 215 (`host-134-119-214-215`, 134.119.214.215), the source
machine. 181 was not contacted. Nothing was deployed, built into the real dist, or
installed anywhere.**

**Freshness cutoff: 2026-09-21 08:39Z.** Nothing in this document has been rechecked
after that timestamp. Everything here is source-level evidence on 215; there is no live
evidence of any kind, because this change is not deployed.

## One sentence at the top

The builder's four claims all survive retest at source level. The one wording I bounce is
claim 3: the report to me said "three new tests registered in
`scripts/test-core-regressions.mjs`" — two runners are registered, the third file is a
shared parser module they both require. The commit message gets this right ("Two
regression tests"); only the hand-off report overstated it.

**"Reachable by clicking" is CONFIRMED-BY-PARSER ONLY.** I did not open a browser, did
not sign in, and did not click a tab. What I proved is that `COMPANY_SECTIONS` now holds
both rows, that `TabRail` maps every row to a `NavLink` with no filtering, that the
router mounts both paths, and that both labels survive into a real production build.
A human still has to click them once on a real screen before anyone says the screen works.

---

## Claim 1 — two rows added to `company-sections.ts`, both screens now reachable by clicking

| | |
|---|---|
| **State** | **CONFIRMED (by parser and build; not by browser)** |
| Host | 215 |

| Check | Command | Result | Control |
|---|---|---|---|
| Rows present in source | `Read src/pages/admin-settings/company/company-sections.ts` | `{ path: 'voicemail', label: 'Ringing & voicemail' }` at :21, `{ path: 'calling', label: 'Calling' }` at :26 | — |
| Routes ↔ menu agree, by **my own grep**, not the builder's parser | `sed -n '736,789p' src/router/index.tsx \| grep -oE "path: '[a-z-]+'"` vs `grep -oE "\{ path: '[a-z-]+', label:" src/pages/.../company-sections.ts`, compared with `comm` | routed=16, menu=16, `comm -23` empty, `comm -13` empty | `grep -c "^greetings$"` = 1 in both files (a name I know is there); `grep -c "voicemail-invented-xyz"` = 0 in both (a name I know is not). Both behaved, so the empty set difference is real |
| The menu is actually built from the list | `Read src/pages/admin-settings/company/company-layout.tsx:100-106` | `<TabRail items={COMPANY_SECTIONS.map(...)} />` — every row becomes a `NavLink`, no filter, no role test | `src/components/mcm/tab-rail.tsx` renders one `<NavLink>` per item |
| The CSS that makes the rail work is in scope | `grep -rn "mcm-page" src/pages/admin-settings/index.tsx` | `:17 <div className="mcm-page mcm-admin">` wraps the whole Admin outlet, so `.mcm-page .tabnav-scroll` applies to the company rail | The selectors are all `.mcm-page .tabnav*`; without this ancestor none would apply |
| No second menu source needs a row | `grep -rn "COMPANY_SECTIONS\|admin-settings/company/" src/` | Only `company-layout` (TabRail + breadcrumb) and `section-actions` (prev/next) read the section list. The admin sidebar, `use-setup-progress`, `settings/general` and `company-settings-card` import only `COMPANY_RULES_PATH` (one entry, phone-rules). GlobalSearch lists the area root and Location management and has never listed any section | Control: `grep` for `'Greetings'` in `search-config.ts` hits line 61 — a *different*, top-level Greetings area. So GlobalSearch's silence on company sections is uniform across all 16, not a gap specific to these two |
| Prefetch is not broken by the new paths | `Read src/router/route-prefetch.ts:19-20, 237-245` | `matchesPrefix = path === prefix \|\| path.startsWith(prefix + '/')`, so `/admin-settings/company/voicemail` does **not** match the `.../voicemail-pin-rollout` entry; it falls to the generic `/admin-settings/company` entry exactly as the other 14 sections do | The specific `voicemail-pin-rollout` prefix was the one plausible false match; the matcher rules it out |

### Mobile layout — does the rail really scroll at 16 tabs at 375px?

**CONFIRMED BY CSS READING, not by a rendered browser.** `src/components/mcm/mcm-page.css`:

- `.mcm-page .tabnav-scroll` (:1507-1530) — `overflow-x: auto`, `overflow-y: hidden`,
  `flex: 1`, `min-width: 0`, `overscroll-behavior-x: contain`.
- `.mcm-page .tabnav-tab` (:1536-1553) — `flex: none`, `white-space: nowrap`,
  `padding: 0 12px`, `font-size: 15px`.
- The 640px media query (:1735-1752) changes padding and title size only; its own comment
  says "The row itself needs no breakpoint — it scrolls at every width", and I found no
  wrap or clip rule anywhere that would contradict it.

With `flex: none` and `nowrap`, 16 tabs cannot wrap. The narrowest label ("Alerts") still
gives a tab of roughly 70px including its 24px padding, so 16 tabs plus 15 six-pixel gaps
exceed 1,100px against a 375px viewport by a wide margin. It must overflow, and
`overflow-x: auto` makes that a scroll rather than a clip.

**Honest caveat, not a defect:** on a touch screen the affordance is thin.
`scrollbar-width: none` (:1523) hides the bar and `@media (hover: none)` (:1724-1728)
removes both chevrons, leaving only a part-cut-off tab to say the row continues. That is a
deliberate, commented decision and it predates this branch. I record it so nobody reads
"CONFIRMED" as "someone looked at it on a phone". Nobody has.

---

## Claim 2 — `/admin-settings/billing` index route given `adminOnly: true`

| | |
|---|---|
| **State** | **CONFIRMED (source-level; UI gate only)** |
| Host | 215 |

| Check | Command | Result | Control |
|---|---|---|---|
| The guard is there, at the line claimed | `Read src/router/index.tsx:1504-1509` | `index: true, element: <ProtectedRoute element={<BillingSummary />} guard={{ adminOnly: true }} />` — matches the sibling `BILLING_SECTIONS.map` guard at :1513-1516 exactly | On `origin/main` the same node at :1504 is the bare `{ index: true, element: <BillingSummary /> }` |
| `adminOnly` is a real key, not a typo that does nothing | `Read src/router/protected-route.tsx` | `adminOnly?: boolean` is declared on `FeatureGuard` (:15) and acted on at :57 — `if (guard?.adminOnly && !IS_ADMIN) return <AccessDenied .../>`, checked *before* the plan gate | `npx tsc -b --force` → **exit 0**. `FeatureGuard` is a typed object literal, so a misspelt key would be an excess-property error rather than a silent no-op |
| No ancestor already covered it | `Read src/router/index.tsx:631-635` and :1490-1526 | `admin-settings` is `element: <AdminSettings />` with no `ProtectedRoute`; `billing` has no element of its own. There was no ancestor guard, so the gap was real | The guard test run against main's file reports exactly this one route |

This is a **UI gate only**. A hidden screen is not a permission — the API still has to
refuse the request. I did not test the API; 181 is read-only for this lane and nothing is
deployed.

---

## Claim 3 — three new test files, registered, with controls that fail on `origin/main`

| | |
|---|---|
| **State** | **CONFIRMED on substance; the report's wording is bounced** |
| Host | 215 |

| Check | Command | Exit / output | Control |
|---|---|---|---|
| Whole gate passes on the branch | `npm run test:core` (stdout redirected to a file, `echo $?` read directly — never through a pipe) | **exit 0**. Tail: `Company sections: 16 routes and 16 menu rows agree.` / `Admin route guards: 125 routes read, 34 open and all accounted for (24 tracked as an open gap).` / `Core regression gate passed against freshly compiled source.` | The 14 pre-existing pricing subtests also ran and passed in the same invocation, so the runner itself works |
| Types | `npx tsc -b --force` (forced; the non-forced form can lie) | **exit 0**, no output | — |
| **The controls really fail on main.** Built an isolated tree at `scratchpad/mainctl/` holding `git show ce734c30:src/router/index.tsx` and `:…/company-sections.ts` plus the branch's three test files and a `node_modules` symlink | `node tests/company-sections-test.cjs` | **exit 1** — `FAIL /admin-settings/company/voicemail is routed but has no row in COMPANY_SECTIONS`; same for `calling`; plus the two named-outright checks | `md5sum` of the extracted `index.tsx` equals `git show …\| md5sum` (`d25228ec…`), so the control tree really is main's bytes |
| | `node tests/admin-route-guards-test.cjs` | **exit 1** — `FAIL /admin-settings/billing (index) (src/router/index.tsx:1504) has no guard and is not on the allowlist` | Same tests exit 0 on the branch. A test that passed on both would be worthless; neither does |
| Registration, exactly | `Read scripts/test-core-regressions.mjs:39-42` | **Two** runners registered: `tests/company-sections-test.cjs` and `tests/admin-route-guards-test.cjs` | `tests/router-routes.cjs` is the shared TypeScript-parser module both `require`; it is exercised transitively but is not a third registered test |

**Bounce (wording only, not substance):** the hand-off report said "Three new tests
(tests/router-routes.cjs, tests/company-sections-test.cjs, tests/admin-route-guards-test.cjs)
registered in scripts/test-core-regressions.mjs". Three files were added; two tests are
registered. The commit message says "Two regression tests" and is correct. I am recording
this because a reader counting registered gates from the report would count one too many.

Both tests carry their own positive controls in-file (`company-sections-test.cjs:28-29`
guards against an empty parse; `admin-route-guards-test.cjs:84-89` asserts three routes it
knows are guarded are read as guarded). I checked those controls are not vacuous by
running the tests against main, where they still pass while the real assertions fail.

---

## Claim 4 — PE-1, PE-2, PE-8 already landed on `origin/main`

| | |
|---|---|
| **State** | **CONFIRMED at the anchors the builder cited. The mapping from anchor to requirement is UNVERIFIABLE here — see the caveat.** |
| Host | 215 |

| Check | Command | Result | Control |
|---|---|---|---|
| Both cited commits are on main | `git merge-base --is-ancestor cb381d89 ce734c30` → **exit 0**; same for `1e2f5615` → **exit 0** | Both are ancestors of `origin/main` | `git merge-base --is-ancestor 0ab89b8b ce734c30` → **exit 1**. The branch tip is correctly *not* on main, so the test distinguishes |
| PE-1 (`/admin-settings/users/role`) | `grep -n -A8 "path: 'roles'," mainctl/src/router/index.tsx` | `:1077 element: <ProtectedRoute element={<DirectoryRoles />} guard={{ adminOnly: true }} />`. `/admin-settings/users/role` at :1130 is a `<Navigate>` to `/admin-settings/roles`, so the redirect lands on a guarded route | The same read of the same file shows billing index at :1504 with no guard — the read distinguishes guarded from unguarded |
| PE-2 (`/admin-settings/numbers/coverage`) | `grep -n -A8 "path: 'coverage'" mainctl/src/router/index.tsx` | `:1147-1152 <ProtectedRoute … guard={{ permission: 'virtual_numbers.action.view' }} />` | as above |
| PE-8 (Queues + Skills columns) | `git show ce734c30:src/pages/directory/people.tsx` then `grep -n "Queues\|Skills"` | `:887 <th className="mcm-col-center">Queues</th>`, `:888 <th …>Skills</th>`, plus drawer keys at :1319 and :1323 | `grep -c "Flibbertigibbet"` on the same file = 0 — an invented column name that must be absent, and is |

**Caveat you must read before trusting this row.** I could not find the definitions of
C11, PE-1, PE-2 or PE-8 anywhere in the repository. `git grep -l "C11"` and
`git grep -l "PE-1\|PE-2\|PE-8"` over `docs/` return nothing on the branch; `git ls-tree
ce734c30 docs/` lists 118 entries and contains no `SECTION-*`, `HANDOVER-PACK-*`,
`HANDOVER-REGISTER-*` or `CORRECTION-PACKAGE-*` file, and the integration branch
`origin/integration/customer-account-20260921` (146 docs) has no SECTION-06 either.
Control: the same greps find `COMPANY_SECTIONS` in `docs/RECHECK-2026-09-19.md` and 195
files containing "voicemail", so the search scope works and the zeros are real.

So: I confirm the **anchors** the builder cited exist on main and do what the builder said
they do. I cannot confirm they **satisfy** requirements whose text is not in this
repository. `COMMON-RULES.md` instructs builders to read
`docs/SECTION-06-DEVELOPER-SPEC-2026-09-21.md`, which does not exist on any branch I can
reach. That is a programme-level gap, not the builder's fault, and it is the reason this
row is not a clean CONFIRMED.

---

## Style checks requested

| Check | Command | Result | Control |
|---|---|---|---|
| No competitor name added | `grep -inE 'dialpad\|ringcentral\|8x8\|five9\|genesys\|nextiva\|vonage\|talkdesk\|aircall\|ooma\|grasshopper\|twilio\|goto ?connect\|nice ?incontact\|zendesk'` over the 378 added lines of the diff | **no match (exit 1)**. The commit message is clean too | Same regex over `docs/` hits `docs/PROGRAM-BOARD.md` and two others, and `grep -c voicemail` on the added-lines file returns 4 — both the regex and the file are working, so the zero is real |
| No long comment blocks | read of the diff | See the defect list below — this one is **not** clean | — |

---

## Defects found — filed, not fixed. I changed no product code in this audit.

### D1 — OPEN — stale rationale and a now-redundant workaround banner

`src/pages/admin-settings/company/company-rules-form.tsx:220-234`

The comment at :220-225 reads:

> "that section was taken off the Company menu at a customer's request, twice, so it had
> become unreachable from the product - the only way in was a typed URL (14 Sep 2026)."

On this branch that is false: Calling is a tab in the very same `TabRail` this form renders
under. The banner at :226-234 ("Open Calling") was a workaround built *because* the tab was
missing, and it now offers a second route to a tab a few pixels away.

**Reproduction:** check out `build/c11-route-guards-20260921`; open
`src/pages/admin-settings/company/company-sections.ts:26` (the `calling` row is present) and
`src/pages/admin-settings/company/company-rules-form.tsx:221` (the comment says the row was
removed). The two files contradict each other in the same commit.

**Severity: low.** The banner's *visible text* is still true — Calling is on its own page and
the switch does enforce it — so nothing on screen lies to a customer. What is stale is the
developer-facing rationale, and the project rule is that an honesty note changes in the same
commit as the behaviour it describes. Whether to delete the banner or keep it as a
convenience link is a product call, not mine.

### D2 — OPEN (pre-existing, correctly surfaced by this branch, not introduced by it) — 24 AI-console admin routes have no guard at all

`src/router/index.tsx:920-924` onward; the full list is in
`tests/admin-route-guards-test.cjs:47-72`.

Verified independently of the builder's parser: `src/router/index.tsx:921-924` is
`{ path: 'captain/playground', id: 'captain-playground', element: <CaptainPlayground /> }`
— a bare element, no `ProtectedRoute`. The parent at :632-634 is
`{ path: 'admin-settings', element: <AdminSettings /> }`, also unguarded, so no ancestor
covers them. Control: `src/router/index.tsx:1077` and :1147-1152 in the same file *are*
`ProtectedRoute`-wrapped, so the read distinguishes guarded from unguarded.

**Reproduction:** as any signed-in non-admin, open `/admin-settings/captain/playground`.
No UI gate stands between the session and the AI assistant console's admin screens.

The builder did the right thing here: recorded it as `KNOWN_UNGUARDED`, with the reason
(no guarded sibling exists to copy a permission string from, so picking one would be a
guess) and a staleness check that fails the gate when an entry is fixed and not removed.
That is a tracked gap, not an approval, and the test output says so out loud: "24 tracked
as an open gap". **This is for the security lane, and it needs a server-side answer as well
as a route guard.** Whether the API already refuses these calls is untested — I did not
touch 181.

### D3 — OPEN (style, low) — comments longer than one line

`COMMON-RULES.md` says "comments are ONE line at most". Added by this commit:

- `src/pages/admin-settings/company/company-sections.ts:19-20` and `:24-25` — 2 lines each
- `src/router/index.tsx:1505-1506` — 2 lines
- `scripts/test-core-regressions.mjs:39-40` — 2 lines
- `tests/router-routes.cjs:1-7` — 7-line header, plus several multi-line inline comments
- `tests/company-sections-test.cjs:2-14` — 13-line header
- `tests/admin-route-guards-test.cjs:2-16` — 15-line header

**In fairness, the net direction is strongly the right one.** `company-sections.ts` lost 26
lines of comment and gained 4: the two paragraph-long blocks arguing about why the rows were
removed are gone, replaced by one clause each. I am recording D3 because the rule is
unambiguous and the test headers are long, not because this commit made the codebase wordier.
It did the opposite.

### Observation, not a defect — a file header that has never been true

`src/pages/admin-settings/company/company-sections.ts:3-5` says "The router builds its child
routes from this". It does not, and never has: `src/router/index.tsx:737-787` hardcodes all
16 children. That drift is precisely the bug C11 fixes, and it is now caught by a test rather
than by a comment. Unchanged by this commit, so it is not D-numbered — but the sentence is
still wrong and will mislead the next reader.

---

## Repository defect found in passing (not this branch's fault, not fixed)

`git fetch origin` fails outright in this checkout:

```
fatal: bad object refs/remotes/origin/docs/section-08-concurrency-dialler-20260921
error: … did not send all necessary objects
```

`refs/remotes/origin/docs/section-08-concurrency-dialler-20260921` points at
`238e11be663f238685b7b9774cb7b26530b8fad1`, which is not in the object store. Checked all
163 remote-tracking refs with `git cat-file --batch-check` over the SHA column: **162 resolve
to commits, that one is the only `missing`.** (My first pass fed `refname sha` lines in and
got "all 163 missing" — a bad check that looked exactly like a catastrophic finding. The
corrected run's 162 good objects are the control that says the second reading is the true one.)

I worked around it with `git ls-remote`, which confirmed
`origin/build/c11-route-guards-20260921` = `0ab89b8b` and `origin/main` = `ce734c30` —
matching my local copies, so this audit read the same bytes origin holds.

I did **not** repair the broken ref. Other sessions share this object store and pruning
another lane's remote-tracking ref is not my call.

---

## What would move claim 1 from CONFIRMED-by-parser to LIVE VERIFIED

Nothing in this document is live evidence, and the change is not deployed. After a deploy
the auditor should, on the real site and naming the host they used:

1. Sign in as a **company administrator**, open Admin → Company Rules, and click the tabs
   **Ringing & voicemail** and **Calling**. Both must open their own screen.
   *Control:* click **Greetings** in the same rail — a tab that has been there throughout.
   If Greetings fails too, the rail is broken, not these two rows.
2. Narrow the window to **375px** (or use a real phone) and confirm the rail scrolls
   sideways to reach the last tab, **Desk phones**, without the row wrapping or clipping.
   *Control:* the same rail at desktop width, where all or nearly all tabs are visible.
3. Sign in as a **non-administrator** and open `/admin-settings/billing` directly.
   Expect the Access Denied screen, not the billing summary.
   *Control:* the same person opening `/admin-settings/account/profile`, which must still
   open normally. If both are refused, the session is broken, not the guard.
4. Fetch the served `company-sections-*.js` chunk over HTTPS and grep it for
   `Ringing & voicemail`. *Control:* grep the same fetched file for `Emergency address`
   (must be present) and for a label that does not exist (must be absent).

## Build evidence (host 215, scratch output only)

```
npx vite build --mode unified --outDir <scratchpad>/dist-audit --emptyOutDir   → exit 0
```

The real `/home/mycountrymobile-web/dist` was not written to; `--outDir` pointed at the
session scratchpad throughout.

`assets/company-sections-YaffN9q4.js` contains the built array in full:

```
[{path:"phone-rules",label:"Phone rules"},{path:"greetings",label:"Greetings"},
{path:"voicemail",label:"Ringing & voicemail"},{path:"emergency-address",label:"Emergency address"},
{path:"holidays",label:"Holidays"},{path:"calling",label:"Calling"}, … 16 rows … ]
```

Controls on the built output: `Emergency address` (a label I know is in the menu) is found
in that chunk and four others; `Ringing & carrier pigeon` (invented) is found nowhere,
`grep` exit 1. Both labels therefore survive minification as real string literals, which is
what makes check 4 above a usable live test.

---

## Scope statement

I built nothing and changed no application source, patch or config. The only files I wrote
are this document and temporary artefacts under the session scratchpad. I created a
`node_modules` symlink inside my own worktree so the suite could run; that adds no tracked
file and touches nothing in the main checkout. 181 was never contacted.
