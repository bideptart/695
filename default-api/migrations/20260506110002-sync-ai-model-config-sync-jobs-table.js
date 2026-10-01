"use strict";

const { syncModelByTable } = require("../scripts/migrations/syncModelByTable");

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async () => {
    await syncModelByTable("ai_model_config_sync_jobs");
  },

  down: async () => {
    // Intentionally no-op: table sync migration is forward-only.
  },
};
