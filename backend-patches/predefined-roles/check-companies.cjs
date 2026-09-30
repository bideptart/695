'use strict';
// Dry-run by default. Explicit --apply only creates missing predefined-role rows.
const path = require('node:path');
const api = process.argv[2];
if (!api || !path.isAbsolute(api)) throw new Error('Pass the API directory');
process.chdir(api);
require(path.join(api,'node_modules/dotenv')).config();
const {sequelize} = require(path.join(api,'dist/config/database'));
const Company = require(path.join(api,'dist/models/Company')).default;
const Plan = require(path.join(api,'dist/models/Plan')).default;
const User = require(path.join(api,'dist/models/User')).default;
const Role = require(path.join(api,'dist/models/Role')).default;
const RoleFeature = require(path.join(api,'dist/models/RoleFeature')).default;
const CustomRole = require(path.join(api,'dist/models/CustomRole')).default;
const service = require('./PredefinedRoleService.cjs').createService({Company,Plan,Role,RoleFeature,CustomRole,sequelize});
const crypto = require('node:crypto');
async function assignments() {
  const users = await User.findAll({attributes:['uuid','company_uuid','role','role_uuid','custom_role_uuid'],raw:true,order:[['uuid','ASC']]});
  return {count:users.length,sha:crypto.createHash('sha256').update(JSON.stringify(users)).digest('hex')};
}
(async () => {
  const companies = await Company.findAll({attributes:['uuid'],raw:true,order:[['uuid','ASC']]});
  const before = await assignments();
  const plans = [];
  for (const company of companies) {
    try { plans.push({company:company.uuid,...await service.ensure(company.uuid,{dryRun:true})}); }
    catch(error) { plans.push({company:company.uuid,error:error.message,code:error.code}); }
  }
  const blocked = plans.filter(plan => plan.error);
  const summary = {companies:companies.length,ready:plans.length-blocked.length,blocked:blocked.length,
    missing:plans.reduce((sum,plan) => sum+(plan.missing||0),0),
    blockedReasons:[...new Set(blocked.map(plan=>plan.error))],
    users:before.count,assignmentsBefore:before.sha};
  console.log(JSON.stringify(summary));
  if (process.argv.includes('--apply')) {
    if (blocked.some(plan => plan.code !== 'ROLE_PLAN_UNAVAILABLE')) throw new Error('Backfill refused: unexpected company errors');
    let created = 0;
    for (const plan of plans.filter(row => !row.error)) created += (await service.ensure(plan.company,{force:true})).created;
    const after = await assignments();
    console.log(JSON.stringify({created,deferred:blocked.length,assignmentsUnchanged:before.sha===after.sha,assignmentsAfter:after.sha}));
    if (before.sha !== after.sha) throw new Error('User assignments changed during backfill; investigate concurrent writes');
  }
})().catch(error => {console.error(error.message);process.exitCode=1;}).finally(()=>sequelize.close());
