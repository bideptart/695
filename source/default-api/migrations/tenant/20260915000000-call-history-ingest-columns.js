"use strict";

/**
 * call_history: the columns the CDR ingest writes that the base migration never had.
 *
 * Since September the ingest (/opt/cdr-ingest.py) writes the voicemail mailbox
 * owner and the call-quality figures the switch measures. Those columns were
 * added to the existing tenant databases by hand and never made it into this
 * migration set, so every tenant created since 12 Sep 2026 was born without them.
 * Its first call then failed the insert ("Unknown column 'vm_target_extension'")
 * and, because one bad file aborts the run, stalled call history for EVERY
 * tenant until somebody noticed (11 databases, 15 Sep 2026).
 *
 * Additive and nullable; safe to run on a database that already has some of
 * them. The ingest also adds them itself now (ensure_call_history_columns), so
 * this is the belt to that brace: a new tenant is right from the first minute.
 */
const COLUMNS = {
  vm_target_extension: "VARCHAR(16) NULL",
  mos: "DECIMAL(3,2) NULL",
  quality_percentage: "DECIMAL(5,2) NULL",
  jitter_ms: "DECIMAL(8,2) NULL",
  packet_loss_pct: "DECIMAL(5,2) NULL",
  rtp_packets: "INT UNSIGNED NULL",
};

module.exports = {
  up: async (queryInterface) => {
    let table;
    try {
      table = await queryInterface.describeTable("call_history");
    } catch (error) {
      // Tenant DB without call_history table - skip safely.
      return;
    }
    for (const [name, ddl] of Object.entries(COLUMNS)) {
      if (table[name]) continue;
      await queryInterface.sequelize.query(
        "ALTER TABLE `call_history` ADD COLUMN `" + name + "` " + ddl
      );
    }
  },

  down: async () => {
    // Additive columns the ingest relies on; never dropped by a rollback.
  },
};
