# AUDIT — CA-B6 supervision/recording/transfer policy fields (24 Sep 2026)

**Auditor retest, independent of the builder.** Branch
`build/c1-guard-esl-recut-20260923-v2`, claim tip `fa67a9c1`. Fresh clone at
`/tmp/claude-0/.../scratchpad/audit-b6`, no working-tree state carried over
from the builder's own session. 181 = `ssh mcm-api-new` (104.194.8.181,
`reliablesite`) — read-only throughout (`cat`/`grep`/`ps`/`ls`/`pm2 list`
only; no write, no restart, no temp file left on that host).

**Cutoff: everything below was run or read this session, 24 Sep 2026.**
Nothing here is older than that; nothing is carried over from a prior audit.

## Overall verdict: REFUTED

The screen, the enforcement registry, the disabled-by-default rendering and
the 72 tests are all real and all pass — that part of the claim holds and is
itemised below. But the claim's own central justification for shipping five
unenforced fields — **"the safe default is already in force… there is no
separate 'turn the default on' step"** — is false when measured against the
live system, not assumed from the source tree. Nothing on 104.194.8.181,
across every service that could plausibly read these fields (the switch's
`dialplan_service.py`, `tenant-api`, `default-api`, `esl-manager`,
`socket-api`, `socket-presence-api`), contains any of the five field names.
The "safe default" exists in exactly one place today: a TypeScript constant
in the frontend bundle. A future consumer does not get `barge_announce =
'announce'` for free — it has to write that default itself, in its own
language, the same amount of work as writing any other new default. This is
item **(e)** below, and it is the reason the row does not move to CONFIRMED.

**Board disposition: CA-B6 returns to OPEN**, not CONFIRMED, with the
defect named. The screen, registry and tests are sound infrastructure and
should not be rebuilt — the fix is to correct the claim's wording (or, if
the owner wants it, to actually wire a hardcoded default into the one or two
places that will need it once a consumer exists) rather than to redo any of
the work verified as good below.

---

## (e) — decisive: do the five defaults resolve server-side? — REFUTED

**Claim under test:** "`resolveSupervisionField` answers `FIELD_DEFAULTS[key]`
… so the safe default (`barge_announce: 'announce'`) is already the answer a
future consumer would get *today* — there is no separate 'turn the default
on' step once Section 7's tone reader ships." (README, and the matching
comment in `src/lib/supervision-recording-policy.ts` lines 214–219.)

**What `resolveSupervisionField` actually is:** a pure TypeScript function in
the frontend source tree. It is bundled into the React app and runs in the
admin's browser to paint "which level decided" on the settings screen. It is
not called by, imported by, or reachable from any backend service. Calling
it "server-side" resolution is the error the claim makes.

**What the README names as the real, eventual reader** — `effective_policy_node`
in `dialplan_service.py` on 181 — is a **generic** function (confirmed by
reading it): it looks at `company_section`/`site_policy_section`/`user_node`
for whatever section name it is given and returns whichever level actually
stored something. It has **no built-in default of its own** — the field's
own caller supplies the default. Read from the live file
(`/opt/fs-xml-api-1.2.5/dialplan_service.py`, pid 1212020, started
2026-09-24 07:18:44 UTC — newer than the file's 07:18:13 mtime, so this is
the code actually running):

- `effective_policy_node(db_name, company_uuid, site_uuid, section, user_node=None)`
  — live at line 2107 (README says 1988; line numbers have drifted since the
  README was written, function behaviour is what was checked).
- `effective_recording_policy(...)` — live at line 3739 (README: 3451) —
  shows the pattern every section actually uses: `mode = _recording_mode(node)
  if node is not None else "off"`. The **default lives in this Python
  function**, hardcoded as `"off"`, independent of anything in the frontend
  repo. There is no shared "defaults" table between the two languages for
  `recording` — Section 7's future `barge_announce` reader would need to
  write its own equivalent line, e.g. `mode = ... if node is not None else
  "announce"`, exactly as much work as any other new default.

**Direct check — do any of the five new field names exist anywhere live on
181 today**, across every service that could plausibly be "the future
consumer":

```
ssh mcm-api-new "grep -rln 'barge_announce\|recording_on_conference\|external_transfer_scope\|recording_pause_allowed\|recording_direction' \
  /opt/fs-xml-api-1.2.5/ /var/www/prod/tenant-api/dist/ /var/www/prod/default-api/dist/ \
  /opt/esl-manager /var/www/prod/socket-api /var/www/prod/socket-presence-api"
→ (no output, exit 1 — zero hits across every one)
```

**Control, same host, same grep tool, proving the search itself works:**

```
grep -c 'company_recording_policy\|effective_recording_policy' dialplan_service.py  → 13
grep -rl 'MonitorController\|MCM_MONITOR_SNIPPET' /opt/esl-manager                  → 19 files (incl. lib/index.js, live)
```

The grep methodology finds real, known-live things in the same directories
with the same tool; it is not a wrong-path false negative. The zero for the
five field names is a real zero.

**Conclusion:** the fields' shapes, option lists and "which level decided"
machinery are genuinely wired into the C5 default/lock engine and will work
correctly *once a backend reader exists* — that part of the architecture is
sound. But "the safe default is already in force" is not true of the live
system today, and framing it that way understates the remaining work by
exactly the part that matters for CA-Q17 (the legal argument for
`barge_announce`'s default): until Section 7 writes a Python `else
"announce"` of its own, a company that has never touched this screen gets
**no default at all**, safe or otherwise — the value nobody stores is a
value nobody reads. **REFUTED.**

---

## (a) Automated gates — CONFIRMED, all exit 0

Run from the fresh clone, this session:

| Command | Result |
|---|---|
| `node tests/supervision-recording-policy-test.cjs` | `72 passed, 0 failed`, exit 0 |
| `npm run test:core` | `Core regression gate passed against freshly compiled source.`, exit 0 (includes the 72 above, re-bundled fresh into a scratch dir) |
| `npx tsc -b --force` | exit 0, no output |
| `npx vite build --mode unified` | exit 0, `✓ built in 50.47s` |
| `bash scripts/prove-deploy-chains.sh` | `checks passed: 771  checks failed: 0`, exit 0 (5 read-only claims not verifiable by movement — expected, no dist patch shipped by this lane) |

**The five "unaffected sibling suite" counts, re-run directly by me (not
copied from the README), each built fresh with esbuild the same way
`test-core-regressions.mjs` builds `supervision-recording-policy`:**

| Suite | Claimed | Measured | Exit |
|---|---|---|---|
| `settings-features-test.cjs` | 267/0 | **267 passed, 0 failed** | 0 |
| `effective-policy-test.cjs` | 235/0 | **235 passed, 0 failed** | 0 |
| `settings-resolver-test.cjs` | 64/0 | **64 passed, 0 failed** | 0 |
| `company-rule-flags-test.cjs` (`node --test`) | 23/0 | **23 passed, 0 failed** | 0 |
| `switch-resolver-parity-test.cjs` (cross-language, real `resolve_policy_node`) | 147/0 | **147 passed, 0 failed (113 rows, both languages)** | 0 |

All counts match exactly. **CONFIRMED.**

---

## (b) Driving the real functions directly, both directions, with controls — CONFIRMED

Independent harness (not the builder's `supervision-recording-policy-test.cjs`),
bundled with `esbuild` from the untouched `src/lib/supervision-recording-policy.ts`,
27 checks:

- Every one of the five fields, `status:'none'` (the shipped registry): the
  4 visible ones render `visible:true, editable:false` with a note
  containing the field's exact `FIELD_ENFORCEMENT[key].by` string;
  `recording_pause_allowed` (hidden) renders `visible:false`. All five save
  gates refuse with `{code:'not-enforced', field:<key>}`.
- The same five, flipped to a **synthetic** `status:'live'` object (the
  shipped registry file is never mutated): the 4 visible ones render
  `editable:true, note:''`; the hidden one still does not render
  (`hidden` wins over `status`, tested explicitly); all five save gates
  return `null` (allowed).
- **Control — invented field name:** `supervisionFieldRenderMode('totally_invented_field_xyz')`
  and the save-gate equivalent, called with no enforcement argument (so the
  function falls through to `FIELD_ENFORCEMENT['totally_invented_field_xyz']`,
  which is `undefined`) — both **throw** `TypeError: Cannot read properties
  of undefined (reading 'hidden')`. They do not silently return an editable
  or "live" result, which is what this control needed to rule out.
- **Control — the gate is not hardcoded to always refuse:** an explicit
  `{status:'live', by:'x'}` object passed to `supervisionFieldSaveGate` for
  a real field name genuinely returns `null`.

`27 passed, 0 failed`. **CONFIRMED.**

---

## (c) Rendering the real screen component — CONFIRMED

`company-supervision-policy.tsx` has no existing `*.test.tsx`. Followed the
pattern already established in this repo for a sibling company-settings
screen (`tests/closed-hours-controls.test.tsx`): `react-dom/server`
`renderToStaticMarkup`, a `QueryClient` pre-seeded with
`COMPANY_DEFAULTS_QUERY_KEY → {settings: {}}` (nothing stored — the "no
company override yet" case), no router needed. Vitest itself was also
installed per `tests/vitest/README.md`'s own recipe (beside the checkout,
linked into `node_modules`) to confirm the option was available, but the
SSR route above needed no jsdom and was used for the actual assertions.

**Disclosed scope note:** `CustomSelect` (this app's `react-select` wrapper)
throws under bare Node SSR without an Emotion cache provider this harness
does not set up — a library-integration detail of the test harness, nothing
to do with CA-B6. I substituted a same-props stub (`disabled`/`options`/
`value` preserved, native `<select>`/`<option>` markup) **for this render
check only**; it was never part of the application and was deleted after
use, along with every other scratch file this harness created
(`tests/auditor-*`, `tests/*.build.cjs` I generated). Nothing of mine is in
the diff being committed.

Assertions against the real component's rendered HTML, 11 checks, all pass:

- Non-trivial output rendered (sanity).
- Each of the 4 visible fields' honesty sentence is present, **quoting**
  `FIELD_ENFORCEMENT[key].by` live from the registry (not hand-typed):
  `barge_announce` → "esl-manager tone, Section 7"; `recording_direction` →
  "the switch recording policy"; `recording_on_conference` → same;
  `external_transfer_scope` → "the router's per-office resolution".
- 12 `disabled` attributes present (4 visible fields × select + 2 switches),
  with a control proving the counting regex matches a known literal.
- `recording_pause_allowed` does not appear anywhere in the markup.
  **Control:** `barge_announce` (a field that should appear) does.
- `barge_announce`'s rendered description carries, verbatim: "Silent-by-default
  is a legal choice in two-party-consent places" — the CA-Q17 argument, not
  just the toggle.

`11 passed, 0 failed`. **CONFIRMED.**

---

## (d) The claimed honest limit, measured — CONFIRMED (and precisely sized)

Traced from `src/lib/company-apply-push.ts` → `src/lib/company-defaults.ts`
→ `src/lib/company-settings-api.ts` → `src/services/api/routes.tsx:1098`
(`COMPANY_SETTINGS_SAVE`, `POST /api/tenant/user/company-settings/save`).
Found the live route on 181 by content grep (not by name-guessing a
service):

```
ssh mcm-api-new "grep -rl 'company-settings/save' /var/www/prod ..."
→ /var/www/prod/tenant-api/dist/controllers/CompanySettingsController.js  (live; pm2 id 15, pid 3436082, up 25h)
```

Read, on 181, read-only:

- **`CompanySettingsController.js`**, `save` handler — checks
  `isAdmin(user.roles)` (403 otherwise) and `isValidSectionName(section)`
  (400 otherwise). Nothing else.
- **`helpers/companySettingsSections.js`** —
  `SECTION_NAME_RE = /^[a-z][a-z0-9_]{1,63}$/`; `isValidSectionName` is just
  that regex; `isValidSectionSettings` only checks the value is a non-null
  object or array. No field-specific allowlist exists anywhere in this file.
- **`repositories/CompanySettingsRepository.js:265-268`** (`.save`) —
  re-validates the same two shape checks, then `JSON.stringify(settings)`
  straight into the `company_settings` table's JSON column. **No per-section
  schema, no allowlist of known section names, no check against
  `FIELD_ENFORCEMENT` or anything like it.**

**Freshness:** `CompanySettingsController.js` mtime 2026-09-17 07:57,
`companySettingsSections.js` mtime 2026-09-17 07:55,
`CompanySettingsRepository.js` mtime 2026-09-18 12:23 — process (pid
3436082) started 2026-09-23 08:50:30, i.e. after every file it runs.
Confirmed live, not stale.

**Conclusion:** any string matching `^[a-z][a-z0-9_]{1,63}$` is accepted as
a section name, with any object/array body, from an authenticated admin
session. A hand-built request —
`POST /api/tenant/user/company-settings/save {section:"barge_announce",
settings:{value:"silent", apply:true, locked:false}}` — **would be
persisted today**, exactly as the README claims. This is genuinely a
client-side-only gate; the size of the gap is "the entire section-name
space is free-form JSON with no field-level validation at all," which is
larger than "one field" but consistent with what the README says. **CONFIRMED.**

---

## (h) Where an integrator would find the client-only limit — defect, doc placement (per coordinator instruction)

Searched for anything at the API surface itself, not the package README:

- `/var/www/prod/tenant-api` on 181: no README, no swagger, no OpenAPI file
  anywhere under the service directory.
- This repo's `docs/`: three files mention
  `/api/tenant/user/company-settings/save` at all
  (`AUDIT-API-GUARD-TRUTH-2026-09-21.md`, `BUILD-SERVICE-HARDENING-2026-09-20.md`,
  `PERMISSION-ENFORCEMENT-STATUS-2026-09-21.md`) — all three are about
  **auth/permission** enforcement on the endpoint generically (who may call
  it), none mention that a stored section can be inert.

**The client-side-only limit is documented in exactly two places: the
package README (`backend-patches/default-api/ca-b6-supervision-policy/README.md`)
and the in-code comment above `supervisionFieldSaveGate` in
`src/lib/supervision-recording-policy.ts`.** Neither is reachable from the
live `CompanySettingsController.js`/`CompanySettingsRepository.js` (no
comment there references CA-B6, `FIELD_ENFORCEMENT`, or "some sections are
not honoured yet"), and there is no swagger/contract doc an outside
integrator building against this generic, schema-free endpoint would ever
see. **This is not a false claim** — the README never says otherwise — but
it is a real gap: fix by adding a one-line comment at the validation site in
`CompanySettingsRepository.js` (and/or a project-level API contract note),
not by changing behaviour.

---

## (f) Diff scope — CONFIRMED, with a footnote on the range

`git diff a915db8e..fa67a9c1 --stat` pulls in **other lanes' commits**
(CA-B3, CA-Q18, CA-Q22, CA-Q23, two deploy logs) because `a915db8e` is not
CA-B6's immediate ancestor on this shared branch — hence
`docs/DEPLOY-LOG-STAGE2-2026-09-23.md` appearing in that stat, which has
nothing to do with CA-B6. Isolating the four actual CA-B6 commits
(`62b11faa`, `046443f0`, `8266288d`, `fa67a9c1`, i.e. `418b56cd..fa67a9c1`):

```
backend-patches/default-api/ca-b6-supervision-policy/README.md | 263 +
docs/PROGRAM-BOARD.md                                          |   2 +-
scripts/test-core-regressions.mjs                               |  11 +
src/lib/company-policy-fields.ts                                |  10 +
src/lib/policy-instruction.ts                                    |  28 +   (existing per-PolicyField registry, extended)
src/lib/settings-features.ts                                     | 125 +-
src/lib/settings-lock.ts                                          |  40 +   (existing per-PolicyField registry, extended)
src/lib/supervision-recording-policy.ts                           | 364 +
src/pages/.../company-supervision-policy.tsx                      | 272 +
src/pages/.../page-phone-rules.tsx                                |   7 +-
tests/policy-instruction-test.cjs                                 |   4 +-
tests/supervision-recording-policy-test.cjs                       | 160 +
tests/supervision-recording-policy.build.cjs                      | 815 +
13 files changed, 2097 insertions(+), 4 deletions(-)
```

Entirely `src/`, `tests/`, `scripts/test-core-regressions.mjs`, the README
and a 2-line board diff. Nothing under `backend-patches/*/patch_*` or
`c1-guard-dist`. `policy-instruction.ts`/`settings-lock.ts` are pre-existing
per-`PolicyField` registries (confirmed by commit message and by their
small, additive diffs) getting five new entries, not new standalone
modules. **CONFIRMED.**

---

## (g) 181 untouched — CONFIRMED

Every command run against `mcm-api-new` this session was `cat`, `grep`,
`ps`, `ls`, or `pm2 list`; every redirection (`>`) targeted a local `/tmp`
file after the SSH command returned, never a remote path. No file written,
no service restarted, no temp file left on 104.194.8.181.

---

## Scope note — stay in your lane

I built nothing in the application. The only files I wrote were my own
scratch test harnesses (`/tmp/audit-b6-*`, and briefly `tests/auditor-*`
inside the throwaway clone, deleted before this commit) and the two files
listed below. `git status` in the audit clone is clean of anything but
those two before this commit.

## Files touched by this audit

- `docs/audits/AUDIT-CA-B6-SUPERVISION-POLICY-2026-09-24.md` (this file)
- `docs/PROGRAM-BOARD.md` (CA-B6 row, state → OPEN, reason recorded)
