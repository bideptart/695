"use strict";

const { sequelize } = require("/var/www/prod/default-api/dist/config/database");

(async () => {
  const [deliveries] = await sequelize.query(`
    select o.event_type, count(*) events,
           sum(d.status = 'published') published,
           sum(d.status in ('pending','retry','processing')) pending,
           sum(d.status = 'dead_letter') failed,
           max(d.attempts) max_attempts
      from domain_outbox o
      left join domain_outbox_deliveries d
        on d.event_id = o.event_id and d.consumer_key = 'ai'
     where o.event_type in ('identity.profile.updated.v1','company.profile.updated.v1','office.policy.updated.v1')
     group by o.event_type order by o.event_type`);
  const [receipts] = await sequelize.query(`
    select 'identity' kind, count(*) receipts, sum(integrity_status not in ('ok','deleted')) drift from ai_identity_receipts
    union all
    select 'company', count(*), sum(integrity_status not in ('ok','superseded')) from ai_company_profile_receipts
    union all
    select 'office', count(*), sum(integrity_status not in ('ok','superseded')) from ai_office_policy_receipts`);
  const [registry] = await sequelize.query(`
    select event_type, consumer_key, timestampdiff(second, last_seen_at, now()) heartbeat_age_seconds
      from domain_outbox_consumer_registry
     where consumer_key = 'ai' order by event_type`);
  const [pendingIdentity] = await sequelize.query(`
    select count(*) pending,
           sum(exists(select 1 from users u where binary u.uuid = binary o.aggregate_id)) user_exists,
           sum(exists(select 1 from users u where binary u.uuid = binary o.aggregate_id and binary u.company_uuid = binary o.tenant_id)) tenant_match,
           sum(exists(select 1 from companies c where binary c.uuid = binary o.tenant_id)) company_exists
      from domain_outbox o
      join domain_outbox_deliveries d on d.event_id = o.event_id and d.consumer_key = 'ai'
     where o.event_type = 'identity.profile.updated.v1' and d.status <> 'published'`);
  console.log(JSON.stringify({ deliveries, receipts, registry, pending_identity_diagnostics: pendingIdentity[0] }));
  await sequelize.close();
})().catch(async (error) => {
  console.error(error && error.stack || error);
  try { await sequelize.close(); } catch {}
  process.exit(1);
});
