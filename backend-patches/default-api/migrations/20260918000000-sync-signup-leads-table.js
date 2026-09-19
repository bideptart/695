"use strict";

const { syncModelByTable } = require("../scripts/migrations/syncModelByTable");

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async () => {
    await syncModelByTable("signup_leads");
  },

  down: async () => {
    // Intentionally no-op: table sync migration is forward-only, matching
    // every other migration in this directory (see e.g.
    // 20260902000000-sync-company-security-audit-log-table.js).
  },
};
