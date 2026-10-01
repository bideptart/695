"use strict";
/* Only used by CompanySettingsController.policy(), not .save() - stubbed
   minimally so the require at module load succeeds. */
module.exports = {
  RULE_FIELDS: [],
  readRuleFlags: () => ({ apply: false, locked: false, isLegacy: false }),
};
