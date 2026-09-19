"use strict";

/* Production-safe creation proof: create a temporary company inside a real
   transaction, observe the model hook's version-1 history/outbox event, then
   force rollback and prove that no company or event survived. */
const path = require("node:path");

const runtimeRoot = process.argv[2] || "/var/www/prod/default-api";
const runtime = (file) => path.join(runtimeRoot, "dist", file);
const { sequelize } = require(runtime("config/database.js"));
const { QueryTypes } = require(path.join(runtimeRoot, "node_modules", "sequelize"));
const { v4: uuidv4 } = require(path.join(runtimeRoot, "node_modules", "uuid"));
const Company = require(runtime("models/Company.js")).default;

const main = async () => {
  const templates = await sequelize.query(
    "select plan_uuid, plan_duration, website_uuid from companies where deleted_at is null order by id limit 1",
    { type: QueryTypes.SELECT },
  );
  if (!templates[0]) throw new Error("no company template available for creation proof");
  const companyUuid = uuidv4();
  const dbName = `central_proof_${Date.now()}`;
  const sentinel = new Error("CENTRAL_COMPANY_CREATION_PROOF_ROLLBACK");
  let inside = null;

  try {
    await sequelize.transaction(async (transaction) => {
      await Company.create({
        uuid: companyUuid,
        name: "Central Creation Proof",
        db_name: dbName,
        plan_uuid: templates[0].plan_uuid,
        plan_duration: Number(templates[0].plan_duration || 1),
        website_uuid: templates[0].website_uuid || null,
        city: "Proof City",
      }, { transaction });
      const history = await sequelize.query(
        "select company_profile_version, changed_fields from company_profile_history where company_uuid = ?",
        { replacements: [companyUuid], type: QueryTypes.SELECT, transaction },
      );
      const outbox = await sequelize.query(
        "select aggregate_version, status from domain_outbox where aggregate_type = 'company_profile' and aggregate_id = ?",
        { replacements: [companyUuid], type: QueryTypes.SELECT, transaction },
      );
      inside = {
        history_count: history.length,
        outbox_count: outbox.length,
        history_version: Number(history[0] && history[0].company_profile_version),
        outbox_version: Number(outbox[0] && outbox[0].aggregate_version),
        outbox_status: outbox[0] && outbox[0].status,
      };
      throw sentinel;
    });
  } catch (error) {
    if (error !== sentinel) throw error;
  }

  const companyAfter = await sequelize.query(
    "select count(*) as count from companies where uuid = ?",
    { replacements: [companyUuid], type: QueryTypes.SELECT },
  );
  const historyAfter = await sequelize.query(
    "select count(*) as count from company_profile_history where company_uuid = ?",
    { replacements: [companyUuid], type: QueryTypes.SELECT },
  );
  const outboxAfter = await sequelize.query(
    "select count(*) as count from domain_outbox where aggregate_type = 'company_profile' and aggregate_id = ?",
    { replacements: [companyUuid], type: QueryTypes.SELECT },
  );
  const proof = {
    inside_transaction: inside,
    after_rollback: {
      company_count: Number(companyAfter[0].count),
      history_count: Number(historyAfter[0].count),
      outbox_count: Number(outboxAfter[0].count),
    },
  };
  console.log(JSON.stringify(proof));
  if (
    !inside || inside.history_count !== 1 || inside.outbox_count !== 1 ||
    inside.history_version !== 1 || inside.outbox_version !== 1 || inside.outbox_status !== "pending" ||
    proof.after_rollback.company_count !== 0 || proof.after_rollback.history_count !== 0 ||
    proof.after_rollback.outbox_count !== 0
  ) {
    throw new Error("company creation-hook rollback proof failed");
  }
};

main().then(() => sequelize.close()).catch(async (error) => {
  console.error(error);
  try { await sequelize.close(); } catch (_) {}
  process.exit(1);
});
