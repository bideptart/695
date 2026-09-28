"use strict";

/* Invited people who were written ACTIVE become PENDING.
 *
 * Until 9 Sep 2026 the add-member route wrote status ACTIVE whenever the
 * administrator typed a password, even though an invite link was sent as
 * well. The People list then showed "Active" for accounts nobody had claimed,
 * and a role could be granted to them. The rule now is: a person is PENDING
 * from the moment a link is sent until they accept it; accepting flips the
 * row to ACTIVE (services/UserInviteService.ts); no role is changed while
 * PENDING (helpers/roleGuard.ts).
 *
 * This is the one-off data fix for the rows created under the old rule. A
 * row is corrected only when ALL of these hold, so nobody who has ever used
 * their account is touched:
 *   - it has a user_invites row that was never accepted (accepted_at IS NULL)
 *   - the person has never signed in (last_login_at IS NULL)
 *   - the person is not removed (deleted_at IS NULL)
 *   - status is ACTIVE
 *
 * Safe to run twice: the second run finds nothing to change. The migration
 * that widens the ENUM (20260903150000-users-status-suspended.js) is older
 * and PENDING has always been in the column, so no ALTER is needed here.
 *
 * Down puts the same rows back to ACTIVE. It cannot tell which PENDING rows
 * this migration produced and which were PENDING from the start, so it uses
 * the same four conditions; a person who accepted in between is ACTIVE by
 * then and is not selected.
 */

/* The four conditions, once. Used by the count and by the update. */
const WHERE =
  "u.deleted_at IS NULL " +
  "AND u.last_login_at IS NULL " +
  "AND EXISTS (SELECT 1 FROM `user_invites` i WHERE i.user_uuid = u.uuid AND i.accepted_at IS NULL)";

const TAG = "[invited-users-pending]";

async function tableExists(sequelize, name) {
  const [rows] = await sequelize.query(
    "SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
    { replacements: [name] },
  );
  return Number(rows && rows[0] && rows[0].n) > 0;
}

/** The two statements for a from -> to flip. Pure, so the test can read them. */
function statements(from, to) {
  return {
    count: "SELECT COUNT(*) AS n FROM `users` u WHERE " + WHERE + " AND u.status = '" + from + "'",
    update: "UPDATE `users` u SET u.status = '" + to + "' WHERE " + WHERE + " AND u.status = '" + from + "'",
  };
}

async function flip(sequelize, from, to) {
  if (!(await tableExists(sequelize, "user_invites"))) {
    console.log(`${TAG} no user_invites table in this database - nothing to do`);
    return 0;
  }
  const sql = statements(from, to);
  const [[{ n }]] = await sequelize.query(sql.count);
  if (Number(n) === 0) {
    console.log(`${TAG} no ${from} invited-but-never-accepted people - nothing to do`);
    return 0;
  }
  await sequelize.query(sql.update);
  console.log(`${TAG} ${n} person(s) ${from} -> ${to}`);
  return Number(n);
}

module.exports = {
  up: async (queryInterface) => {
    await flip(queryInterface.sequelize, "ACTIVE", "PENDING");
  },
  down: async (queryInterface) => {
    await flip(queryInterface.sequelize, "PENDING", "ACTIVE");
  },
  // Exported for the standalone check in scripts/people-rules.test.cjs.
  statements,
  WHERE,
};
