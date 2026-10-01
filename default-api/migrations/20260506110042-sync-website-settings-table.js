"use strict";

const { syncModelByTable } = require("../scripts/migrations/syncModelByTable");

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async () => {
    // Keeps website_settings schema aligned with model (including google_details, azure_details, telnyx_details, hubspot_details, and zoho_details JSON columns).
    await syncModelByTable("website_settings");
  },

  down: async () => {
    // Intentionally no-op: table sync migration is forward-only.
  },
};
