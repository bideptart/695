"use strict";

/* Production-safe proof for future users: create one temporary user inside a
   real transaction, inspect the model hook's initial history/outbox rows, and
   then force rollback so no customer data remains. */
const path = require("node:path");

const runtimeRoot = process.argv[2] || "/var/www/prod/default-api";
const runtime = (file) => path.join(runtimeRoot, "dist", file);
const { sequelize } = require(runtime("config/database.js"));
const { QueryTypes } = require(path.join(runtimeRoot, "node_modules", "sequelize"));
const { v4: uuidv4 } = require(path.join(runtimeRoot, "node_modules", "uuid"));
const User = require(runtime("models/User.js")).default;

const main = async () => {
  const companies = await sequelize.query(
    `select c.uuid,
            coalesce((select max(u.extension) + 1 from users u where u.company_uuid = c.uuid), 1000) as proof_extension
       from companies c
      where c.deleted_at is null
      order by c.id limit 1`,
    { type: QueryTypes.SELECT },
  );
  if (!companies[0]) throw new Error("no company available for user creation proof");
  const userUuid = uuidv4();
  const sentinel = new Error("CENTRAL_PROFILE_CREATION_PROOF_ROLLBACK");
  let inside = null;

  try {
    await sequelize.transaction(async (transaction) => {
      await User.create({
        uuid: userUuid,
        company_uuid: companies[0].uuid,
        first_name: "Central",
        last_name: "Proof",
        email: `p-${userUuid.slice(0, 8)}@invalid.test`,
        extension: Number(companies[0].proof_extension),
      }, { transaction });
      const history = await sequelize.query(
        "select profile_version, changed_fields from identity_profile_history where tenant_id = ? and user_uuid = ?",
        { replacements: [companies[0].uuid, userUuid], type: QueryTypes.SELECT, transaction },
      );
      const outbox = await sequelize.query(
        "select aggregate_version, status from domain_outbox where aggregate_type = 'user_profile' and aggregate_id = ?",
        { replacements: [userUuid], type: QueryTypes.SELECT, transaction },
      );
      inside = {
        history_count: history.length,
        outbox_count: outbox.length,
        history_version: Number(history[0] && history[0].profile_version),
        outbox_version: Number(outbox[0] && outbox[0].aggregate_version),
        outbox_status: outbox[0] && outbox[0].status,
      };
      throw sentinel;
    });
  } catch (error) {
    if (error !== sentinel) throw error;
  }

  const userAfter = await sequelize.query("select count(*) as count from users where uuid = ?", {
    replacements: [userUuid], type: QueryTypes.SELECT,
  });
  const historyAfter = await sequelize.query(
    "select count(*) as count from identity_profile_history where user_uuid = ?",
    { replacements: [userUuid], type: QueryTypes.SELECT },
  );
  const outboxAfter = await sequelize.query(
    "select count(*) as count from domain_outbox where aggregate_type = 'user_profile' and aggregate_id = ?",
    { replacements: [userUuid], type: QueryTypes.SELECT },
  );
  const proof = {
    inside_transaction: inside,
    after_rollback: {
      user_count: Number(userAfter[0].count),
      history_count: Number(historyAfter[0].count),
      outbox_count: Number(outboxAfter[0].count),
    },
  };
  console.log(JSON.stringify(proof));
  if (
    !inside || inside.history_count !== 1 || inside.outbox_count !== 1 ||
    inside.history_version !== 1 || inside.outbox_version !== 1 || inside.outbox_status !== "pending" ||
    proof.after_rollback.user_count !== 0 || proof.after_rollback.history_count !== 0 ||
    proof.after_rollback.outbox_count !== 0
  ) throw new Error("profile creation-hook rollback proof failed");
};

main().then(() => sequelize.close()).catch(async (error) => {
  console.error(error);
  try { await sequelize.close(); } catch (_) {}
  process.exit(1);
});
