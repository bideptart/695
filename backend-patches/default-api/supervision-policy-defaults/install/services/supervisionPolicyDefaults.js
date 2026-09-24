"use strict";
/*MCM_SUPERVISION_POLICY_DEFAULTS_V1 -- CA-B6b, docs/PROGRAM-BOARD.md. The
 * registry every "default already applies" claim on this platform should
 * eventually point at, started here with the five CA-B6 fields plus ONE
 * pre-existing field (`recording`) registered as a read-only parity check
 * (CA-Q24) -- not a behaviour change. See this package's README.
 *
 * A ROW, not five special cases: {field, default, enforcement, since}.
 *   enforcement: "none"  nothing on a call reads this field yet (CA-B6 fields)
 *                "live"  something already does (recording, via
 *                        effective_recording_policy/dialplan_service.py)
 *   since        the date THIS ROW was declared in a registry, not
 *                necessarily when the behaviour started (recording's default
 *                has been "off" in dialplan_service.py since before this
 *                registry existed -- see the README's CA-Q24 section).
 *
 * The frontend twin is src/lib/supervision-recording-policy.ts
 * (FIELD_ENFORCEMENT/FIELD_DEFAULTS) -- five fields only, no `recording` row,
 * because the frontend screen has no reason to know about a field it never
 * renders. The tenant-api twin is
 * backend-patches/tenant-api/supervision-policy-save-guard/install/helpers/
 * supervisionPolicyEnforcement.js -- a separate file because tenant-api and
 * default-api are two services with two dist trees, so there is no module
 * path to share one copy across. tests/supervision-policy-defaults-mirror-test.cjs
 * proves all three (plus the switch's own copy, in Python) agree.
 */
const REGISTRY = [
  { field: "barge_announce", default: "announce", enforcement: "none", since: "2026-09-24" },
  { field: "recording_direction", default: "both", enforcement: "none", since: "2026-09-24" },
  { field: "recording_pause_allowed", default: true, enforcement: "none", since: "2026-09-24" },
  { field: "recording_on_conference", default: "continue", enforcement: "none", since: "2026-09-24" },
  { field: "external_transfer_scope", default: "company", enforcement: "none", since: "2026-09-24" },
  /* CA-Q24: documented here for the first time. The literal is
     dialplan_service.py:3778 `mode = _recording_mode(node) if node is not
     None else "off"` (also DEFAULT_RECORDING_MODE = "off" at line 1684) --
     read-only, asserted equal by this package's tests, never written to by
     anything here. Changing it is an owner decision, not a build one. */
  { field: "recording", default: "off", enforcement: "live", since: "2026-09-24" },
];

const DEFAULTS_BY_FIELD = {};
const ENFORCEMENT_BY_FIELD = {};
REGISTRY.forEach((row) => {
  DEFAULTS_BY_FIELD[row.field] = row.default;
  ENFORCEMENT_BY_FIELD[row.field] = row.enforcement;
});

/* Only these five get their value FILLED by resolveSetting() below when
   nothing is stored anywhere in the cascade. `recording` is deliberately
   excluded: it already has its own, unrelated resolution path
   (effective_recording_policy on the switch; nothing on default-api fills a
   default for it today) and CA-Q24 asks for a read-only parity ROW, not a
   behaviour change to a field that already works. */
const FILL_DEFAULT_FIELDS = new Set([
  "barge_announce",
  "recording_direction",
  "recording_pause_allowed",
  "recording_on_conference",
  "external_transfer_scope",
]);

module.exports = { REGISTRY, DEFAULTS_BY_FIELD, ENFORCEMENT_BY_FIELD, FILL_DEFAULT_FIELDS };
