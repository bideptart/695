'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const api = process.argv[2];
const apply = process.argv.includes('--apply');
if (!api || !path.isAbsolute(api)) throw new Error('Pass an explicit API directory');
const target = path.join(api,'dist/controllers/Roles/index.js');
const original = fs.readFileSync(target,'utf8');
const marker = 'UNIFIED_PREDEFINED_ROLES_V1';
if (original.includes(marker)) { console.log('already patched'); process.exit(0); }
let content = original;
const replace = (needle, value) => {
  if (content.split(needle).length !== 2) throw new Error('Expected exactly one matching runtime anchor');
  content = content.replace(needle, value);
};
replace('class RolesController extends BaseController_1.default {',
  'const PredefinedRoles = require("../../services/PredefinedRoleService.cjs"); // '+marker+'\nclass RolesController extends BaseController_1.default {');
replace('const { uuid, name, role_uuid, permission, description } = req.body;',
  'const { uuid, name, role_uuid, permission, description } = req.body;\n' +
  '            if (PredefinedRoles.keyForRole(company_uuid, uuid)) return res.status(403).json({success:false,message:"Predefined roles cannot be changed. Duplicate this role to customise it."});');
replace('const removed = yield CustomRole_1.default.destroy({ where: { uuid, company_uuid } });',
  'if (PredefinedRoles.keyForRole(company_uuid, uuid)) return res.status(403).json({success:false,message:"Predefined roles cannot be deleted."});\n' +
  '            const removed = yield CustomRole_1.default.destroy({ where: { uuid, company_uuid } });');
replace('const { plan_uuid, company_uuid } = req.auth;\n                let { limit = 25,',
  'const { plan_uuid, company_uuid } = req.auth;\n' +
  '                const identity = yield RoleResolverService_1.default.resolveIdentity(req.auth, company_uuid);\n' +
  '                if (["ADMIN","MANAGER","SUB-ADMIN"].includes(identity.systemRole)) { try { yield PredefinedRoles.ensure(company_uuid); } catch (error) { if (error.code !== "ROLE_PLAN_UNAVAILABLE") throw error; console.warn("[predefined-roles] Company plan not ready; provisioning deferred"); } }\n' +
  '                let { limit = 25,');
replace('type: "custom",\n                    }));',
  'type: "custom",\n                        predefined_key: PredefinedRoles.keyForRole(company_uuid, record.uuid),\n                    }));');
replace('const paginatedData = combined.slice(offset, offset + limit);',
  'const preferred = ["full-access","people-admin","reports-and-monitoring","call-flow-builder","agent"];\n' +
  '                combined.sort((a,b) => { const rank = row => row.predefined_key ? preferred.indexOf(row.predefined_key) : 99; return rank(a)-rank(b); });\n' +
  '                const paginatedData = combined.slice(offset, offset + limit);');
new (require('node:vm').Script)(content);
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
if (apply) {
  const backup = target+'.before-predefined-roles-'+Date.now();
  fs.copyFileSync(target, backup, fs.constants.COPYFILE_EXCL);
  const stat = fs.statSync(target);
  const temp = target+'.predefined-roles-new';
  fs.writeFileSync(temp, content, {flag:'wx',mode:stat.mode});
  fs.chownSync(temp, stat.uid, stat.gid);
  if (fs.readFileSync(target,'utf8') !== original) throw new Error('Runtime changed during patch');
  fs.renameSync(temp,target);
  console.log(JSON.stringify({applied:true,backup,before:sha(original),after:sha(content)}));
} else console.log(JSON.stringify({fits:true,before:sha(original),after:sha(content)}));
