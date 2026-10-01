# CA-B6 — call supervision policy fields (CA-Q17 policy half)

**Status: TESTED. Not CONFIRMED, not DEPLOYED, and nothing here is enforced.**
This package has no dist patcher — there is nothing server-side pinned or
applied by it. 181 was read only, via `ssh mcm-api-new` (104.194.8.181), on
23-24 September 2026, to confirm exactly where a future consumer would read
these five fields; nothing on 181 was written to, and nothing needs to be
rolled back.

## Why it exists

CA-Q17 (board row, P1, LIVE): monitor/whisper/barge/takeover are shipped and
silent — no participant on a supervised call is told anything, which is a
live exposure in two-party-consent jurisdictions. Section 7 owns the switch
tone; this is the policy half — `barge_announce`, in the CONFIRMED C5
default/lock engine, so it resolves company → office the same way every
other governed field on this platform does, with the same "which level
decided" answer.

Four more fields travel with it because they are the same shape of problem —
a recording or transfer decision that today is either not configurable at all
or configurable in exactly one place with no override — and the C5 engine
that makes `barge_announce` honest is the same engine that makes all five
honest.

## The hard rule this package exists to satisfy: no more CA-Q10s

CA-Q10 was a setting that was stored, resolved, and shown on a settings
screen while nothing on the call path ever read it — a control that lied to
the customer about what it did. Five new fields built the same way would be
the same defect five times over. So every field here carries an
**ENFORCEMENT** status, and the screen and the save path both ask it before
treating a field as real:

| Field | Default | Enforcement | Honoured by (once `status: 'live'`) |
|---|---|---|---|
| `barge_announce` | `announce` | `none` | esl-manager tone, Section 7 |
| `recording_direction` | `both` | `none` | the switch recording policy |
| `recording_pause_allowed` | `true` | `none`, **hidden** | socket-api e32 relay read |
| `recording_on_conference` | `continue` | `none` | the switch recording policy |
| `external_transfer_scope` | `company` | `none` | the router's per-office resolution |

The registry is `FIELD_ENFORCEMENT` in `src/lib/supervision-recording-policy.ts`.
Flipping one row's `status` from `'none'` to `'live'` is meant to be a
one-line change, made by the lane that ships that field's consumer — nothing
else in that module or in the screen that renders it needs to change, and
`tests/supervision-recording-policy-test.cjs` proves both directions: a
`'none'` field renders disabled and its save is refused; a `'live'` field
(tested with a synthetic registry entry, not by mutating the shipped one)
renders enabled and its save is allowed.

### What "disabled" and "refused" actually mean today

* **Screen** (`src/pages/admin-settings/company/company-supervision-policy.tsx`,
  under Company › Phone rules): every visible field renders as a disabled
  select plus two disabled switches ("Give this to everyone" / "Lock it"),
  with the sentence *"Not yet enforced — will be honoured by \<consumer\> when
  it ships."* directly under it. `recording_pause_allowed` is not rendered at
  all, not even disabled — see below.
* **Save gate** (`supervisionFieldSaveGate` / `supervisionSaveGateForFields`):
  a pure function that refuses a `'none'` field with
  `{code: 'not-enforced', field}`, the exact shape a server-side version of
  the same check would send. **This is a client gate.** Nothing on 181
  validates it today — a request built by hand against the settings-save
  endpoint, bypassing this screen, can still persist a value for a `'none'`
  field. Closing that needs a default-api change shaped like
  `CompanyPolicyLock` (which already refuses a write against a *locked*
  field) and is out of scope for a 181-read-only lane. It is the same honest
  limit `company-defaults.ts` and every other company screen in this
  programme already lives with: the browser can refuse, the server has not
  been asked to yet.
* **Resolution is independent of enforcement.** `resolveSupervisionField`
  answers `FIELD_DEFAULTS[key]` the moment nothing has been stored at any
  level, whatever the field's enforcement status is. So the safe default
  (`barge_announce: 'announce'`) is already the answer a future consumer
  would get *today* — there is no separate "turn the default on" step once
  Section 7's tone reader ships.

### Why `recording_pause_allowed` is hidden, not merely disabled

The other four fields describe a real, existing capability that nothing
reads yet. `recording_pause_allowed` is different: **there is no pause
control on a live call at all** for this platform to govern. Showing a
disabled switch for a capability that does not exist would itself be
misleading — an admin reading "not yet enforced" would reasonably assume the
feature exists and merely isn't wired up, when in fact nothing to wire up
has been built. So it stays registry-only: the field, its default and its
resolution all exist (so a future record-control relay has something to
read), and the screen shows nothing.

## The five fields

1. **`barge_announce`** — `'announce' | 'silent'`, default `'announce'`. The
   argument, not just the toggle: a platform that permits silent supervisor
   barge by default makes a legal choice on its customers' behalf in
   two-party-consent jurisdictions. The default here is the one that keeps
   the platform out of that choice; a customer may pick `'silent'` knowingly,
   once the field is live and a call actually honours it.
2. **`recording_direction`** — `'both' | 'inbound' | 'outbound'`, default
   `'both'`.
3. **`recording_pause_allowed`** — boolean, default `true`. Read by the
   record-control contract (`docs/INCALL-AUDIT-CONTRACT-2026-09-24.md`): when
   `false`, socket-api's relay should refuse `record-control pause` with
   `code: "policy"`. **Follow-up hook for e32** — see below. Registry-only;
   not rendered (see above).
4. **`recording_on_conference`** — `'continue' | 'restart' | 'stop'`, default
   `'continue'`.
5. **`external_transfer_scope`** — `'company' | 'office'`, default
   `'company'`. When `'office'`, the existing `transfers.allow_external`
   company rule (enforced today at `dialplan_service.py:4629`, sourced from
   `dialplan_service.py:4206`) should be resolved per office instead of
   company-wide. **Follow-up hook for the router** — see below.

## The exact key path a future reader asks for

`effective_recording_policy()` on 181 (`dialplan_service.py:3451`) resolves
the company/office/user tiers of the `"recording"` section through
`effective_policy_node(db_name, company_uuid, site_uuid, section, user_node)`
(`dialplan_service.py:1988`) — a GENERIC function, keyed only by a section
name string, and already used identically for `"recording"`,
`"display_number"` and `"operational_hours"`. So the key path each of these
five fields would be read at, the moment a caller asks for it, is:

```
settings.barge_announce.value
settings.recording_direction.value
settings.recording_pause_allowed.value
settings.recording_on_conference.value
settings.external_transfer_scope.value
```

— exactly mirroring `settings.recording` today. Nothing new has to be
invented on the switch side to make these readable; only a caller that asks
`effective_policy_node(db_name, company_uuid, site_uuid, "<key>", user_node)`,
the same way `effective_recording_policy` already does for `"recording"`.

The company/office/person node itself (before `.value` is read out) carries
`apply` / `locked` / `override`, written by `writeSupervisionField` in
`src/lib/supervision-recording-policy.ts` and read by `readRuleFlags` in
`src/lib/company-rule-flags.ts` — the same shape as every other governed
field, so no new reader has to be written for the lock half either.

## Follow-up hook 1 — socket-api e32, `recording_pause_allowed`

**Not built here. c1-guard-dist and the router patchers' rollback code were
explicitly out of scope for this lane, and the record-control relay lives in
c1-guard-dist.** The exact edit spec, for whoever ships e32 or the next relay
edit:

* Read `settings.recording_pause_allowed.value` off the company record (and,
  once it exists, the office record) for the call's company, the same way the
  relay would read `settings.recording` for the record/pause decision it
  already makes.
* When the resolved value is `false`, refuse an incoming `record-control
  pause` command with the contract's existing refusal shape,
  `code: "policy"` (`docs/INCALL-AUDIT-CONTRACT-2026-09-24.md` §3a already
  defines a `code:"policy"` refusal for a different policy check on the same
  relay — this is the same shape, a second reason to hit it).
* Ship behind `AUDIT_WRITE_FAILCLOSED`-style report-first behaviour if the
  relay's own convention calls for it (report a would-have-refused line
  first, enforce once proven quiet) — CA-B1/CA-B3 are the reference
  implementation of that pattern on this exact relay.
* Flip `recording_pause_allowed`'s row in `FIELD_ENFORCEMENT` to
  `{status: 'live', by: 'socket-api e32 relay read'}` and remove its
  `hidden: true`, in the SAME change that ships the relay read. Add it to
  `SUPERVISION_VISIBLE_FIELD_KEYS` (automatic — it is derived from
  `FIELD_ENFORCEMENT[key].hidden`) and to `FIELD_META` in
  `company-supervision-policy.tsx` with a real label and description.

## Follow-up hook 2 — the router, `external_transfer_scope`

**Not built here, spec only** (`EXTERNAL_TRANSFER_SCOPE_ROUTER_SPEC` in
`src/lib/supervision-recording-policy.ts` carries this same text so it is
checkable, not just written down):

* `external_transfer_allowed(db_name)` (`dialplan_service.py:4206`) takes only
  `db_name` and reads `company_section(db_name,
  "company_calling_permissions").transfers.allow_external` — company-wide,
  with no site/office parameter at all. Its one live call site is
  `build_user_dialplan` (`dialplan_service.py:4629`), which already has
  `resolved_site` / `site_uuid` in scope for other reasons (see
  `effective_recording_policy`'s own site resolution a few hundred lines
  away in the same file).
* Making `'office'` real needs:
  1. `external_transfer_allowed(db_name, site_uuid=None)` — read
     `effective_policy_node(..., "external_transfer_scope", ...)` first; when
     it resolves to `'office'`, read `allow_external` from a **new**
     `site_policy_sections` row (`company_calling_permissions` is not one of
     the deployed `OFFICE_POLICY_SECTIONS` today — adding it is itself server
     work, though not a migration: the table already exists and takes any
     section name). When `'company'` (the default, and today's only real
     answer), behaviour is byte-for-byte what runs today.
  2. The one call site passes `resolved_site` through.
  3. `dialled_call_external_transfer_allowed` (`dialplan_service.py:4262`) is
     a sibling with the identical shape and would need the same change if
     office scoping is meant to cover a dialled-and-forwarded call too — this
     brief covers `allow_external` only, so that sibling is named and left
     alone.
* Left as a spec rather than a dist patch because 181 is read-only for this
  lane, `external_transfer_scope` ships `enforcement: 'none'`, and this is a
  change to a fail-open security control on the live transfer path that
  deserves the VoIP engineer's own review and a real call to exercise it
  against — not a patch written without either.

## What is report-first, and the honest limit

Nothing here refuses a call. The only piece of this package that would ever
refuse anything is the relay hook in Follow-up 1 (`record-control pause` with
`code: "policy"`), and that is explicitly a follow-up, not built. Everything
else — the switch reading `barge_announce`, `recording_direction` or
`recording_on_conference`, and the router resolving
`external_transfer_scope: 'office'` — is a READ that changes what a call
sounds like or where it is permitted to go, not a refusal, and none of those
reads exist yet either.

**The fields resolve and persist. Nothing acts on them until the four
consumers named in the ENFORCEMENT table land.** That is the whole point of
the enforcement gate above: a company can turn every switch on this screen to
its most cautious setting today and nothing on a live call will be different,
and the screen says so in as many words rather than implying otherwise.

## Where the code is

| Path | What it is |
|---|---|
| `src/lib/company-policy-fields.ts` | the five keys added to `POLICY_FIELDS` |
| `src/lib/settings-features.ts` | the five feature rows added to `SETTING_FEATURES`, and the `featureTableDrift` fix that lets a company-only field (no person home) pass the drift check |
| `src/lib/supervision-recording-policy.ts` | the ENFORCEMENT registry, defaults, option lists, resolve/read/write helpers, the render-mode and save-gate functions, and the router spec text |
| `src/pages/admin-settings/company/company-supervision-policy.tsx` | the screen, mounted under Company › Phone rules |
| `tests/supervision-recording-policy-test.cjs` | 72 tests: enforcement honesty, both render-mode directions, both save-gate directions, read/write round-trips, resolution-with-default, the router spec's own content |

## Tests and their controls

`tests/supervision-recording-policy-test.cjs` — **72 passed, 0 failed**, wired
into `npm run test:core` (see `scripts/test-core-regressions.mjs`).

| Property | The case | The control beside it |
|---|---|---|
| honest registry | every field ships `status: 'none'` today | — |
| hidden | exactly `recording_pause_allowed` is hidden | the other four are in `SUPERVISION_VISIBLE_FIELD_KEYS` |
| render mode | a `'none'` field is visible but not editable, with the exact sentence | a synthetic `'live'` entry renders editable with no note — **both directions tested from the same function** |
| render mode | hidden wins over status | a synthetic `hidden:true, status:'live'` entry is still not visible |
| save gate | every field refuses today, `{code:'not-enforced', field}` | a synthetic `'live'` entry is not refused — **both directions** |
| save gate | a multi-field save is refused whole, at the first unenforced field | an empty save list refuses nothing |
| read/write | writing sets value + apply/locked/override together | a sibling key on the settings blob, and an unrelated key on the same field's node, both survive untouched |
| resolution | nothing stored resolves to the shipped default, source `'default'` | a stored company value overrides the default, source `'company'` |
| resolution | `barge_announce`'s default is the announcing option | — |
| spec | the router spec names the function and line it would change | — |

Also unaffected, re-run against the changed `settings-features.ts` and
`company-policy-fields.ts`: `settings-features-test.cjs` (267/0),
`effective-policy-test.cjs` (235/0), `settings-resolver-test.cjs` (64/0),
`company-rule-flags-test.cjs` (23/0, via `node --test`),
`switch-resolver-parity-test.cjs` (147/0, cross-language against the real
Python `resolve_policy_node`). None of these five is exercised by any of
those four suites' own fixtures — they pass unchanged because nothing about
the existing eight/nine governed fields' behaviour moved.

`scripts/prove-deploy-chains.sh` was re-run after these changes: unaffected
(no dist patch here to chain), still exits 0 with its existing rung count.
No new hop was added to it, because no server-side patch exists to chain — a
hop for a patch that was not shipped would itself be a false claim of the
kind this whole package exists to prevent.
