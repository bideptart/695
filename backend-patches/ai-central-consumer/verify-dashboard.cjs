"use strict";
const { QueryTypes } = require("/var/www/prod/default-api/node_modules/sequelize");
const { sequelize } = require("/var/www/prod/default-api/dist/config/database");
const Dashboard = require("/var/www/prod/default-api/dist/services/PropagationAuditService").default;
(async () => {
  const companies = await sequelize.query("select uuid from companies where deleted_at is null order by id asc limit 1", { type: QueryTypes.SELECT });
  if (!companies[0]) throw new Error("No active company");
  const result = await Dashboard.dashboard(companies[0].uuid, 10);
  const ai = result.systems.find((item) => item.key === "ai");
  console.log(JSON.stringify({
    deferred_systems: result.evidence_contract.deferred_systems,
    ai: ai && {
      deferred: ai.deferred,
      connected_event_types: ai.connected_event_types,
      delivered: ai.delivered,
      pending: ai.pending,
      failed: ai.failed,
      coverage_gaps: ai.coverage_gaps,
    },
    coverage: result.coverage.map((row) => ({ label: row.label, expected: row.expected, missing: row.missing })),
  }));
  await sequelize.close();
})().catch(async (error) => {
  console.error(error && error.stack || error);
  try { await sequelize.close(); } catch {}
  process.exit(1);
});
