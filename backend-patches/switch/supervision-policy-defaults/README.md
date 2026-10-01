# fs-xml-api — supervision policy defaults, rung 8 (CA-B6b)

**Status: TESTED. Not CONFIRMED, not DEPLOYED.** Nothing here has been
applied, installed, restarted or reloaded on any host. Evidence came from
**181** (`ssh mcm-api-new`, 104.194.8.181), read-only, on 24 September 2026.

## Why it exists

The audit (`docs/audits/AUDIT-CA-B6-SUPERVISION-POLICY-2026-09-24.md` item
(e)) found `effective_policy_node()` on the router is a **generic** resolver
with no built-in defaults of its own — every section that reads through it
writes its own fallback, e.g. `effective_recording_policy()` hardcodes
`mode = _recording_mode(node) if node is not None else "off"`
(`dialplan_service.py:3778`, also the named constant
`DEFAULT_RECORDING_MODE = "off"` at line 1684). None of the five CA-B6 field
names exist anywhere in the live router today (the audit's own grep found
zero, against a working control).

Section 7 (`barge_announce`, `recording_direction`, `recording_on_conference`)
and the e32 relay (`recording_pause_allowed`) will each need to read one of
these fields once they exist. Left alone, each would write its own `else
"announce"` — five more hardcoded fallbacks scattered across two lanes, the
exact pattern the audit found already happened once for `recording`. This
package adds ONE function, `supervision_policy(db_name, field)`, so both
future readers ask the same thing.

**NOT WIRED to any consumer.** No tone, no call-path behaviour change.
`test_supervision_policy_defaults.py`'s `test_not_wired_to_any_consumer`
asserts the function has exactly one occurrence in the patched file — its own
definition — until a future lane calls it.

## What is added

```python
SUPERVISION_POLICY_DEFAULTS = {
    "barge_announce": "announce",
    "recording_direction": "both",
    "recording_pause_allowed": True,
    "recording_on_conference": "continue",
    "external_transfer_scope": "company",
}

def supervision_policy(db_name, field):
    """Stored company value, or the safe default when nothing is stored or
    the read fails. Company-only - none of these five has an office section
    wired yet."""
```

Placed directly after `effective_policy_node()`, since it reads the same
`company_section()` helper that function does.

## Fail-SAFE, not fail-open — read this before wiring a consumer

Every other policy reader in this file that fails open on an unreadable
record (the transfer rules, `external_transfer_allowed` etc.) does so because
a wrongly-blocked call is the worse mistake for a transfer rule — the
customer notices immediately and calls support. **These five fields are
different.** Each one is a privacy or legal control: an unannounced
supervisor barge, a call recorded in the wrong direction, a recording that
keeps running when policy says stop. Nobody notices a *silent* failure of one
of these until a lawyer asks why a call was recorded, or wasn't. So
`supervision_policy()`'s `except` branch returns the field's **safe** default
(`default = SUPERVISION_POLICY_DEFAULTS.get(field)`), not `None` and not a
single fixed "safe-looking" constant — `test_a_read_failure_fails_SAFE_not_open`
proves every one of the five still answers its OWN safe value under a
simulated DB failure, not just a lucky one.

## Order

Rung 8, applied after rung 7 (`caller-id-policy`, CA-B2/CA-Q10) and requiring
`MCM_C14_SWITCH_POLICY_PARITY` to already be present (this patch's own edit
does not depend on C14's content, but rung 8 follows rung 7 the way every
rung here follows the one before it — see `scripts/prove-deploy-chains.sh`
and `backend-patches/c10-voicemail-levels/exercise/run-switch-chain.sh`,
both extended with this rung).

Pinned base: `a4a70acb3f78c45e77a3da9b6cf5ab63` — the live md5 read off 181
today, 24 Sep 2026, which is also exactly the byte CA-B2/caller-id-policy
(rung 7) produced.

```
python3 patch_switch_supervision_policy_defaults.py --root /opt/fs-xml-api-1.2.5            # read only
python3 patch_switch_supervision_policy_defaults.py --root /opt/fs-xml-api-1.2.5 --apply
python3 patch_switch_supervision_policy_defaults.py --root /opt/fs-xml-api-1.2.5 --rollback            # report
python3 patch_switch_supervision_policy_defaults.py --root /opt/fs-xml-api-1.2.5 --rollback --apply    # restore
```

`--check` is the default; `--apply` backs up before writing; `--rollback`
alone reports, `--rollback --apply` restores, md5-verified both directions,
with `--accept-md5` (repeatable) for a base re-cut after this package was
written (CA-Q13-safe).

## Switches

**None needed** — same reasoning as the default-api package. This adds a
function nothing calls; there is no behaviour to report or enforce a switch
around, because there is no behaviour yet.

## The honest limit

Exactly what the name says: the helper **exists**. Nothing on a call reads
it. Section 7's tone and the e32 relay still have to be built and wired —
this package is the "one thing to ask" they will ask it of, not the asking
itself.

## Tests

`python3 test_supervision_policy_defaults.py` — 8 tests, driving the REAL
function lifted out of the REAL patched router with `ast` (the same
technique `backend-patches/switch/c14-switch-policy-parity/tools/lift.py`
already uses — reused, not reinvented; `dialplan_service.py` opens a database
and starts an HTTP server at import time, so nothing here ever imports the
whole module): nothing stored returns the default, a stored value wins, a
node with rule flags but no `value` key yet is treated as nothing stored, a
read failure fails to each field's OWN safe value (not open, not a single
fixed fallback), no `db_name` is the same as nothing stored, an unknown field
name returns `None` rather than crashing, the function is unreached by
anything else in the file, and `recording`'s own resolution
(`DEFAULT_RECORDING_MODE`, `effective_recording_policy`'s fallback literal)
is verified byte-for-byte unchanged (CA-Q24).

`node tests/switch-resolver-parity-test.cjs` (repo root, extended by CA-B6b —
see its own header) proves the generic 3-level cascade (`resolve_policy_node`
vs `resolveSetting`) still agrees at the company level for each of the five
fields; `node tests/supervision-policy-defaults-mirror-test.cjs` proves this
package's `SUPERVISION_POLICY_DEFAULTS` (lifted, not retyped) matches the
frontend, default-api and tenant-api copies field-for-field, and that the
`recording` row matches the live literal.

## Why this helper fails SAFE while the transfer rules in the same file fail OPEN (added 24 Sep)

Availability is the right default for a *feature*: an unreadable transfer rule permits the transfer, because a missed call is the worse outcome. Disclosure is the right default for a *legal control*: an unreadable supervision policy yields `announce`, because an unannounced supervisor is the worse outcome. The two directions are opposite in one file on purpose; the next person to notice the inconsistency should not "fix" it toward consistency. The same sentence sits in the code comment beside `supervision_policy()`.

## Deploy disposition (orchestrator, 24 Sep)

Rung 8 is **applied to disk without restarting fs-xml-api** — it installs a helper nothing calls yet, and a call-path restart for dead code is a real cost for no present benefit. The file becomes `6266cfd1…` while the process keeps running `a4a70acb…` until a restart that earns itself (Section 7's tone or the recording consumer); recorded as "on disk, not loaded" with the md5-vs-process-start proof. The next router deploy's fresh read finds it.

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
