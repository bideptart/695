"use strict";

// ============================================================================
// Step 1 — per-seat included-DID entitlement.
// Agent-1.2 (AG1.2), 121, 2026-09-07.
//
// Ruling (user, 2026-09-07): option (A) PER-SEAT, recurring. Every seat carries
// the right to claim ONE included number, claimed ON DEMAND after the user is
// created — never auto-provisioned at creation.
//
// WHY TWO COLUMNS RATHER THAN A BOOLEAN
//   A future plan may include more than one number per seat; a counter degrades
//   gracefully where a boolean needs another migration. The mockup's `freeDid`
//   is simply (used < total).
//
// WHY NOT REUSE `free_did`
//   company_info.free_did already exists on the FRONTEND and means something
//   different: one-time, per-COMPANY, gating the /phone-lines-auth onboarding
//   step. Overloading that name is how someone later reads the wrong one and
//   ships a bug. Two concepts, two names.
//
// *** THE BACKFILL IS A BUSINESS DECISION — READ THIS ***
//   Measured on 2026-09-07:
//     3     users hold a live number      -> total 1, used 1  (already spent)
//     20    users lost a number in the    -> total 1, used 0  (owed a
//           2026-09-07 cleanup                                 replacement)
//     2052  users never had a number      -> total 0          (NO giveaway)
//   Granting the 2052 an included number each would be a large recurring
//   carrier cost with no one having asked for it, so they get 0 here. They can
//   still BUY a number; they simply have no free allowance.
//   New users created from now on get total = 1 via the column default.
//   To change this later it is a plain UPDATE on users — no migration needed.
//
// NOT IN SCOPE: the claim endpoint (separate change), and purchase (B2/B7).
// ============================================================================

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const sql = queryInterface.sequelize;

    const [cols] = await sql.query(`
      SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'users'
        AND COLUMN_NAME IN ('did_entitlement_total', 'did_entitlement_used')
    `);
    const have = new Set(cols.map((c) => c.COLUMN_NAME));

    if (!have.has("did_entitlement_total")) {
      await sql.query(`
        ALTER TABLE users
          ADD COLUMN did_entitlement_total INT UNSIGNED NOT NULL DEFAULT 1
            COMMENT 'Included DID numbers this seat may claim. Default 1 for new seats.'
      `);
    }
    if (!have.has("did_entitlement_used")) {
      await sql.query(`
        ALTER TABLE users
          ADD COLUMN did_entitlement_used INT UNSIGNED NOT NULL DEFAULT 0
            COMMENT 'Included DID numbers this seat has already claimed.'
      `);
    }

    // ---- Backfill, in the order that makes each rule explicit --------------

    // 1. Everyone starts with no allowance. This deliberately does NOT grant a
    //    free number to the ~2052 users who never had one.
    await sql.query(`UPDATE users SET did_entitlement_total = 0, did_entitlement_used = 0`);

    // 2. Users who currently hold a live number: allowance exists and is spent.
    await sql.query(`
      UPDATE users u
      SET u.did_entitlement_total = 1, u.did_entitlement_used = 1
      WHERE EXISTS (
        SELECT 1 FROM did_numbers d
        WHERE d.user_uuid = u.uuid AND d.deleted_at IS NULL
      )
    `);

    // 3. Users who LOST a number in the 2026-09-07 cleanup and do not currently
    //    hold one: they are owed a replacement, so give them an unspent
    //    allowance to claim through the fixed native flow.
    await sql.query(`
      UPDATE users u
      SET u.did_entitlement_total = 1, u.did_entitlement_used = 0
      WHERE EXISTS (
        SELECT 1 FROM did_numbers d
        WHERE d.user_uuid = u.uuid AND d.deleted_at IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM did_numbers d2
        WHERE d2.user_uuid = u.uuid AND d2.deleted_at IS NULL
      )
    `);
  },

  async down(queryInterface) {
    const sql = queryInterface.sequelize;
    const [cols] = await sql.query(`
      SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'users'
        AND COLUMN_NAME IN ('did_entitlement_total', 'did_entitlement_used')
    `);
    const have = new Set(cols.map((c) => c.COLUMN_NAME));
    if (have.has("did_entitlement_used")) {
      await sql.query(`ALTER TABLE users DROP COLUMN did_entitlement_used`);
    }
    if (have.has("did_entitlement_total")) {
      await sql.query(`ALTER TABLE users DROP COLUMN did_entitlement_total`);
    }
  },
};
