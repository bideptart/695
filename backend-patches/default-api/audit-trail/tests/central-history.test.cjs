const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { createCentralAuditHistoryService, normalize, cursorFor, readCursor } = require('../services/CentralAuditHistoryService');
const tenant = '11111111-1111-4111-8111-111111111111';
const event = '22222222-2222-4222-8222-222222222222';
const row = {
  source_key: 'user_profile', event_id: event, entity_uuid: tenant, version: '9007199254740993',
  actor_uuid: tenant, correlation_id: event, sort_at: '2026-09-18 12:00:00.123456',
  before_state: JSON.stringify({ first_name: 'Old', job_title: null, password: 'never show' }),
  after_state: { first_name: 'New', job_title: 'Director', password: 'never show either' },
};
test('profile exposes only approved fields, recorded null and exact version', () => {
  const out = normalize(row);
  assert.deepEqual(out.changes, { first_name: {from:'Old',to:'New'}, job_title:{from:null,to:'Director'} });
  assert.equal(out.before_recorded, true); assert.equal(out.version, '9007199254740993');
  assert.equal(out.outcome, 'committed'); assert.equal(out.correlation_id, event);
  assert.equal(out.created_at, '2026-09-18T12:00:00.123Z');
});
test('company profiles use separate allowlist', () => {
  assert.deepEqual(normalize({...row,source_key:'company_profile',before_state:{name:'A'},after_state:{name:'B',role:'owner'}}).changes,
    {name:{from:'A',to:'B'}});
});
test('office diffs settings only; never timestamps or private PIN/token values', () => {
  const out=normalize({...row,source_key:'office_policy',section:'voicemail_pin',before_state:null,
    after_state:{updated_at:'ignored',settings:{pin:'1234',enabled:true,nested:{access_token:'secret'},encoded:'{"password":"secret"}'}}});
  assert.equal(out.changes.pin.to,'[hidden]'); assert.equal(out.changes.enabled.to,true);
  assert.equal(out.before_recorded,true); assert(!JSON.stringify(out).includes('1234'));
  assert(!JSON.stringify(out).includes('secret')); assert(!('updated_at' in out.changes));
});
test('normalization does not mutate retained evidence', () => {
  const copy=JSON.stringify(row); normalize(row); assert.equal(JSON.stringify(row),copy);
});
test('malformed snapshots fail explicitly', () => {
  assert.throws(()=>normalize({...row,before_state:'{broken'}), {status:503});
  assert.throws(()=>normalize({...row,after_state:[]}), {status:503});
});
test('cursor retains exact microseconds and stable event/source keys', () => {
  assert.deepEqual(readCursor(cursorFor(row)), {at:row.sort_at,source:row.source_key,event});
});
test('invalid cursors rejected before query', () => {
  for (const cursor of ['!', 'a'.repeat(513), [], Buffer.from(JSON.stringify({at:row.sort_at,source:'other',event})).toString('base64url')]) {
    assert.throws(()=>readCursor(cursor), {status:400});
  }
});
test('all three sources tenant-scoped and bounded without any write SQL', async () => {
  let call;
  const service=createCentralAuditHistoryService({query:async(sql,opts)=>{call={sql,opts};return [row];}});
  const out=await service.list(tenant,{limit:1,company_uuid:'untrusted'});
  assert.equal((call.sql.match(/= :companyUuid/g)||[]).length,3);
  assert.equal((call.sql.match(/LIMIT :take/g)||[]).length,4);
  assert(!/\b(?:INSERT|UPDATE|DELETE|CREATE|ALTER)\b/i.test(call.sql));
  assert.equal(call.opts.replacements.companyUuid,tenant); assert.equal(call.opts.replacements.take,2);
  assert.equal(out.next_cursor,null); assert.equal(out.rows.length,1);
});
test('pagination lookahead is not returned and empty history is legitimate',async()=>{
  const out=await createCentralAuditHistoryService({query:async()=>[row,row]}).list(tenant,{limit:1});
  assert.equal(out.rows.length,1); assert.equal(out.next_cursor,cursorFor(row));
  const empty=await createCentralAuditHistoryService({query:async()=>[]}).list(tenant);
  assert.deepEqual(empty.rows,[]); assert.equal(empty.next_cursor,null);
});
test('keyset tie handling includes lower sources and excludes higher sources',async()=>{
  let sql,opts;
  await createCentralAuditHistoryService({query:async(s,o)=>{sql=s;opts=o;return [];}})
    .list(tenant,{limit:1,cursor:cursorFor({...row,source_key:'office_policy'})});
  assert.match(sql,/company_profile_history WHERE company_uuid = :companyUuid AND created_at <= :at/);
  assert.match(sql,/identity_profile_history WHERE tenant_id = :companyUuid AND created_at < :at/);
  assert.match(sql,/site_policy_history WHERE company_uuid = :companyUuid AND \(created_at < :at OR \(created_at = :at AND event_id < :event\)\)/);
  assert.equal(opts.replacements.at,row.sort_at); assert.equal(opts.replacements.event,event);
});
test('missing identity and invalid limits never query',async()=>{
  const service=createCentralAuditHistoryService({query:()=>{throw new Error('must not query');}});
  for(const bad of ['',undefined,"' OR 1=1",'other']) await assert.rejects(service.list(bad),{status:401});
  for(const limit of [0,-1,201,1.5,Infinity,'NaN',[]]) await assert.rejects(service.list(tenant,{limit}),{status:400});
});
test('database failure is not silently shown as an empty history',async()=>{
  await assert.rejects(createCentralAuditHistoryService({query:async()=>{throw new Error('secret SQL');}}).list(tenant),
    err=>err.status===503 && !err.message.includes('secret SQL'));
});
test('timeline uses authentication, admin and permission guards in order',()=>{
  const file=process.env.AUDIT_ROUTE || path.join(__dirname,'../../../../default-api/dist/routers/auditRoute.js');
  const source=fs.readFileSync(file,'utf8');
  assert.match(source,/auditRoute.get\("\/timeline", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, \(0, PermissionGuard_1.RequirePermission\)\("phone_system_action.action.edit"\), \(0, responseHelper_1.catchErrors\)\(listCentralAuditHistory\)\)/);
});
test('controller derives tenant from auth, never query, and disables response caching',async()=>{
  let args,header;
  const sandbox={exports:{},require:(name)=>{
    if(name.includes('database')) return {sequelize:{}};
    if(name.includes('responseHelper')) return {sendSuccess:(_res,_message,result)=>result};
    return {createCentralAuditHistoryService:()=>({list:async(...a)=>{args=a;return {rows:[]};}})};
  }};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../controllers/CentralAuditHistoryController.js'),'utf8'),sandbox);
  await sandbox.exports.listCentralAuditHistory({auth:{company_uuid:tenant},query:{company_uuid:event,limit:'1'}},{setHeader:(...a)=>{header=a;}});
  assert.equal(args[0],tenant); assert(!('company_uuid' in args[1])); assert.deepEqual(header,['Cache-Control','private, no-store']);
});
test('tenant settings history preserves originals, aliases metadata, redacts without changing current values',()=>{
  const file=process.env.TENANT_REPOSITORY || path.join(__dirname,'../../../../tenant-api/dist/repositories/CompanySettingsRepository.js');
  const sandbox={exports:{},require:(name)=>name.includes('auditRedaction')?require('../helpers/auditRedaction'): {}};
  vm.runInNewContext(fs.readFileSync(file,'utf8')+'\nexports.readHistory=toHistoryRow; exports.readCurrent=toRow;',sandbox);
  const raw={id:1,section:'voicemail_pin',version:2,settings:'{"pin":"4567","enabled":true}',changed_at:'date',changed_by:'user',changed_by_name:'Name'};
  const result=sandbox.exports.readHistory(raw);
  assert.equal(result.updated_at,'date'); assert.equal(result.changed_at,'date');
  assert.equal(result.updated_by,'user'); assert.equal(result.updated_by_name,'Name');
  assert.equal(result.settings.pin,'[hidden]'); assert.equal(result.settings.enabled,true);
  assert.equal(sandbox.exports.readCurrent(raw).settings.pin,'4567');
  assert.equal(raw.settings,'{"pin":"4567","enabled":true}');
});
