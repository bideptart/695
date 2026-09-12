/* Proves list/get/history/policy hide desk_phones.admin_password from non-admins.
   Run against a BUILT tenant-api dist:  OUT=<dist dir> node redact-admin-password-test.cjs */
const Module = require('module');
const path = require('path');
const rows = {
  desk_phones: { section: 'desk_phones', settings: { admin_password: 's3cret', allow_self_setup: true, version: 1 }, version: 2 },
  recording: { section: 'recording', settings: { automatic: false }, version: 1 },
};
const stubs = {
  '../controllers/BaseController': { BaseController: class { isNull(v){return v==null;} handleError(){ } } },
  './BaseController': { BaseController: class { isNull(v){return v==null;} handleError(){ } } },
  '../constants/ApiErrors': { ApiErrors: { ServerError: {} } },
  './ResponseModel': { ResponseModel: class { constructor(o){ Object.assign(this,o);} } },
  '../repositories/CompanySettingsRepository': {
    CompanySettingsError: class extends Error { constructor(m, status){ super(m); this.status = status; } },
    CompanySettingsRepository: {
      list: async () => ({ sections: JSON.parse(JSON.stringify(rows)), migrated_from_template: false }),
      get: async (_db, s) => rows[s] ? JSON.parse(JSON.stringify(rows[s])) : null,
      history: async (_db, s) => [JSON.parse(JSON.stringify(rows[s]))],
      effective: async () => ({ source: 'company_settings', settings: { desk_phones: rows.desk_phones.settings, recording: rows.recording.settings }, greetings: {} }),
    },
  },
  '../helpers/companySettingsSections': { isValidSectionName: (s) => /^[a-z][a-z0-9_]{1,63}$/.test(s) },
  '../helpers/companyRuleFlags': { RULE_FIELDS: ['recording'], readRuleFlags: () => ({ apply: false, locked: false, isLegacy: false }) },
};
const origLoad = Module._load;
Module._load = function (req, parent, ...rest) { if (stubs[req]) return stubs[req]; return origLoad.call(this, req, parent, ...rest); };
const { CompanySettingsController } = require(path.join(process.env.OUT, 'controllers/CompanySettingsController.js'));
const c = new CompanySettingsController();
const call = (fn, roles, body) => new Promise((resolve) => {
  const res = { status(s){ this.s = s; return this; }, send(b){ resolve({ status: this.s, body: b }); } };
  fn({ body, headers: {}, user: { roles, userUuid: 'u1' }, tenantDbName: 'db' }, res);
});
(async () => {
  let fails = 0; const ok = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) fails++; };
  const aList = await call(c.list, 'ADMIN'); ok('admin list keeps password', aList.body.data.result.sections.desk_phones.settings.admin_password === 's3cret');
  const uList = await call(c.list, 'AGENT'); const dp = uList.body.data.result.sections.desk_phones.settings;
  ok('agent list drops password', !('admin_password' in dp)); ok('agent list says one is set', dp.admin_password_set === true); ok('agent list keeps other keys', dp.allow_self_setup === true);
  ok('agent list leaves other sections alone', uList.body.data.result.sections.recording.settings.automatic === false);
  const uGet = await call(c.get, 'MANAGER', { section: 'desk_phones' }); ok('manager get drops password', !('admin_password' in uGet.body.data.result.settings) && uGet.body.data.result.version === 2);
  const aGet = await call(c.get, 'admin', { section: 'desk_phones' }); ok('admin (any case) get keeps password', aGet.body.data.result.settings.admin_password === 's3cret');
  const uHist = await call(c.history, 'AGENT', { section: 'desk_phones' }); ok('agent history drops password', !('admin_password' in uHist.body.data.result.rows[0].settings));
  const uPol = await call(c.policy, 'AGENT', {}); ok('agent policy drops password', !('admin_password' in uPol.body.data.result.settings.desk_phones) && uPol.body.data.result.settings.recording.automatic === false);
  const aPol = await call(c.policy, 'ADMIN', {}); ok('admin policy keeps password', aPol.body.data.result.settings.desk_phones.admin_password === 's3cret');
  const miss = await call(c.get, 'AGENT', { section: 'nope' }); ok('missing section still 404', miss.status === 404);
  // Repeat list to prove the stub data (and by extension the repository row) was not mutated in place for the next caller
  const again = await call(c.list, 'ADMIN'); ok('redaction does not leak into the next admin read', again.body.data.result.sections.desk_phones.settings.admin_password === 's3cret');
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
