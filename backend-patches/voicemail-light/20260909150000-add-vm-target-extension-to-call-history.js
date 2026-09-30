"use strict";

/**
 * Record whose mailbox a voicemail is in.
 *
 * A voicemail row carries `is_voicemail`, the recording and `seen_at`, but
 * nothing saying who it belongs to. On a real row `extension` holds the
 * CALLER's number and `destination_number` the DID that was dialled, so
 * neither identifies the mailbox. The switch knows the answer at the moment
 * it records the message - the router sets `vm_target_extension` on the
 * channel - and simply never wrote it down.
 *
 * Two things depend on it. The voicemail list cannot show a person only
 * their own messages, because no column says which are theirs. And a desk
 * phone's message-waiting light can never come on, because there is no
 * count to publish per extension. (The SIP side of that light was proven
 * working on 9 Sep 2026: the phone's subscription is accepted and a NOTIFY
 * is sent; it just carries an empty body.)
 *
 * Additive and nullable. Nothing reads this column when it is created, so
 * adding it changes no behaviour on its own; the CDR writer starts filling
 * it, and readers come later. Existing rows stay NULL, which honestly means
 * "we did not record it at the time" rather than guessing an owner.
 */
module.exports = {
  up: async (queryInterface) => {
    let table;
    try {
      table = await queryInterface.describeTable("call_history");
    } catch (error) {
      // Tenant DB without call_history table - skip safely.
      return;
    }

    if (table.vm_target_extension) return;

    // Sits next to the flag it explains. Matches `extension`: VARCHAR(16).
    const position = table.is_voicemail ? " AFTER `is_voicemail`" : "";
    await queryInterface.sequelize.query(
      `ALTER TABLE \`call_history\` ADD COLUMN \`vm_target_extension\` VARCHAR(16) NULL${position}`
    );
  },

  down: async (queryInterface) => {
    let table;
    try {
      table = await queryInterface.describeTable("call_history");
    } catch (error) {
      return;
    }

    if (table.vm_target_extension) {
      await queryInterface.removeColumn("call_history", "vm_target_extension");
    }
  },
};
