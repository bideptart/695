'use strict';
const {sequelize} = require('/var/www/prod/default-api/dist/config/database');
(async()=>{
  const [deliveries]=await sequelize.query(`
    SELECT o.event_type,d.consumer_key,COUNT(*) deliveries,
      SUM(d.status='published') published,
      SUM(d.status IN ('pending','retry','processing')) outstanding,
      SUM(d.status='dead_letter') failed
    FROM domain_outbox o JOIN domain_outbox_deliveries d ON d.event_id=o.event_id
    GROUP BY o.event_type,d.consumer_key ORDER BY o.event_type,d.consumer_key`);
  const [registry]=await sequelize.query(`SELECT event_type,consumer_key,
    TIMESTAMPDIFF(SECOND,last_seen_at,NOW()) heartbeat_age_seconds
    FROM domain_outbox_consumer_registry ORDER BY event_type,consumer_key`);
  console.log(JSON.stringify({deliveries,registry}));
})().finally(()=>sequelize.close()).catch(error=>{console.error(error.message);process.exitCode=1;});
