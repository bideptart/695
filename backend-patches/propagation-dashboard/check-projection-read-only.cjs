const { sequelize } = require('/var/www/prod/default-api/dist/config/database');
const { QueryTypes } = require('/var/www/prod/default-api/node_modules/sequelize');
const Service = require('/var/www/prod/default-api/dist/services/ProjectionVerificationService').default;
const run = async () => {
 const rows = await sequelize.query('select company_uuid, count(*) total from users where company_uuid is not null and deleted_at is null group by company_uuid order by total desc limit 201',{type:QueryTypes.SELECT});
 if (rows.length > 200) throw new Error('More than 200 tenants; use a paginated offline audit');
 const summary = { tenant_count:rows.length, sampled_users:0, unverified_users:0, systems:{}, live_call_verified:false, customer_data_writes:0 };
 for (const row of rows) {
  const result = await Service.dashboard(String(row.company_uuid));
  summary.sampled_users += result.sampled_users || 0; summary.unverified_users += result.unverified_users || 0;
  if (!result.systems?.length) { summary.unavailable_tenants = (summary.unavailable_tenants || 0)+1; continue; }
  for (const system of result.systems) {
   const totals = summary.systems[system.system] ||= { states:{}, checked_profiles:0, checked_references:0, mismatched_profiles:0, mismatched_references:0 };
   totals.states[system.state] = (totals.states[system.state] || 0)+1;
   for (const key of ['checked_references','mismatched_profiles','mismatched_references']) totals[key] += system[key] || 0;
   totals.checked_profiles += system.checked_users || 0;
  }
 }
 console.log(JSON.stringify(summary));
 if (summary.unavailable_tenants || Object.values(summary.systems).some((s)=>s.states.drift || s.states.unavailable || s.states.source_changed)) process.exitCode=2;
};
run().finally(()=>sequelize.close()).catch(()=>{ console.error('Read-only verification did not complete; no success is assumed.'); process.exitCode=1; });
