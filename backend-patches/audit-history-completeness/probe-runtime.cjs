const {sequelize}=require('/var/www/prod/default-api/dist/config/database');
const {createCentralAuditHistoryService}=require(process.env.CENTRAL_AUDIT_SERVICE || './backend-patches/default-api/audit-trail/services/CentralAuditHistoryService');
const assert=require('node:assert/strict');
const wrapped={query:async(sql,opts)=>{try{return await sequelize.query(sql,opts);}catch(err){console.error('Database query failed:',err.original?.code||err.name);throw err;}}};
const service=createCentralAuditHistoryService(wrapped);
(async()=>{
 const companies=await sequelize.query('SELECT uuid FROM companies WHERE deleted_at IS NULL',{type:'SELECT'});
 const counts={companies:companies.length,events:0,company_profile:0,office_policy:0,user_profile:0,paginated_companies:0};
 for(const company of companies){
  const page=await service.list(company.uuid,{limit:200}); counts.events+=page.rows.length;
  for(const event of page.rows) counts[event.action.split('.')[0]]++;
  if(page.rows.length){
   const seen=[];let cursor;
   do{const p=await service.list(company.uuid,{limit:1,cursor});seen.push(...p.rows.map(r=>r.uuid));cursor=p.next_cursor||undefined;}while(cursor && seen.length<Math.min(page.rows.length,10));
   assert.deepEqual(seen,page.rows.slice(0,10).map(r=>r.uuid));counts.paginated_companies++;
   // No requested tenant override is used; controller tests cover its boundary.
  }
 }
 const none=await service.list('00000000-0000-4000-8000-000000000000'); assert.equal(none.rows.length,0);
 console.log(JSON.stringify({read_only_probe:'passed',...counts,values_or_customer_names_printed:false}));
})().catch(err=>{console.error(err.message);process.exitCode=1;}).finally(()=>sequelize.close());
