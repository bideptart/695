'use strict';
// Runtime adapter. No user model is imported: provisioning never assigns a role.
const catalog = require('./predefined-role-catalog.cjs');
function createService({ Company, Plan, Role, RoleFeature, CustomRole, sequelize }) {
  const inflight = new Map();
  const complete = new Map();
  async function prepare(company_uuid) {
    if (!/^[a-zA-Z0-9-]{1,36}$/.test(String(company_uuid || ''))) throw new Error('Invalid company');
    const company = await Company.findOne({
      where: {uuid: company_uuid}, attributes: ['uuid','plan_uuid','plan_features'], raw: true
    });
    if (!company) throw new Error('Company not found');
    const parents = await Role.findAll({where:{company_uuid:'PREDEFINED'}, attributes:['uuid','name'], raw:true});
    const parentByName = new Map(parents.map(row => [row.name, row.uuid]));
    let tree = catalog.planTree(company.plan_features);
    if (!tree && company.plan_uuid && parentByName.has('ADMIN')) {
      const feature = await RoleFeature.findOne({
        where: {plan_uuid:company.plan_uuid, role_uuid:parentByName.get('ADMIN')},
        attributes:['permission'], raw:true
      });
      tree = catalog.planTree(feature?.permission);
    }
    if (!tree && company.plan_uuid && Plan) {
      const plan = await Plan.findOne({where:{uuid:company.plan_uuid},attributes:['features'],raw:true});
      tree = catalog.planTree(plan?.features);
    }
    if (!tree) {
      const error = new Error('Company plan permissions unavailable');
      error.code = 'ROLE_PLAN_UNAVAILABLE';
      throw error;
    }
    const rows = catalog.defaults.map(preset => {
      const parent = parentByName.get(preset.parent);
      if (!parent) throw new Error('Required built-in parent missing: ' + preset.parent);
      return {
        uuid: catalog.roleId(company_uuid, preset.id), company_uuid, role_uuid: parent,
        name: preset.name, description: preset.description,
        permission: catalog.permissionFor(preset.id, tree)
      };
    });
    const existing = await CustomRole.findAll({
      where: {company_uuid, uuid: rows.map(row => row.uuid)}, attributes:['uuid','company_uuid','name'], raw:true
    });
    const present = new Set(existing.map(row => row.uuid));
    return {rows, missing:rows.filter(row => !present.has(row.uuid))};
  }
  async function ensure(company_uuid, {dryRun=false, force=false}={}) {
    if (!dryRun && !force && complete.get(company_uuid) > Date.now()) return {created:0, available:5};
    if (!dryRun && inflight.has(company_uuid)) return inflight.get(company_uuid);
    const run = async () => {
      const {rows, missing} = await prepare(company_uuid);
      if (dryRun) return {missing:missing.length, available:rows.length, rows};
      let created = 0;
      await sequelize.transaction(async transaction => {
        for (const row of missing) {
          const [stored, inserted] = await CustomRole.findOrCreate({
            where:{uuid:row.uuid, company_uuid}, defaults:row, transaction
          });
          if (String(stored.company_uuid) !== company_uuid) throw new Error('Predefined role company mismatch');
          if (inserted) created++;
        }
      });
      if (complete.size > 1000) complete.clear();
      complete.set(company_uuid, Date.now() + 600000);
      return {created, available:5};
    };
    if (dryRun) return run();
    const promise = run().finally(() => inflight.delete(company_uuid));
    inflight.set(company_uuid, promise);
    return promise;
  }
  return {ensure, prepare};
}
let runtime;
function service() {
  if (!runtime) runtime = createService({
    Company:require('../models/Company').default,
    Plan:require('../models/Plan').default,
    Role:require('../models/Role').default,
    RoleFeature:require('../models/RoleFeature').default,
    CustomRole:require('../models/CustomRole').default,
    sequelize:require('../config/database').sequelize
  });
  return runtime;
}
module.exports = {
  createService,
  ensure: (...args) => service().ensure(...args),
  keyForRole: catalog.keyForRole
};
