"use strict";
/*MCM_SUPERVISION_POLICY_SAVE_GUARD_V1 -- CA-B6b, docs/PROGRAM-BOARD.md. tenant-api's
 * own copy of the registry that decides whether `company-settings/save` may
 * persist a section. A SEPARATE FILE from default-api's
 * services/supervisionPolicyDefaults.js, not a shared module: tenant-api and
 * default-api are two services with two dist trees under two different
 * install roots (/var/www/prod/tenant-api, /var/www/prod/default-api), so
 * there is no module path either can `require()` across.
 * tests/supervision-policy-defaults-mirror-test.cjs asserts this table is
 * IDENTICAL to default-api's REGISTRY (field-for-field) and to the frontend's
 * FIELD_ENFORCEMENT (src/lib/supervision-recording-policy.ts, the five CA-B6
 * fields) -- a divergence fails that test, not a customer's save.
 *
 * Only ENFORCEMENT is needed here: the save guard refuses a "none" field and
 * lets everything else through unchanged (see the README - a "live" field,
 * or any section name outside this table, saves exactly as it does today).
 */
const ENFORCEMENT_BY_FIELD = {
  barge_announce: "none",
  recording_direction: "none",
  recording_pause_allowed: "none",
  recording_on_conference: "none",
  external_transfer_scope: "none",
  /* CA-Q24 parity row - see default-api's registry. Not "none", so this
     table never refuses a `recording` save; included only so the mirror test
     has one row that must also agree with the live Python default. */
  recording: "live",
};

module.exports = { ENFORCEMENT_BY_FIELD };
