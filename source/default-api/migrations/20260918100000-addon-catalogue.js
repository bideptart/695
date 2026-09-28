"use strict";

/* addon-catalogue: the add-on price list moves from a hard-coded TypeScript
 * array (src/helpers/AddonCatalogue.ts) into a real table, so a super-admin
 * screen can create, edit and retire an add-on without a code deploy - the
 * same gap the plan-status-default fix closed for plans, here for add-ons.
 *
 * `addon_key` is the stable slug the rest of the platform already keys on
 * (company_addons.addon_id, AddonCatalogue.ts's findAddon(id)) - kept as a
 * separate unique column from the row's own uuid so every existing caller
 * of findAddon()/quoteFor() keeps working unchanged once those functions
 * read this table instead of the array.
 *
 * `status` defaults to 'A': an add-on a super-admin just built is meant to
 * be sold, the same lesson the plan-status fix learned - see
 * 20260917090000-plan-status-default-active.js. Do not repeat that bug here
 * by defaulting to 'D'.
 *
 * Seeded, once, from the 10 rows the static array carries today (see
 * LEGACY_SEED_ADDON_CATALOGUE in AddonCatalogue.ts) so nothing already sold
 * disappears the moment this ships. Guarded to insert only when the table
 * is empty, so re-running this migration is safe.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    if (!tables.map(String).includes("addon_catalogue")) {
      await queryInterface.createTable("addon_catalogue", {
        id: { type: Sequelize.INTEGER, autoIncrement: true, allowNull: false, unique: true },
        uuid: { type: Sequelize.STRING(36), allowNull: false, primaryKey: true },
        addon_key: { type: Sequelize.STRING(40), allowNull: false },
        name: { type: Sequelize.STRING(120), allowNull: false },
        price: { type: Sequelize.DECIMAL(10, 4), allowNull: false, defaultValue: 0 },
        setup_fee: { type: Sequelize.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
        per: { type: Sequelize.ENUM("seat", "number", "brand", "device", "account", "GB"), allowNull: false, defaultValue: "seat" },
        max_qty: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        purchasable: { type: Sequelize.TINYINT, allowNull: false, defaultValue: 1 },
        reason: { type: Sequelize.STRING(255), allowNull: true },
        entitlement_key: { type: Sequelize.STRING(160), allowNull: true },
        grants: { type: Sequelize.JSON, allowNull: true },
        status: { type: Sequelize.ENUM("A", "D"), allowNull: false, defaultValue: "A" },
        sort_order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP") },
      });
      await queryInterface.addIndex("addon_catalogue", ["addon_key"], { name: "addon_catalogue_key", unique: true });
    }

    const [[{ existing }]] = await queryInterface.sequelize.query("SELECT COUNT(*) AS existing FROM addon_catalogue");
    if (Number(existing) > 0) return;

    const { v4: uuidv4 } = require("uuid");
    const now = new Date();
    /* Verbatim from LEGACY_SEED_ADDON_CATALOGUE - keep the two in step if
       either changes before this migration has run everywhere. */
    const seed = [
      { addon_key: "international", name: "International calling pool", price: 20, setup_fee: 0, per: "seat", max_qty: 500, purchasable: 1, reason: null, entitlement_key: null, grants: { intl_pool_minutes: 2000 } },
      { addon_key: "ai-copilot", name: "AI Copilot", price: 10, setup_fee: 0, per: "seat", max_qty: 500, purchasable: 1, reason: null, entitlement_key: "advance_call_management.access.TRANSCRIPTION", grants: null },
      { addon_key: "screen-capture", name: "Agent screen capture", price: 6, setup_fee: 0, per: "seat", max_qty: 500, purchasable: 1, reason: null, entitlement_key: null, grants: null },
      { addon_key: "spam-watch", name: "Spam and robocall watch", price: 15, setup_fee: 0, per: "number", max_qty: 200, purchasable: 1, reason: null, entitlement_key: null, grants: null },
      { addon_key: "compliance", name: "Messaging compliance pack", price: 10, setup_fee: 25, per: "brand", max_qty: 20, purchasable: 1, reason: null, entitlement_key: null, grants: null },
      { addon_key: "room-device", name: "Room and desk devices", price: 8, setup_fee: 0, per: "device", max_qty: 200, purchasable: 1, reason: null, entitlement_key: null, grants: null },
      { addon_key: "large-meeting", name: "Large meetings", price: 25, setup_fee: 0, per: "account", max_qty: 1, purchasable: 1, reason: null, entitlement_key: null, grants: null },
      { addon_key: "toll-free", name: "Toll-free number", price: 12, setup_fee: 0, per: "number", max_qty: 0, purchasable: 0, reason: "Bought on the Numbers page, where the number itself is chosen.", entitlement_key: null, grants: null },
      { addon_key: "extra-number", name: "Extra local number", price: 3, setup_fee: 0, per: "number", max_qty: 0, purchasable: 0, reason: "Bought on the Numbers page, where the number itself is chosen.", entitlement_key: null, grants: null },
      { addon_key: "storage", name: "Extra storage", price: 0.5, setup_fee: 0, per: "GB", max_qty: 0, purchasable: 0, reason: "Extra storage has its own purchase on Licences & resources.", entitlement_key: null, grants: null },
    ];
    await queryInterface.bulkInsert(
      "addon_catalogue",
      seed.map((row, i) => ({
        uuid: uuidv4(),
        addon_key: row.addon_key,
        name: row.name,
        price: row.price,
        setup_fee: row.setup_fee,
        per: row.per,
        max_qty: row.max_qty,
        purchasable: row.purchasable,
        reason: row.reason,
        entitlement_key: row.entitlement_key,
        grants: row.grants ? JSON.stringify(row.grants) : null,
        status: "A",
        sort_order: i,
        created_at: now,
        updated_at: now,
      })),
    );
  },
  async down(queryInterface) {
    await queryInterface.dropTable("addon_catalogue").catch(() => {});
  },
};
