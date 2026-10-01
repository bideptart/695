# default-api — supervision policy defaults (CA-B6b)

**Status: TESTED. Not CONFIRMED, not DEPLOYED.** Nothing here has been
applied, installed, restarted or reloaded on any host. Evidence came from
**181** (`ssh mcm-api-new`, 104.194.8.181), read-only, on 24 September 2026.

## Why it exists

`docs/audits/AUDIT-CA-B6-SUPERVISION-POLICY-2026-09-24.md` item (e) REFUTED
CA-B6's claim that "the safe default is already in force" for the five
supervision/recording/transfer policy fields (`barge_announce`,
`recording_direction`, `recording_pause_allowed`, `recording_on_conference`,
`external_transfer_scope`). The audit measured it against the live system and
found `resolveSupervisionField`/`FIELD_DEFAULTS` is frontend-only TypeScript,
never read by any backend, and that `resolveSetting()` on default-api — the
function `CompanyApplyScopeController` and the "which level decided" chooser
both call — answered `value: null` for every one of the five fields when
nothing was stored, not their safe default.

This package closes that gap **without changing what any existing caller
sees for any existing field**: it adds a registry and one small edit so
`resolveSetting()` fills a field's registry default only when (a) the whole
cascade found nothing and (b) the field is one of the five CA-B6 fields.

## What is in here

| Path | What it is |
|---|---|
| `install/services/supervisionPolicyDefaults.js` | the registry the patcher installs — a row per field (`{field, default, enforcement, since}`) |
| `patch_supervision_policy_defaults.py` | the dist patcher |
| `tests/fixtures/pristine/services/settingsResolver.js` | the live file, byte-identical to 181 today (md5 `ae4ada5ea8782f2efefa68b237213a06`, confirmed by `diff` against a fresh `ssh mcm-api-new cat` this session) |
| `tests/supervision-policy-defaults.test.cjs` | drives the REAL patched file, both before and after |

## The registry, not five special cases

```js
REGISTRY = [
  { field: "barge_announce",           default: "announce", enforcement: "none", since: "2026-09-24" },
  { field: "recording_direction",      default: "both",     enforcement: "none", since: "2026-09-24" },
  { field: "recording_pause_allowed",  default: true,       enforcement: "none", since: "2026-09-24" },
  { field: "recording_on_conference",  default: "continue", enforcement: "none", since: "2026-09-24" },
  { field: "external_transfer_scope",  default: "company",  enforcement: "none", since: "2026-09-24" },
  { field: "recording",                default: "off",      enforcement: "live", since: "2026-09-24" },
]
```

**CA-Q24, the sixth row.** The audit found that every existing policy default
on this platform lives at its call site, unnamed anywhere: `recording`'s
default is the literal `"off"` at `dialplan_service.py:3778`
(`mode = _recording_mode(node) if node is not None else "off"`, also the
named constant `DEFAULT_RECORDING_MODE = "off"` at line 1684). This row
**documents that default for the first time**, in a registry, as a read-only
parity fact — it is asserted equal to the live literal by
`tests/supervision-policy-defaults-mirror-test.cjs`, never written to, and
**never fills a value**: `FILL_DEFAULT_FIELDS` (see below) deliberately
excludes `recording`, so `effective_recording_policy()` on the switch and
`resolveSetting()` here both behave byte-for-byte as they do today for this
field. Changing what `recording` defaults to is an owner decision, not a
build one — this package only writes down what already runs.

## The edit

`resolveSetting()`'s tail, right before it builds its return value:

```js
if (value === undefined && source === "default" && FILL_DEFAULT_FIELDS.has(key)) {
    value = DEFAULTS_BY_FIELD[key];
}
```

`source` stays `"default"` — nobody chose the value, the registry did.
`FILL_DEFAULT_FIELDS` names only the five CA-B6 fields, so every other
key's behaviour, `recording` included, is unchanged. No office level: none
of the five fields has an office section wired anywhere (see the frontend's
own comment in `src/lib/supervision-recording-policy.ts`), so this only
ever fills from the company level's absence, matching the shape the five
fields are actually read at today.

## Order

`dist/services/settingsResolver.js` must already be installed (by
`backend-patches/default-api/c5-settings-resolver/patch_c5_settings_resolver.py`)
— confirmed live on 181 today, md5 `ae4ada5ea8782f2efefa68b237213a06`.

```
python3 patch_supervision_policy_defaults.py /var/www/prod/default-api/dist            # read only
python3 patch_supervision_policy_defaults.py /var/www/prod/default-api/dist --apply
python3 patch_supervision_policy_defaults.py /var/www/prod/default-api/dist --rollback            # report
python3 patch_supervision_policy_defaults.py /var/www/prod/default-api/dist --rollback --apply    # restore
```

`--check` is the default. `--apply` writes a backup in the same step, before
the change. `--rollback` (no `--apply`) reports what it would restore and
writes nothing; `--rollback --apply` restores from the newest backup,
md5-verified against the pinned pre-image first (CA-Q13: if a foreign edit
landed on the live file after `--apply`, the rollback refuses rather than
overwriting it, and names `--accept-md5 <live md5>` as the deliberate
override).

## Switches

**None needed.** This is a pure read-path fill: nothing is refused, nothing
changes for a stored value (a stored value always wins, exactly as before),
and the five fields still resolve to `enforcement: "none"` in the frontend's
own registry, so the screen still shows every one of them disabled with
"Not yet enforced". The default now *exists* server-side, in the place a
future consumer already reads — that is what CA-B6 claimed and lacked, and
is all this package does. A report/enforce switch would only make sense for
a change that could be wrong; filling `null` with the field's own documented
safe default, only when nothing else answered, has no wrong direction to
report against.

## The honest limit

**No consumer acts on the filled value yet.** `CompanyApplyScopeController`'s
own `FEATURE_LEVELS` table does not include any of the five fields (they are
not eligible for a company-wide "apply to everyone" push), and nothing on
this platform's default-api calls `resolveSetting({key: 'barge_announce', ...})`
today outside this package's own tests. The fix here is exactly what CA-B6b
was scoped to: the default now exists in the one place `resolveSetting()`
would answer it from, so the day Section 7 or the e32 relay writes their own
`resolveSetting`/`supervision_policy` call, they get the safe default with no
separate migration — not that anything reads it today.

## Tests

`node tests/supervision-policy-defaults.test.cjs` — 16 checks: a CONTROL
proving the pristine (unpatched) resolver answers `null`/`"default"` for an
unstored CA-B6 field (the exact gap the audit found), all five fields filling
their own default, a stored value still winning, a valueless lock's
"person's own value stands and is frozen" semantics unchanged, `recording`
left untouched, a pre-existing field's (`transcription`) lock/apply semantics
unchanged, idempotent re-apply, and a byte-exact rollback.

`node tests/supervision-policy-defaults-mirror-test.cjs` (repo-level, ties
all three-plus-one language copies together — see its own header).

## What CA-B6b changes, in one sentence (24 Sep)

CA-B6 claimed the safe defaults existed server-side and they did not; CA-B6b makes that claim true — `resolveSetting()` returns them when nothing is stored — without yet making it useful, because no consumer reads the values. Deploy order with the tenant-api save guard: default-api first (defaults resolve before anything is refused), tenant-api second; the two are independent (no cross-service call; reads go through default-api, saves through tenant-api), each ONE reload on its own yes.

## Each default chosen on its own, not under a blanket label (24 Sep)

**Fail-safe means the direction that protects the person the control exists for.** Safety is not one axis ("more complete record" vs "more permissive"); it depends on whose interest the control serves. Four of these serve the person being monitored or recorded; `recording_pause_allowed` serves the customer whose card number would otherwise be captured. Ask *for whom*, and the direction stops being ambiguous. Decided per field:

| field | default | the harm on each side, and which is worse |
|---|---|---|
| `barge_announce` | `announce` | silent: a participant is monitored without knowing (legal exposure, unrecoverable) · announce: a supervisor is heard joining (a nuisance). Announce. |
| `recording_direction` | `both` | one direction: half a conversation is missing from an audited record (unrecoverable) · both: more storage. Both. |
| `recording_pause_allowed` | `true` | **the exception that needs its own reason:** this control exists for the *customer's* card and personal data — pause is the mechanism that keeps a card number out of the recording (PCI). Denied pause: card data captured into a recording, a customer harm that cannot be undone. Allowed pause: a gap in the recording — but never an *unaudited* gap: CA-B1's contract makes the reason a required field and writes the audit row before the recording may resume, so the gap is documented in the audit trail. The worse outcome is the captured card number; the default is `true`. The completeness of the recording is protected by the audit row, not by refusing the pause. **DEPENDENCY: this default is defensible only while `docs/INCALL-AUDIT-CONTRACT-2026-09-24.md` §2–§3 keep `reason_code` REQUIRED on pause and write the row before resume; make the reason optional and this default must become `false`.** |
| `recording_on_conference` | `continue` | restart/stop: the promotion moment — often where a third party joins — is missing from the record · continue: the new participant must hear the notice (Section 7 replays it). Continue. |
| `external_transfer_scope` | `company` | office: narrower than what the customer configured company-wide today, silently changing behaviour · company: what is enforced today. Company. |

The registry module should carry these reasons beside each entry (a `why` string per field); until it does, this table is the record and its absence from the code is a tracked doc-placement item.
