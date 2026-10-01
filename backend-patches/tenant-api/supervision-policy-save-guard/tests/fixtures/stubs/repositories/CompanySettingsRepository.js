"use strict";
/* Stub of the real repository - just enough to prove the CONTROLLER's guard
   fires (or does not) before this is ever reached. SAVE_CALLS records every
   call so a test can assert the repository was, or was not, reached. */
class CompanySettingsError extends Error {
  constructor(message, status, current, detail) {
    super(message);
    this.status = status;
    this.current = current;
    this.detail = detail;
    this.name = "CompanySettingsError";
  }
}
const SAVE_CALLS = [];
const CompanySettingsRepository = {
  list: async () => [],
  get: async () => null,
  save: async (tenantDbName, section, settings, actor, expectedVersion) => {
    SAVE_CALLS.push({ tenantDbName, section, settings, actor, expectedVersion });
    return { section, settings, version: 1, updated_at: "2026-09-24T00:00:00.000Z" };
  },
  history: async () => [],
  effective: async () => ({ source: "none", settings: {}, greetings: {} }),
};
module.exports = { CompanySettingsRepository, CompanySettingsError, SAVE_CALLS };
