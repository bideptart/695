"use strict";

const { syncModelByTable } = require("../scripts/migrations/syncModelByTable");

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async () => {
    // Keeps local, toll_free, is_top_country, and display_order aligned with the model.
    await syncModelByTable("did_countries_package_cost");
  },

  down: async () => {
    // Intentionally no-op: table sync migration is forward-only.
  },
};
