const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const sourceRequire = createRequire(path.join(process.env.DEFAULT_API_SOURCE || '/home/ucaas/UCAAS/mcm-repos/default-api', 'package.json'));
const ts = sourceRequire('typescript');
const root = path.resolve(__dirname, '..');
const companyA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const companyB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const Op = { in: Symbol('in'), like: Symbol('like'), ne: Symbol('ne') };
const clone = v => JSON.parse(JSON.stringify(v));

function compile(relative, stubs = {}) {
  const filename = path.join(root, relative);
  const source = fs.readFileSync(filename, 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX }, fileName: filename, reportDiagnostics: true });
  assert.equal((compiled.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0, relative + ' syntax');
  const module = { exports: {} };
  const requireStub = key => {
    if (key in stubs) return stubs[key];
    if (['crypto', 'path'].includes(key)) return require(key);
    if (key.startsWith('@/helpers/')) return compile('overlay/src/helpers/' + key.split('/').pop() + '.ts', stubs);
    throw new Error('Unmocked import: ' + key);
  };
  vm.runInNewContext(`(function(require,module,exports){${compiled.outputText}\n})`, { console, process, Buffer, setTimeout })(requireStub, module, module.exports);
  return module.exports;
}
function response() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, send(body) { this.body = body; return this; } };
}
function siteHarness({ role = 'ADMIN', allowed = ['a2'], failWrite = false } = {}) {
  let state = [
    { uuid: 'a1', company_uuid: companyA, name: 'HQ', address: '1 Main', postal_code: '100', is_default: true },
    { uuid: 'a2', company_uuid: companyA, name: 'Branch', address: '2 Main', postal_code: '200', is_default: false },
    { uuid: 'b1', company_uuid: companyB, name: 'Foreign', address: '3 Main', postal_code: '300', is_default: true },
  ];
  const calls = [];
  let users = 0, numbers = 0;
  function matches(row, where) {
    return Object.entries(where).every(([k,v]) => {
      if (v && typeof v === 'object') {
        if (Op.in in v) return v[Op.in].includes(row[k]);
        if (Op.ne in v) return row[k] !== v[Op.ne];
        if (Op.like in v) return String(row[k]).includes(v[Op.like].replaceAll('%',''));
      }
      return row[k] === v;
    });
  }
  const rowWrap = row => row && ({ ...row, update: async (changes, options) => {
    calls.push(['target.update', changes, options]);
    if (failWrite) throw new Error('simulated storage failure');
    Object.assign(row, Object.fromEntries(Object.entries(changes).filter(([,v]) => v !== undefined)));
    return row;
  } });
  const Site = {
    findOne: async options => { calls.push(['site.findOne', options]); return rowWrap(state.find(row => matches(row, options.where))); },
    findAndCountAll: async options => { calls.push(['site.list', options]); const rows = state.filter(row => matches(row, options.where)); return { rows: rows.slice(options.offset, options.offset + options.limit), count: rows.length }; },
    count: async options => state.filter(row => matches(row, options.where)).length,
    update: async (changes, options) => { calls.push(['site.update', options]); for (const row of state.filter(row => matches(row, options.where))) Object.assign(row, changes); },
    create: async (changes, options) => { calls.push(['site.create', options]); const row = {uuid: 'new', ...changes}; state.push(row); return row; },
    destroy: async options => { calls.push(['site.destroy', options]); state = state.filter(row => !matches(row, options.where)); },
  };
  let lockQueue = Promise.resolve();
  const sequelize = { transaction: fn => {
    const task = lockQueue.then(async () => { const backup = clone(state); try { return await fn({ LOCK: {UPDATE: 'UPDATE'} }); } catch (err) { state = backup; throw err; } });
    lockQueue = task.catch(() => {}); return task;
  } };
  const stubs = {
    '../helpers/responseHelper': {sendSuccess: (res, message, result, code=200) => res.status(code).json({success:true, data:{result}})},
    './BaseController': class {}, '../models/Site': Site,
    '../models/Company': {findOne: async options => { calls.push(['company.lock', options]); return {uuid:companyA}; }},
    '../models/DIDNumber': {count: async options => {calls.push(['number.count',options]); return numbers;}},
    '@/models/User': { count: async options => {calls.push(['user.count',options]); return users;}, findAndCountAll: async options => {calls.push(['user.list',options]); return {count:0,rows:[]};} },
    '../validators/SiteValidator': {validate: value => ({value})},
    sequelize: {Op}, '../responses/globalResponse': {SUCCESS:'ok',INSERT:'insert',UPDATE:'update'},
    '@/utils/paginate': {paginate: async (req, result, paging) => ({...result, ...paging})},
    '../config/database': {sequelize},
    '@/services/AdminScopeService': {callerContext: async () => ({callerRole:role,effective_scope:{level:role==='ADMIN'?'company':'location',location_uuids:allowed}}), person: async () => ({site_uuid:'a2'}),clearCache: () => {}},
  };
  const Controller = compile('overlay/src/controllers/SiteController.ts', stubs).default;
  const request = (uuid, body = {}) => ({auth:{uuid:'user-a',company_uuid:companyA}, params: uuid?{uuid}:{},body});
  const body = (overrides={}) => ({name:'Branch',address:'2 Main',postal_code:'200',state:'S',city:'C',country:'US',timezone:'UTC',...overrides});
  return {controller:new Controller(),request,body,state:()=>clone(state),calls,setUsers:n=>users=n,setNumbers:n=>numbers=n};
}

test('location updates never target another company', async () => {
  const h=siteHarness(); const before=h.state();
  await assert.rejects(h.controller.upsert(h.request('b1',h.body()),response()), {statusCode:404});
  assert.deepEqual(h.state(),before); assert.ok(h.calls.every(([kind])=>!['site.update','target.update','site.create'].includes(kind)));
});
test('location deletes never target another company', async () => {
  const h=siteHarness(); await assert.rejects(h.controller.rDelete(h.request('b1'),response()),{statusCode:404});
  assert.equal(h.state().length,3); assert.equal(h.calls.filter(x=>x[0]==='site.destroy').length,0);
});
test('duplicate lookup is tenant-scoped and excludes edited location',async()=>{
  const h=siteHarness(); await h.controller.upsert(h.request(null,h.body({name:'Foreign',address:'3 Main',postal_code:'300'})),response());
  assert.equal(h.state().filter(x=>x.name==='Foreign').length,2);
  const edited=siteHarness(); await edited.controller.upsert(edited.request('a2',edited.body()),response());
  assert.equal(edited.state().length,3);
});
test('duplicate in same company is refused on create and rename',async()=>{
  for (const uuid of [null,'a2']) { const h=siteHarness(); await assert.rejects(h.controller.upsert(h.request(uuid,h.body({name:'HQ',address:'1 Main',postal_code:'100'})),response()),{statusCode:422}); }
});
test('main-location change is tenant-local and transactional',async()=>{
  const h=siteHarness(); await h.controller.upsert(h.request('a2',h.body({is_default:'1'})),response());
  assert.deepEqual(h.state().filter(x=>x.is_default).map(x=>x.uuid),['a2','b1']);
  assert.ok(h.calls.find(x=>x[0]==='company.lock')[1].lock==='UPDATE');
  const broken=siteHarness({failWrite:true}); const before=broken.state();
  await assert.rejects(broken.controller.upsert(broken.request('a2',broken.body({is_default:true})),response()),/simulated storage failure/);
  assert.deepEqual(broken.state(),before);
});
test('concurrent default choices serialize to exactly one tenant default',async()=>{
  const h=siteHarness(); await Promise.all([
    h.controller.upsert(h.request('a2',h.body({is_default:1})),response()),
    h.controller.upsert(h.request('a1',h.body({name:'HQ',address:'1 Main',postal_code:'100',is_default:true})),response()),
  ]); assert.equal(h.state().filter(x=>x.company_uuid===companyA&&x.is_default).length,1);
});
test('clearing or deleting current default is refused',async()=>{
  const h=siteHarness(); await assert.rejects(h.controller.upsert(h.request('a1',h.body({name:'HQ',address:'1 Main',postal_code:'100',is_default:0})),response()),{statusCode:409});
  await assert.rejects(h.controller.rDelete(h.request('a1'),response()),{statusCode:409});
});
test('locations with people or phone numbers cannot be deleted',async()=>{
  for(const setter of ['setUsers','setNumbers']) {const h=siteHarness(); h[setter](1); await assert.rejects(h.controller.rDelete(h.request('a2'),response()),{statusCode:409}); assert.equal(h.state().length,3);}
});
test('empty secondary location can be deleted only within tenant predicate',async()=>{
  const h=siteHarness(); await h.controller.rDelete(h.request('a2'),response());
  assert.deepEqual(h.calls.find(x=>x[0]==='site.destroy')[1].where,{uuid:'a2',company_uuid:companyA});
});
test('Location Admin can edit assigned location only; lifecycle requires Company Admin',async()=>{
  const h=siteHarness({role:'MANAGER'}); await h.controller.upsert(h.request('a2',h.body()),response());
  for(const [uuid,body] of [['a1',h.body()],[null,h.body()],['a2',h.body({is_default:1})]]) await assert.rejects(h.controller.upsert(h.request(uuid,body),response()),{statusCode:403});
  await assert.rejects(h.controller.rDelete(h.request('a2'),response()),{statusCode:403});
});
test('Agent, Supervisor, Group Admin and unknown role cannot edit locations',async()=>{
  for(const role of ['AGENT','SUPERVISOR','SUB-ADMIN',null]) {const h=siteHarness({role}); await assert.rejects(h.controller.upsert(h.request('a2',h.body()),response()),{statusCode:403});}
});
test('location lists are scoped; page numbers use base ten and accept limit alias',async()=>{
  const h=siteHarness({role:'MANAGER'}); const res=response(); await h.controller.list(h.request(null,{limit:'200',page:'2',sort_col:'password',sort_dir:'DROP'}),res);
  const query=h.calls.find(x=>x[0]==='site.list')[1]; assert.equal(query.limit,200); assert.equal(query.offset,200); assert.deepEqual(clone(query.order),[['id','DESC']]);
  assert.deepEqual(query.where.uuid[Op.in],['a2']); assert.equal(query.where.company_uuid,companyA);
});
test('site user list requires scope, excludes password fields, and checks tenant',async()=>{
  const h=siteHarness({role:'MANAGER'}); await assert.rejects(h.controller.siteUserList(h.request(null,{site_uuid:'a1'}),response()),{statusCode:403});
  await h.controller.siteUserList(h.request(null,{site_uuid:'a2'}),response()); const q=h.calls.find(x=>x[0]==='user.list')[1];
  assert.equal(q.where.company_uuid,companyA); assert.ok(!q.attributes.includes('password')); assert.ok(q.attributes.includes('email'));
});

function mediaHarness({role='ADMIN',company=true,plan=true,used=0,roleFailure=false}={}) {
  const calls=[];
  class MediaApiError extends Error {}
  const stubs={
    '@/base/BaseController': {BaseController:class {}}, '@/base/ResponseModel':{ResponseModel:class {constructor(obj){Object.assign(this,obj);}}},
    '@/services/MediaApiService':{MediaApiError,MediaApiService:{callMediaApi:async (...args)=>{calls.push(['signer',...args]);return {data:{data:{result:{url:'https://storage.invalid/new',file_name:args[2].file_name,get_bucket_size:{total_size_gb:used}}}}};}}},
    '@/utils/commonUtils':{},axios:{},
    '@/models/Company':{findOne:async options=>{calls.push(['company',options]);return company?{uuid:companyA,plan_uuid:'plan',extra_storage_space:0}:null;}},
    '@/models/Plan':{findOne:async options=>{calls.push(['plan',options]);return plan?{free_storage:1}:null;}},
    '@/services/VideoApiService':{},'@/services/TenantApiService':{},'@/helpers/mediaOwnership':{},
    '@/services/RoleResolverService':{resolveCaller:async()=>{if(roleFailure)throw new Error('db failed');return {systemRole:role};}},
  };
  const {MediaController}=compile('overlay/src/controllers/Media/MediaController.ts',stubs);
  return {controller:new MediaController(),calls,request:(body={})=>({auth:{uuid:'user-a',company_uuid:companyA},body:{uuid:companyA,type:'profile',file_name:'me.png',...body}})};
}
test('cross-tenant signed uploads fail before any lookup or signing',async()=>{
  const h=mediaHarness(); const res=response(); await h.controller.getUploadSignedUrl(h.request({uuid:companyB}),res); assert.equal(res.statusCode,403);assert.equal(h.calls.length,0);
});
test('public upload requires user authentication even with internal-looking body',async()=>{
  const h=mediaHarness();const res=response();await h.controller.getUploadSignedUrl({body:{uuid:companyA,type:'profile',file_name:'x.png',internal:true}},res);assert.equal(res.statusCode,401);assert.equal(h.calls.length,0);
});
test('upload identity derived from auth; unexpected signing fields stripped',async()=>{
  const h=mediaHarness();const res=response();await h.controller.getUploadSignedUrl(h.request({uuid:undefined,bucket:'victim',path:'../victim'}),res);assert.equal(res.statusCode,200);
  assert.deepEqual(clone(h.calls.at(-1)[3]),{uuid:companyA,type:'profile',file_name:'me.png'});assert.deepEqual(h.calls.map(x=>x[0]),['company','plan','signer']);
});
test('invalid media type, traversal, other target user and non-image avatar never reach signer',async()=>{
  for(const body of [{type:'system'},{file_name:'../../recording.wav'},{file_name:'folder\\image.png'},{file_name:'x\u0000.png'},{user_uuid:'other-user'},{file_name:'script.svg'},{file_name:'file.pdf'}]) {
    const h=mediaHarness();const res=response();await h.controller.getUploadSignedUrl(h.request(body),res);assert.ok([403,422].includes(res.statusCode));assert.equal(h.calls.length,0);
  }
});
test('company logo requires resolved Company Admin, fails closed on role lookup',async()=>{
  for(const role of ['MANAGER','SUB-ADMIN','AGENT','SUPERVISOR',null]) {const h=mediaHarness({role});const res=response();await h.controller.getUploadSignedUrl(h.request({type:'company_logo'}),res);assert.equal(res.statusCode,403);assert.equal(h.calls.length,0);}
  const h=mediaHarness({roleFailure:true});const res=response();await h.controller.getUploadSignedUrl(h.request({type:'logo'}),res);assert.equal(res.statusCode,403);
});
test('Company Admin logo uses supported canonical category including legacy alias',async()=>{
  for(const type of ['logo','company_logo']) {const h=mediaHarness();const res=response();await h.controller.getUploadSignedUrl(h.request({type}),res);assert.equal(res.statusCode,200);assert.equal(h.calls.at(-1)[3].type,'company_logo');}
});
test('nonexistent company or plan is rejected before issuing any signed URL',async()=>{
  for(const options of [{company:false},{plan:false}]) {const h=mediaHarness(options);const res=response();await h.controller.getUploadSignedUrl(h.request(),res);assert.equal(res.statusCode,404);assert.equal(h.calls.some(x=>x[0]==='signer'),false);}
});
test('browser recording names are new objects; explicit machine path preserves recording names',async()=>{
  const h=mediaHarness();const req=h.request({type:'recording',file_name:'existing-call.wav'});await h.controller.getUploadSignedUrl(req,response());assert.notEqual(h.calls.at(-1)[3].file_name,'existing-call.wav');
  const internal=mediaHarness();await internal.controller.getInternalUploadSignedUrl({body:{uuid:companyA,type:'recording',file_name:'call.wav'}},response());assert.equal(internal.calls.at(-1)[3].file_name,'call.wav');
});
test('storage quota remains enforced for non-profile uploads',async()=>{
  const h=mediaHarness({used:2});const res=response();await h.controller.getUploadSignedUrl(h.request({type:'greeting',file_name:'hello.wav'}),res);assert.equal(res.statusCode,422);assert.ok(!JSON.stringify(res.body).includes('storage.invalid'));
});
test('media routes separate public/private uploads and preserve restricted secret playback',()=>{
  const routes=[];const router={use(){},post:(url,...h)=>routes.push({url,h}),get:(url,...h)=>routes.push({url,h}),delete(){}};
  const userUpload=()=>{},internalUpload=()=>{},auth=()=>{},privateAuth=()=>{};
  compile('overlay/src/routers/mediaRoute.ts',{
    express:{Router:()=>router},'../helpers/responseHelper':{catchErrors:fn=>fn},'@/controllers/Media/MediaController':{MediaController:class{getUploadSignedUrl=userUpload;getInternalUploadSignedUrl=internalUpload;}},
    '@/middlewares/PrivateCallAuth':{PrivateCallAuth:privateAuth},'@/middlewares/AuthMiddleware':auth,'@/middlewares/PermissionGuard':{RequirePermission:()=>()=>{}},'@/middlewares/AuditTrail':{AuditTrail:()=>()=>{},MEDIA_RULES:{}},
  });
  assert.deepEqual(routes.find(r=>r.url==='/upload/url').h,[auth,userUpload]);assert.deepEqual(routes.find(r=>r.url==='/direct/upload/url').h,[privateAuth,internalUpload]);
  const guard=routes.find(r=>r.url==='/direct/:uuid/:type/:file_name').h[0];const old=process.env.PRIVATE_CALL_SECRET;process.env.PRIVATE_CALL_SECRET='test-only-secret';
  try { for(const type of ['recording','voicemail','profile','mms','greeting','prompt']) {let passed=false;const res=response();guard({params:{type},headers:{authorization:'Bearer test-only-secret'}},res,()=>passed=true);assert.equal(passed,['greeting','prompt'].includes(type));} } finally {if(old===undefined)delete process.env.PRIVATE_CALL_SECRET;else process.env.PRIVATE_CALL_SECRET=old;}
});
test('site write routes force enforce mode regardless of environment',()=>{
  const routes=[]; const router={use(){},post:(url,...h)=>routes.push({url,h}),delete:(url,...h)=>routes.push({url,h})};const keys=[];
  compile('overlay/src/routers/siteRoute.ts',{
    express:{Router:()=>router},'../helpers/responseHelper':{catchErrors:fn=>fn},'../controllers/SiteController':class{},'../middlewares/AuthMiddleware':()=>{},
    '@/middlewares/AuditTrail':{AuditTrail:()=>()=>{},SITE_RULES:{}},'@/middlewares/PermissionGuard':{RequirePermission:(key,opts)=>{keys.push([key,opts]);return ()=>{};}},
  });
  routes.find(r=>r.url==='/upsert/:uuid?').h[1]({params:{uuid:'a2'}},response(),()=>{});
  assert.equal(keys.length,3);assert.ok(keys.every(([,options])=>options.mode==='enforce'));
});
test('frontend loads all pages, normalizes default booleans, and never returns partial failure',async()=>{
  const {loadCompanyLocations,isMainLocation}=compile('frontend-overlay/src/lib/company-location-list.ts');
  const first=Array.from({length:200},(_,i)=>({uuid:String(i)}));const calls=[];
  const result=await loadCompanyLocations(async body=>{calls.push(body);return {data:{data:{result:{rows:body.page===1?first:[{uuid:'200'}],totalPages:2}}}};});
  assert.equal(result.length,201);assert.equal(calls.length,2);assert.equal(calls[1].length,200);
  assert.ok([true,1,'1'].every(isMainLocation));assert.equal(isMainLocation('0'),false);
  await assert.rejects(loadCompanyLocations(async body=>{if(body.page===2)throw new Error('offline');return {data:{data:{result:{rows:first,totalPages:2}}}};}),/offline/);
});
test('legacy logos retain original folder; newly saved logos use canonical media type',()=>{
  const {buildStoredLogo,readStoredLogoType,logoMediaUrl}=compile('frontend-overlay/src/lib/company-logo.ts');
  const stored=buildStoredLogo('new.png');assert.equal(stored.version,2);assert.equal(stored.media_type,'company_logo');
  assert.equal(readStoredLogoType({company_logo:'old.png'}),'logo');assert.equal(readStoredLogoType({company_logo:{version:1,file_name:'old.png'}}),'logo');assert.equal(readStoredLogoType({company_logo:stored}),'company_logo');
  assert.match(logoMediaUrl({apiBaseUrl:'https://api.invalid',companyUuid:companyA,fileName:'new.png',mediaType:readStoredLogoType({company_logo:stored})}),/\/company_logo\/new.png$/);
});
