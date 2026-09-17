"use strict";

const { QueryTypes, Transaction } = require("sequelize");
const { v4: uuidv4 } = require("uuid");
const { sequelize } = require("../dist/config/database");

const EVENT_TYPE = "identity.profile.updated.v1";
const APPLY = process.argv.includes("--apply");
const BATCH_SIZE = Math.max(1, Math.min(500, Number(process.env.IDENTITY_BOOTSTRAP_BATCH_SIZE || 100)));

const snapshot = (row) => ({
  uuid: String(row.uuid),
  first_name: String(row.first_name || ""),
  last_name: String(row.last_name || ""),
  job_title: row.job_title == null ? null : String(row.job_title),
  pronouns: row.pronouns == null ? null : String(row.pronouns),
  interface_language: row.interface_language == null ? null : String(row.interface_language),
  profile_version: Number(row.profile_version || 1),
});

const candidateCount = async () => {
  const rows = await sequelize.query(
    `select count(*) count
       from users u
      where u.deleted_at is null
        and u.uuid is not null and u.company_uuid is not null
        and not exists (
          select 1 from domain_outbox o
           where o.event_type = ?
             and binary o.aggregate_id = binary u.uuid
             and o.aggregate_version = u.profile_version
        )`,
    { replacements: [EVENT_TYPE], type: QueryTypes.SELECT },
  );
  return Number(rows[0]?.count || 0);
};

const insertBatch = async () => sequelize.transaction(
  { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
  async (transaction) => {
    const rows = await sequelize.query(
      `select u.uuid, u.company_uuid, u.first_name, u.last_name, u.job_title,
              u.pronouns, u.interface_language, u.profile_version
         from users u
        where u.deleted_at is null
          and u.uuid is not null and u.company_uuid is not null
          and not exists (
            select 1 from domain_outbox o
             where o.event_type = ?
               and binary o.aggregate_id = binary u.uuid
               and o.aggregate_version = u.profile_version
          )
        order by u.id
        limit ${BATCH_SIZE}
        for update skip locked`,
      { replacements: [EVENT_TYPE], type: QueryTypes.SELECT, transaction },
    );
    for (const row of rows) {
      const eventId = uuidv4();
      const correlationId = uuidv4();
      const version = Number(row.profile_version || 1);
      const occurredAt = new Date().toISOString();
      const payload = {
        event_id: eventId,
        event_type: EVENT_TYPE,
        tenant_id: String(row.company_uuid),
        aggregate_type: "user_profile",
        aggregate_id: String(row.uuid),
        aggregate_version: version,
        occurred_at: occurredAt,
        actor: { type: "system", id: null },
        correlation_id: correlationId,
        changed_fields: ["first_name", "last_name", "job_title", "pronouns", "interface_language"],
        data: snapshot(row),
      };
      await sequelize.query(
        `insert into domain_outbox
          (event_id, event_type, tenant_id, aggregate_type, aggregate_id,
           aggregate_version, correlation_id, payload, status, attempts,
           available_at, locked_at, published_at, last_error, created_at, updated_at)
         values (?, ?, ?, 'user_profile', ?, ?, ?, ?, 'pending', 0,
                 now(), null, null, null, now(), now())`,
        {
          replacements: [
            eventId,
            EVENT_TYPE,
            String(row.company_uuid),
            String(row.uuid),
            version,
            correlationId,
            JSON.stringify(payload),
          ],
          transaction,
        },
      );
    }
    return rows.length;
  },
);

const run = async () => {
  const candidates = await candidateCount();
  if (!APPLY) {
    console.log(JSON.stringify({ mode: "dry-run", candidates, batch_size: BATCH_SIZE }));
    return;
  }
  let inserted = 0;
  for (;;) {
    const count = await insertBatch();
    inserted += count;
    if (count < BATCH_SIZE) break;
  }
  console.log(JSON.stringify({ mode: "apply", candidates, inserted }));
};

run()
  .then(() => sequelize.close())
  .catch(async (error) => {
    console.error(error);
    await sequelize.close().catch(() => undefined);
    process.exit(1);
  });
