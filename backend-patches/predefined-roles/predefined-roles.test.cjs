'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const catalog=require('./predefined-role-catalog.cjs');
const {createService}=require('./PredefinedRoleService.cjs');
const tree={billing:{action:{view:true,add:false}},account_setting:{access:{USER:{action:{view:true,add:true,edit:true,delete:true}}}},reports:{action:{call:true,call_recording_listen:true}},monitoring:{action:{view:true}},phone_system_action:{action:{view:true,edit:true}},ai:{access:{VOICE:{action:{view:true,add:false}}}},campaign:{action:{view:true}},chat:{action:{view:true}},unknown_feature:{action:{view:true}}};
test('exactly five defaults with no owner or supervisor substitution',()=>{
 assert.deepEqual(catalog.defaults.map(x=>x.name),['Full access','People admin','Reports and monitoring','Call flow builder','Contact centre agent']);
 assert.ok(catalog.defaults.every(x=>x.parent!=='ADMIN'));
});
test('stable company-specific identifiers, not inferred from a user-supplied name',()=>{
 assert.equal(catalog.roleId('company-a','agent'),catalog.roleId('company-a','agent'));
 assert.notEqual(catalog.roleId('company-a','agent'),catalog.roleId('company-b','agent'));
 assert.equal(catalog.keyForRole('company-a',catalog.roleId('company-a','agent')),'agent');
 assert.equal(catalog.keyForRole('company-b',catalog.roleId('company-a','agent')),null);
 assert.equal(catalog.keyForRole('company-a','Contact centre agent'),null);
});
test('normalise plan wrappers without turning false or unknown values on',()=>{
 assert.deepEqual(catalog.planTree(JSON.stringify({plan_features:{x:{a:'true',b:0,c:'false',d:'unexpected'}}})),{x:{a:true,b:false,c:false,d:false}});
 assert.equal(catalog.planTree('invalid'),null);
});
test('full access remains within the company plan',()=>{
 const p=catalog.permissionFor('full-access',tree).plan_features;
 assert.equal(p.billing.action.view,true);
 assert.equal(p.billing.action.add,false);
 assert.equal(p.ai.access.VOICE.action.add,false);
});
test('specialist templates do not gain billing or unrelated settings',()=>{
 for(const key of ['people-admin','reports-and-monitoring','call-flow-builder','agent']){
  const p=catalog.permissionFor(key,tree).plan_features;
  assert.equal(p.billing.action.view,false);
  assert.equal(p.unknown_feature.action.view,false);
 }
 const reports=catalog.permissionFor('reports-and-monitoring',tree).plan_features;
 assert.equal(reports.reports.action.call,true);
 assert.equal(reports.account_setting.access.USER.action.add,false);
 const builder=catalog.permissionFor('call-flow-builder',tree).plan_features;
 assert.equal(builder.ai.access.VOICE.action.view,true);
 assert.equal(builder.account_setting.access.USER.action.add,false);
});
function fixture({missingParent=false,noPlan=false}={}){
 const records=new Map();let writes=0;
 const deps={
  Company:{findOne:async({where})=>({uuid:where.uuid,plan_uuid:'plan',plan_features:noPlan?null:tree})},
  Role:{findAll:async()=>['ADMIN','MANAGER','SUB-ADMIN','AGENT'].filter(x=>!missingParent||x!=='AGENT').map(name=>({name,uuid:'parent-'+name}))},
  RoleFeature:{findOne:async()=>null},
  CustomRole:{
   findAll:async({where})=>[...records.values()].filter(r=>r.company_uuid===where.company_uuid&&where.uuid.includes(r.uuid)),
   findOrCreate:async({where,defaults})=>{if(records.has(where.uuid))return[records.get(where.uuid),false];writes++;records.set(where.uuid,defaults);return[defaults,true];}
  },sequelize:{transaction:async fn=>fn({})}
 };
 return {service:createService(deps),records,writes:()=>writes};
}
test('dry-run does not write; retry does not duplicate; other companies get their own five',async()=>{
 const f=fixture();assert.equal((await f.service.ensure('company-a',{dryRun:true})).missing,5);
 assert.equal(f.writes(),0);assert.equal((await f.service.ensure('company-a')).created,5);
 const original=JSON.stringify([...f.records.values()]);
 assert.equal((await f.service.ensure('company-a',{force:true})).created,0);
 assert.equal(JSON.stringify([...f.records.values()]),original);
 assert.equal((await f.service.ensure('company-b')).created,5);assert.equal(f.records.size,10);
});
test('concurrent requests share provisioning and leave existing roles alone',async()=>{
 const f=fixture();f.records.set('custom-role',{uuid:'custom-role',company_uuid:'company-a',name:'Full access',permission:{my:'existing settings'}});
 await Promise.all([f.service.ensure('company-a'),f.service.ensure('company-a')]);
 assert.equal(f.writes(),5);assert.deepEqual(f.records.get('custom-role').permission,{my:'existing settings'});
});
test('missing plans or parents fail before any write',async()=>{
 for(const options of [{noPlan:true},{missingParent:true}]){
  const f=fixture(options);await assert.rejects(f.service.ensure('company-a'));assert.equal(f.writes(),0);
 }
});
test('stored identifiers survive display labels and custom/system transitions',()=>{
 const {storedRoleSelection,displayedRoleSelection}=require('./role-selection-test-build.cjs');
 const stored=storedRoleSelection({name:'MANAGER',role_uuid:'parent',type:'system'});
 assert.deepEqual(stored,{label:'MANAGER',value:'parent'});
 assert.deepEqual(displayedRoleSelection(stored),{label:'Location admin',value:'parent'});
 assert.equal(stored.label,'MANAGER');
 assert.deepEqual(storedRoleSelection({name:'Full access',role_uuid:'parent',uuid:'custom',type:'custom'}),{label:'Full access',value:'custom'});
 assert.deepEqual(storedRoleSelection(null),{label:'',value:''});
});
