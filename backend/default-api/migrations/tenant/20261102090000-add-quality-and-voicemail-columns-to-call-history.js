"use strict";

/**
 * A new company's database must have the call_history columns the reports read.
 *
 * Tenant databases are created by running every file in migrations/tenant (see
 * services/TenantDatabaseService). Six call_history columns were added to the
 * existing tenants by hand and never made it into a migration, so every database
 * created since has been missing them, and the first Analytics or call-history
 * screen for that company fails with "Unknown column 'vm_target_extension' in
 * 'field list'":
 *
 *   mos, jitter_ms, packet_loss_pct, quality_percentage, rtp_packets  (call quality)
 *   vm_target_extension                                               (whose voicemail took the call)
 *
 * Additive and idempotent: a column that is already there is left alone, nothing
 * is dropped or rewritten, and the migration can run twice. (coaching_notes,
 * company_settings and company_settings_history are created by tenant-api the
 * first time they are used, so they need no migration.)
 */
const COLUMNS = [
  ["mos", "DECIMAL(3,2) NULL", "seen_at"],
  ["jitter_ms", "DECIMAL(8,2) NULL", null],
  ["packet_loss_pct", "DECIMAL(5,2) NULL", null],
  ["quality_percentage", "DECIMAL(5,2) NULL", null],
  ["rtp_packets", "INT UNSIGNED NULL", null],
  ["vm_target_extension", "VARCHAR(16) NULL", "is_voicemail"],
];

module.exports = {
  async up(queryInterface) {
    const have = await queryInterface.describeTable("call_history");
    for (const [name, def, after] of COLUMNS) {
      if (have[name]) continue;
      const position = after && have[after] ? ` AFTER \`${after}\`` : "";
      await queryInterface.sequelize.query(`ALTER TABLE \`call_history\` ADD COLUMN \`${name}\` ${def}${position}`);
      have[name] = true;
    }
  },

  async down() {
    /* Columns that reports read are never dropped by a rollback. */
  },
};
