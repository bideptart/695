"use strict";

/* Production proof for bulk preview + correlation replay. Every write is made
   inside a transaction that is deliberately rolled back in finally. */
const { randomUUID } = require("node:crypto");
const { sequelize } = require("/var/www/prod/default-api/dist/config/database");
const SitePolicyService = require("/var/www/prod/default-api/dist/services/SitePolicyService").default;

const one = async (sql, replacements = [], transaction) => {
  const [rows] = await sequelize.query(sql, { replacements, transaction });
  return Array.isArray(rows) ? rows[0] : null;
};

(async () => {
  const target = await one(`
    select s.uuid site_uuid, s.company_uuid, p.uuid policy_uuid,
           p.settings, coalesce(p.version, 0) version
      from sites s
      left join site_policy_sections p
        on p.site_uuid = s.uuid and p.company_uuid = s.company_uuid
       and p.section = 'recording'
     where s.deleted_at is null
     order by (p.uuid is not null) desc, s.id asc
     limit 1`);
  if (!target) throw new Error("No active office exists for the proof.");

  let before = {};
  try { before = typeof target.settings === "string" ? JSON.parse(target.settings) : (target.settings || {}); }
  catch { before = {}; }
  const proposed = {
    automatic: before.automatic !== true,
    on_demand: before.on_demand === true,
    apply: before.apply === true,
    locked: before.locked === true,
    override: before.override === true,
  };
  const correlationId = randomUUID();
  const change = {
    site_uuid: target.site_uuid,
    section: "recording",
    settings: proposed,
    version: Number(target.version || 0),
  };

  const counts = async (transaction) => one(`
    select
      (select count(*) from site_policy_history where correlation_id = ?) history_count,
      (select count(*) from domain_outbox where correlation_id = ?) outbox_count`,
    [correlationId, correlationId], transaction);

  const beforeCounts = await counts();
  const preview = await SitePolicyService.bulkPreview({
    companyUuid: target.company_uuid,
    changes: [change],
    correlationId,
  });
  const afterPreviewCounts = await counts();
  if (!preview.preview || preview.results.length !== 1 || !preview.results[0].ok) {
    throw new Error(`Preview did not approve the valid command: ${JSON.stringify(preview)}`);
  }
  if (Number(afterPreviewCounts.history_count) !== Number(beforeCounts.history_count) ||
      Number(afterPreviewCounts.outbox_count) !== Number(beforeCounts.outbox_count)) {
    throw new Error("Preview wrote history or outbox state.");
  }

  const originalTransaction = sequelize.transaction.bind(sequelize);
  const tx = await originalTransaction();
  let first;
  let replay;
  let mismatchStatus = null;
  let insideCounts;
  try {
    sequelize.transaction = async (callback) => callback(tx);
    first = await SitePolicyService.save({
      companyUuid: target.company_uuid,
      siteUuid: target.site_uuid,
      section: "recording",
      settings: proposed,
      expectedVersion: Number(target.version || 0),
      actorUuid: "central-proof",
      actorName: "Central Command proof",
      correlationId,
    });
    replay = await SitePolicyService.save({
      companyUuid: target.company_uuid,
      siteUuid: target.site_uuid,
      section: "recording",
      settings: proposed,
      expectedVersion: Number(target.version || 0),
      actorUuid: "central-proof",
      actorName: "Central Command proof",
      correlationId,
    });
    try {
      await SitePolicyService.save({
        companyUuid: target.company_uuid,
        siteUuid: target.site_uuid,
        section: "recording",
        settings: { ...proposed, automatic: !proposed.automatic },
        expectedVersion: Number(target.version || 0),
        actorUuid: "central-proof",
        actorName: "Central Command proof",
        correlationId,
      });
    } catch (error) {
      mismatchStatus = error && error.status;
    }
    insideCounts = await counts(tx);
  } finally {
    sequelize.transaction = originalTransaction;
    await tx.rollback();
  }

  const afterRollbackCounts = await counts();
  if (!first.changed || replay.replayed !== true || replay.event_id !== first.event_id) {
    throw new Error("The second identical command was not returned as an idempotent replay.");
  }
  if (mismatchStatus !== 409) throw new Error("Correlation reuse with different settings was not refused.");
  if (Number(insideCounts.history_count) !== 1 || Number(insideCounts.outbox_count) !== 1) {
    throw new Error(`Replay duplicated evidence: ${JSON.stringify(insideCounts)}`);
  }
  if (Number(afterRollbackCounts.history_count) !== 0 || Number(afterRollbackCounts.outbox_count) !== 0) {
    throw new Error("Forced rollback retained proof evidence.");
  }

  console.log(JSON.stringify({
    preview_no_writes: true,
    first_changed: first.changed,
    replayed: replay.replayed,
    same_event: replay.event_id === first.event_id,
    mismatch_status: mismatchStatus,
    inside_transaction: insideCounts,
    after_rollback: afterRollbackCounts,
  }));
  await sequelize.close();
})().catch(async (error) => {
  console.error(error && error.stack || error);
  try { await sequelize.close(); } catch {}
  process.exit(1);
});
