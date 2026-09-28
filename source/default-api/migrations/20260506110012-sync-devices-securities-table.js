"use strict";

const { syncModelByTable } = require("../scripts/migrations/syncModelByTable");

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  up: async () => {
    await syncModelByTable("devices_securities");
  },

  down: async () => {
    // Intentionally no-op: table sync migration is forward-only.
  },
};
