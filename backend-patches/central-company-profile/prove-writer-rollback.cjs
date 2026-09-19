"use strict";

/* Production-safe proof: perform one authoritative company-profile change in
   a real SQL transaction, observe its history/outbox rows, then force the
   entire transaction to roll back and verify the tenant is unchanged. */
const path = require("node:path");

const runtimeRoot = process.argv[2] || "/var/www/prod/default-api";
const runtime = (file) => path.join(runtimeRoot, "dist", file);
const { sequelize } = require(runtime("config/database.js"));
const { QueryTypes } = require(path.join(runtimeRoot, "node_modules", "sequelize"));
const { writeSelfCompany } = require(runtime("services/CompanySelfService.js"));

const main = async () => {
  const candidates = await sequelize.query(
    "select uuid, city, company_profile_version from companies where deleted_at is null order by id limit 1",
    { type: QueryTypes.SELECT },
  );
  if (!candidates[0]) throw new Error("no active company available for rollback proof");
  const company = candidates[0];
  const proofCity = String(company.city || "") === "Central Proof" ? "Central Proof 2" : "Central Proof";
  const originalTransaction = sequelize.transaction.bind(sequelize);
  const sentinel = new Error("CENTRAL_COMPANY_PROOF_ROLLBACK");
  let inside = null;
  let result = null;

  sequelize.transaction = async (callback) => {
    try {
      return await originalTransaction(async (transaction) => {
        result = await callback(transaction);
        const history = await sequelize.query(
          "select count(*) as count from company_profile_history where event_id = ?",
          { replacements: [result.event_id], type: QueryTypes.SELECT, transaction },
        );
        const outbox = await sequelize.query(
          "select count(*) as count from domain_outbox where event_id = ?",
          { replacements: [result.event_id], type: QueryTypes.SELECT, transaction },
        );
        inside = {
          history_count: Number(history[0].count),
          outbox_count: Number(outbox[0].count),
          version: result.row.company_profile_version,
        };
        throw sentinel;
      });
    } catch (error) {
      if (error === sentinel) return result;
      throw error;
    }
  };

  try {
    await writeSelfCompany({
      companyUuid: company.uuid,
      values: { city: proofCity },
      actor: { uuid: company.uuid, type: "service" },
    });
  } finally {
    sequelize.transaction = originalTransaction;
  }

  const afterCompany = await sequelize.query(
    "select city, company_profile_version from companies where uuid = ? limit 1",
    { replacements: [company.uuid], type: QueryTypes.SELECT },
  );
  const afterHistory = await sequelize.query(
    "select count(*) as count from company_profile_history where event_id = ?",
    { replacements: [result.event_id], type: QueryTypes.SELECT },
  );
  const afterOutbox = await sequelize.query(
    "select count(*) as count from domain_outbox where event_id = ?",
    { replacements: [result.event_id], type: QueryTypes.SELECT },
  );

  const proof = {
    changed: result.changed,
    inside_transaction: inside,
    after_rollback: {
      city_unchanged: String(afterCompany[0].city || "") === String(company.city || ""),
      version_unchanged: Number(afterCompany[0].company_profile_version) === Number(company.company_profile_version),
      history_count: Number(afterHistory[0].count),
      outbox_count: Number(afterOutbox[0].count),
    },
  };
  console.log(JSON.stringify(proof));
  if (
    !inside || inside.history_count !== 1 || inside.outbox_count !== 1 ||
    !proof.after_rollback.city_unchanged || !proof.after_rollback.version_unchanged ||
    proof.after_rollback.history_count !== 0 || proof.after_rollback.outbox_count !== 0
  ) {
    throw new Error("company-profile rollback proof failed");
  }
};

main().then(() => sequelize.close()).catch(async (error) => {
  console.error(error);
  try { await sequelize.close(); } catch (_) {}
  process.exit(1);
});
