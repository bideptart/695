# caller-id-policy · the two caller-ID controls the switch never read (CA-B2 / CA-Q10)

**Status: TESTED (builder). Nothing in this package has been applied,
installed, copied, restarted or run on any live host. No call has been
placed. Deploy is not approved.**

Target: `/opt/fs-xml-api-1.2.5/dialplan_service.py` on **181**
(`ssh mcm-api-new`, 104.194.8.181).

## 0. The finding (CA-Q10)

The Company Calling Permissions screen
(`src/pages/admin-settings/company/company-calling-permissions.tsx`,
`buildPayload` ~196–222) saves two flags at
`company_calling_permissions.caller_id.{allow_office_or_group_number,
allow_hidden}` — screen labels "Allow office/group number as caller ID" and
"Allow hidden caller ID". **They have zero readers anywhere in the live
router, socket-api, esl-manager or the default-api dist.** The settings page
is their only reader and writer. A company that switched the second one off
believes users cannot present an office/group number they are not assigned;
until this deploys, they can.

Control that the pattern of "company calling permission → switch enforcement"
already exists and works: the three `transfers.*` flags in the same Mongo
section ARE read and enforced — `external_transfer_allowed` (line 4494 of the
21 Sep base; renumbers with every hop, matched by content not line number),
`dialled_call_external_transfer_allowed`, `international_transfer_allowed`,
enforced with `CALL_REJECTED` a few hundred lines later. This package puts
the caller-ID pair on the same footing, one order of magnitude lower risk:
**a presentation swap, never a call refusal.**

## 1. ORDER POSITION — rung 7, LAST of the router ladder

This is the **seventh** package in the deploy order on
`dialplan_service.py`, applied strictly after C4, C13, C14,
C10-group-mailbox, C12-caller-id-name and C12-room-operators (the six
packages `docs/DEPLOY-CHAINS-RC2-2026-09-21.md` §1/§1a already document, and
which **CA-D4 records as deployed live on 181, 23 Sep 2026 14:13:19 UTC**).

| # | Package | Entry point | md5 before | md5 produced |
|---|---|---|---|---|
| 0 | — | live on 181 | — | `17ebc9121fc1a6817864fb111f89fbb5` |
| **6** | **`switch/caller-id-policy`** (this package) | `patch_caller_id_policy.py --root <dir> --apply --accept-md5 17ebc912...` | `17ebc9121fc1a6817864fb111f89fbb5` | `a4a70acb3f78c45e77a3da9b6cf5ab63` |

Read read-only from 104.194.8.181 on 24 September 2026 (`md5sum`, `stat`,
`ps -eo pid,lstart,cmd`, all read-only — no write, restart or temp file left
on 181): md5 `17ebc9121fc1a6817864fb111f89fbb5`, size 345,992 bytes, mtime
2026-09-23 14:12:40 UTC. Running process pid **4052165**, started
2026-09-23 **14:13:18** UTC — 18 seconds AFTER the file, so the running
process serves these bytes. **Nothing has moved on 181 since the Stage 3
deploy CA-D4 records.** A byte-exact copy is checked in at
`live/dialplan_service.py`, md5 in `live/MD5SUMS`.

**Why last, not earlier:** this patch's only anchor is the block where
`site_caller_id_actions` and `c12_caller_id_name.caller_id_name_actions` are
called — a block `c12-caller-id-name` (hop 4) is what puts in the file at
all (its own `import c12_caller_id_name` is what this package's one
`REQUIRED_MARKERS` entry checks for). It has no structural dependency on C4,
C13, C14 or C10-group-mailbox — none of their edits touch this block — so it
is gated by content (the one marker) and by md5 (pinned to the rung-6
output), not by an invented dependency on packages it does not actually
need.

**No new `backend-patches/live-bytes-181/` dated snapshot was added for the
24 September read.** `run-switch-chain.sh` picks the *newest* dated copy as
its base for the whole ladder test; 181's current bytes are already the
hop-5 OUTPUT (Stage 3 is live), so pointing the base at them would turn
hops 1–5 into permanent no-ops in that test and silently stop exercising
them — the marker would already be present, "nothing to do" every time. The
existing `20260923T1330Z` (pre-Stage-3) copy stays the base, so hops 1–5
keep applying and rolling back for real, and — because that chain is
documented to land on exactly `17ebc9121fc1a6817864fb111f89fbb5` at hop 5
(`docs/DEPLOY-CHAINS-RC2-2026-09-21.md` §1a) — this package's own pin is
still exercised against its real predecessor state, organically, by the same
run. The 24 Sep 181 read is recorded here as prose evidence that 181 has not
moved, not as a new snapshot directory.

## 2. THE SWITCH — what changes, and where

Two edits in `patch_caller_id_policy.py`, applied to
`build_user_dialplan()`'s outbound leg (the same function that already reads
`site_caller_id_rule`/`display_number_caller_id`/the three transfer flags):

### Edit 1 — two new readers, an enforce switch, an emergency allowlist

`hidden_caller_id_allowed(db_name)` and
`office_or_group_caller_id_allowed(db_name)`, in the exact shape of
`external_transfer_allowed`/`international_transfer_allowed` a few lines
above them: read `company_calling_permissions.caller_id.allow_hidden` /
`.allow_office_or_group_number`, **fail-OPEN** (return `True`) when the key
is unset or the section cannot be read — the same direction every other
calling-rule read in this file already takes, documented in each
docstring.

`CALLER_ID_POLICY_ENFORCE`: report mode unless the env var is literally
`enforce` (case-insensitive), the same convention
`backend-patches/plans-billing/PlanEntitlementGuard.js`'s `PLAN_ENFORCE` uses
on the API side — *"REPORT MODE unless PLAN_ENFORCE=enforce: it writes one
log line per request it would have refused and lets the request through."*
Unset (the default on any host that has not added the variable) → report.

`EMERGENCY_DESTINATIONS` / `is_emergency_destination()`: **the router has no
emergency-routing branch of its own.** Grepping `dialplan_service.py` for
"emergency" or "911" finds nothing but a phone number that happens to
contain the digits — confirmed by reading the whole outbound leg
(`build_user_dialplan`, ~4560–5060) and the international-refusal path
(`is_international`/`international_refusal`, ~1596–1620); neither
special-cases a short emergency code. So this is a **standalone, conservative
destination allowlist** (`911`, `933`, `112`, `999`, `000`, `111`, `110`,
`108`, `100`), not a reuse of an existing path, added specifically so this
policy can never touch a call to one of those destinations. Tested with a
positive case (`911`, exempt) and a negative control one digit away
(`9111`, not exempt).

### Edit 2 — the decision, in `build_user_dialplan`

The location's caller-ID rule (`site_caller_id_rule`) is read **once**,
passed through the new `caller_id_policy_gate()`, and the (possibly
filtered) result is what both `site_caller_id_actions()` and the C12
caller-ID-name override now use — previously the rule was read twice,
independently, by two different consumers.

```python
site_rule, caller_id = caller_id_policy_gate(
    site_caller_id_rule(user.get("site_uuid"), company_uuid), caller_id,
    user.get("caller_id"), company_uuid, domain_to_dbname(domain),
    caller_ext, dest, domain)
site_actions, caller_id = site_caller_id_actions(site_rule, caller_id, company_uuid)
```

`caller_id_policy_gate` applies two independent checks (both can fire on the
same call):

**(a) hidden.** `site_rule["type"] == "BLANK"` is the *only* place in this
router that withholds a caller ID — `WITHHELD_CALLER_NAME` is referenced
exactly once in the whole file, inside `site_caller_id_actions`'s `BLANK`
branch (export `origination_privacy=hide_name:hide_number` +
`effective_caller_id_name=Anonymous`). If that would fire and
`hidden_caller_id_allowed()` is `False`: in enforce mode the `BLANK` rule is
**dropped** (`site_rule = None`). Dropping it, rather than forcing a specific
number, is deliberate: `site_caller_id_actions(None, caller_id, ...)` returns
the number **exactly as it was already resolved** before this rule ran —
the caller's own assigned DID when they have one (`user.get("caller_id")`,
read at the very top of `build_user_dialplan`), the company default
otherwise. That is precisely "not hidden," achieved by *not applying* the
one rule that hides it, using the router's own existing resolution rather
than a bespoke override.

**(b) office/group.** The resolved `caller_id` is a DID this company owns —
`company_owns_did(company_uuid, caller_id)`, the exact ownership test
`display_number`'s `R` rule and the campaign caller-ID override already use
— **and** it is not the caller's own assigned DID
(`own_did = user.get("caller_id")`, the same column
`build_user_dialplan` reads at its own top, before any fallback to
`get_caller_did()`). If both hold and `office_or_group_caller_id_allowed()`
is `False`: in enforce mode `caller_id` is set to `own_did`. **If the caller
has no `own_did` at all, this check is skipped, not forced** — there is
nothing personal to substitute, and forcing a number that does not exist
would be inventing behaviour rather than enforcing the stated policy.

**The rule found, stated plainly:** "own" = `users.caller_id` (a direct DB
column, the same one `build_user_dialplan` treats as the person's assigned
number before any company-default fallback). "Office/group" = any DID this
company owns per `did_numbers`/`company_owns_did` — **there is no separate
office/queue DID-ownership table in this schema**; company-wide ownership is
the only signal the router has, so a DID assigned to a colleague's desk, a
department, or a queue are all, indistinguishable from each other,
"office/group" by this test. That is a known coarseness, not a bug: the
Company Calling Permissions screen's own flag is company-wide too
("allow office/group number as caller ID"), not office/group-specific.

Report mode logs `"caller-id policy report mode: would have replaced ..."`
and changes nothing. **Neither refusal ever ends the call** — both are a
presentation swap; `CALL_REJECTED` counts before and after this patch are
asserted equal in `tests/test_patcher_contract.py`.

## 3. SAFETY

- `--check` (default) reads, reports, writes **nothing** anywhere under the
  target root.
- `--apply` writes the backup in the same operation as the change, before it.
- `--rollback` is two-phase, both md5-verified, with the same `--accept-md5`
  escape hatch as C4/C13/C14/C10 for a hop applied on a re-cut base.
- A foreign file, or one missing the `c12_caller_id_name` marker this patch
  stacks on, is refused with **exit 3**.
- Idempotent: a second `--apply` is a byte-identical no-op, no second backup.

## 4. WHAT WAS PROVEN, AND HOW

- **`tests/test_caller_id_policy.py`** — 35 checks, unit tests of the two
  readers (true / false / absent → fail-open / unreadable exception →
  fail-open) and the gate (own DID no-op, office DID allowed no-op, office
  DID refused in report — unchanged + logged, office DID refused in enforce
  — swapped, a number the company does not own at all — control, untouched,
  no own DID — control, skipped, hidden allowed no-op, hidden refused report
  — unchanged + logged, hidden refused enforce — dropped, MAIN/CUSTOM rules
  — control, never treated as hidden, emergency destination — both refusals
  suppressed, "9111" — control, NOT exempt). Functions are lifted with `ast`
  out of the file **this package's own patcher produces**, not retyped —
  `tools/lift.py`, the same technique `c14-switch-policy-parity/tools/lift.py`
  uses and for the same reason: the router opens a database and starts an
  HTTP server at import time, so nothing here can just `import
  dialplan_service`.
- **`tests/test_patcher_contract.py`** — 29 checks: `--check` writes
  nothing, `--apply` backs up then changes, idempotent, `--rollback`
  restores (and refuses a tampered backup before moving a byte), a foreign
  file and a missing-marker file both exit 3 (with an accepted-file
  control), the patched file compiles, the marker and the new function are
  present, the transfer guards and the C12 room-operators marker survive
  untouched, and the `CALL_REJECTED` count is unchanged.
- **`backend-patches/c10-voicemail-levels/exercise/run-switch-chain.sh`** —
  rung 7 added to the FULL LADDER: forward `c4 → c13 → c14 → c10 →
  c12name → c12room → cip`, all exit 0, `cip` md5
  `a4a70acb3f78c45e77a3da9b6cf5ab63`; then rolled back in **exact reverse**
  (`cip → c12room → c12name → c10 → c14 → c13 → c4`), landing back on the
  base md5 `69b9ca1d144406ed910f73a1755da0c0` byte-for-byte, no installed
  file left behind.
- **`scripts/prove-deploy-chains.sh` §5 / §5a** — the ladder-reaches-rung-7
  check, the full-ladder-compiles check and the exact-reverse-rollback check
  all pass; §5a's independent module-load-gate replica (real `import`, not
  just `py_compile`, siblings from `../fsx-live`) applies this package as
  its last step too and the gate still passes, with its own planted-NameError
  control still failing as it should.

## 5. THE HONEST LIMIT

**Report mode changes NOTHING until `CALLER_ID_POLICY_ENFORCE=enforce` is
set on the host running fs-xml-api.** Applying this patch on 181 — even with
`--apply` — does not, by itself, stop anyone from presenting a hidden or
office/group caller ID; it starts *logging* every case where it would have,
so a week of those log lines can be read before flipping the switch, exactly
the discipline `PlanEntitlementGuard.js` documents for its own flag. Both
readers are fail-open: a company that has never touched either checkbox, or
whose `company_calling_permissions` document cannot be read for any reason
(a Mongo hiccup, a missing collection), is **not** restricted by this patch —
today's behaviour, unchanged, exactly like the three transfer flags this
package is modelled on.

**"Office/group" is company-wide, not office- or queue-specific**, because
that is the only DID-ownership signal this router's schema has (§2 above).
If ownership needs to be scoped tighter (per-office, per-queue), that is a
data-model change, not a switch-side fix, and is out of scope here.

Nothing in this package has been applied to 181. Deploy needs the owner's
explicit yes, same as every other rung on this ladder, and — same as C4
through C12-room-operators — needs `systemctl restart fs-xml-api` once,
after the last hop, to take effect.
