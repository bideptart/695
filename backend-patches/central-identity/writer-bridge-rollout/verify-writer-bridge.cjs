"use strict";

const { randomUUID } = require("node:crypto");
const { sequelize } = require("/var/www/prod/default-api/dist/config/database");
const { writeSelfProfile } = require("/var/www/prod/default-api/dist/services/ProfileSelfService");

const one = async (sql, replacements = [], transaction) => {
  const [rows] = await sequelize.query(sql, { replacements, transaction });
  return Array.isArray(rows) ? rows[0] : null;
};

(async () => {
  const target = await one(`select uuid, company_uuid, job_title, profile_version
                              from users where deleted_at is null
                             order by id asc limit 1`);
  if (!target) throw new Error("No active user exists for the proof.");
  const correlationId = randomUUID();
  const proposed = target.job_title === "CentralProof" ? "CentralProof2" : "CentralProof";

  const wrongTenant = await writeSelfProfile({
    userUuid: target.uuid,
    tenantId: "00000000-0000-4000-8000-000000000000",
    actorUuid: target.uuid,
    actorType: "service",
    correlationId: randomUUID(),
    values: { job_title: proposed },
  });
  if (wrongTenant.profile !== null || wrongTenant.changed.length) {
    throw new Error("A cross-tenant profile write was not refused.");
  }

  const originalTransaction = sequelize.transaction.bind(sequelize);
  const tx = await originalTransaction();
  let result;
  let evidence;
  try {
    sequelize.transaction = async (callback) => callback(tx);
    result = await writeSelfProfile({
      userUuid: target.uuid,
      tenantId: target.company_uuid,
      actorUuid: target.uuid,
      actorType: "scim",
      correlationId,
      values: { job_title: proposed },
    });
    evidence = await one(`select h.profile_version history_version, h.actor_type,
                                 h.actor_uuid, h.correlation_id,
                                 o.aggregate_version outbox_version, o.status
                            from identity_profile_history h
                            join domain_outbox o on o.event_id = h.event_id
                           where h.correlation_id = ? limit 1`, [correlationId], tx);
  } finally {
    sequelize.transaction = originalTransaction;
    await tx.rollback();
  }

  const after = await one(`select job_title, profile_version from users where uuid = ?`, [target.uuid]);
  const retained = await one(`select
      (select count(*) from identity_profile_history where correlation_id = ?) history_count,
      (select count(*) from domain_outbox where correlation_id = ?) outbox_count`,
    [correlationId, correlationId]);
  if (!result.profile || result.changed[0] !== "job_title") throw new Error("Central writer did not own the change.");
  if (!evidence || evidence.actor_type !== "scim" || evidence.status !== "pending") {
    throw new Error(`Central evidence is incomplete: ${JSON.stringify(evidence)}`);
  }
  if (Number(evidence.history_version) !== Number(evidence.outbox_version)) {
    throw new Error("History and outbox versions differ.");
  }
  if (String(after.job_title || "") !== String(target.job_title || "") ||
      Number(after.profile_version) !== Number(target.profile_version)) {
    throw new Error("Forced rollback did not restore the profile owner.");
  }
  if (Number(retained.history_count) || Number(retained.outbox_count)) {
    throw new Error("Forced rollback retained proof evidence.");
  }
  console.log(JSON.stringify({
    cross_tenant_refused: true,
    changed: result.changed,
    actor_type: evidence.actor_type,
    matching_versions: Number(evidence.history_version) === Number(evidence.outbox_version),
    after_rollback: retained,
  }));
  await sequelize.close();
})().catch(async (error) => {
  console.error(error && error.stack || error);
  try { await sequelize.close(); } catch {}
  process.exit(1);
});
