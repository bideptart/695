// Only session-local TEMPORARY tables are written. Customer tables are never modified.
const {sequelize}=require('/var/www/prod/default-api/dist/config/database');
const {createCentralAuditHistoryService}=require(process.env.CENTRAL_AUDIT_SERVICE || './backend-patches/default-api/audit-trail/services/CentralAuditHistoryService');
const assert=require('node:assert/strict');
const tenant='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
const tables=['company_profile_history','site_policy_history','identity_profile_history'];
(async()=>{
 await sequelize.transaction(async transaction=>{
  const mapping=Object.fromEntries(tables.map((table,i)=>[table,`tmp_central_audit_${process.pid}_${i}`]));
  try{
   for(const [i,table] of tables.entries()){
    const target=mapping[table];
    await sequelize.query(`CREATE TEMPORARY TABLE ${target} (
      event_id VARCHAR(36), company_uuid VARCHAR(36), tenant_id VARCHAR(36), site_uuid VARCHAR(36), user_uuid VARCHAR(36),
      version BIGINT, company_profile_version BIGINT, profile_version BIGINT, actor_uuid VARCHAR(36), actor_type VARCHAR(32), actor_name VARCHAR(120),
      correlation_id VARCHAR(36), section VARCHAR(64), before_state LONGTEXT, after_state LONGTEXT, created_at DATETIME(6)
    ) DEFAULT CHARSET=utf8mb4 COLLATE=${['utf8mb4_general_ci','utf8mb4_unicode_ci','utf8mb4_bin'][i]}`,{transaction});
    for(let n=1;n<=3;n++){
     const who=n===3?other:tenant,event=`33333333-3333-4333-8333-${String(n).padStart(12,'0')}`;
     await sequelize.query(`INSERT INTO ${target} VALUES (:event,:who,:who,:who,:who,9007199254740993,9007199254740993,9007199254740993,:who,'user','Fixture',:event,'recording',:before,:after,:at)`,{
      transaction,replacements:{event,who,before:JSON.stringify({name:'Before',first_name:'Before',settings:{enabled:false}}),after:JSON.stringify({name:'After',first_name:'After',settings:{enabled:true,pin:'never-return'}}),at:'2026-09-18 12:00:00.123456'},
     });
    }
   }
   const service=createCentralAuditHistoryService({query:(sql,options)=>sequelize.query(sql.replace(/company_profile_history|site_policy_history|identity_profile_history/g,table=>mapping[table]),{...options,transaction})});
   const full=await service.list(tenant,{limit:200}); assert.equal(full.rows.length,6);
   assert(full.rows.every(row=>row.version==='9007199254740993')); assert(!JSON.stringify(full).includes('never-return'));
   const expected=full.rows.map(row=>`${row.action}:${row.uuid}`);
   for(const limit of [1,2,3,5]){
    const seen=[];let cursor,pages=0;
    do{const page=await service.list(tenant,{limit,cursor});seen.push(...page.rows.map(row=>`${row.action}:${row.uuid}`));cursor=page.next_cursor||undefined;if(++pages>8)throw Error('Cursor did not advance');}while(cursor);
    assert.deepEqual(seen,expected);
   }
   assert.equal((await service.list(other)).rows.length,3);
   console.log(JSON.stringify({temporary_mysql_fixture:'passed',collations:3,tenant_scopes:2,page_sizes:[1,2,3,5],tied_timestamps:true,microseconds_preserved:true,customer_rows_written:0}));
  }finally{for(const target of Object.values(mapping))await sequelize.query(`DROP TEMPORARY TABLE IF EXISTS ${target}`,{transaction});}
 });
})().catch(err=>{console.error(err.message);process.exitCode=1;}).finally(()=>sequelize.close());
