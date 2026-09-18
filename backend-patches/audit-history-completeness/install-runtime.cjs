const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const release=path.resolve(__dirname,'../..');
const root='/var/www/prod';
const hash=p=>fs.existsSync(p)?crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'):null;
const files=[
 ['default-api/dist/routers/auditRoute.js','backend-patches/default-api/audit-trail/routers/auditRoute.js','8252e2955fa689e6bff40c04a63c4b2c750e63b5ed83e45f822c603cb1ba33af'],
 ['default-api/dist/controllers/CentralAuditHistoryController.js','backend-patches/default-api/audit-trail/controllers/CentralAuditHistoryController.js',null],
 ['default-api/dist/services/CentralAuditHistoryService.js','backend-patches/default-api/audit-trail/services/CentralAuditHistoryService.js',null],
 ['tenant-api/dist/repositories/CompanySettingsRepository.js','backend-patches/audit-history-completeness/tenant-api/dist/repositories/CompanySettingsRepository.js','b72ba224d57b34e09ee0c84875ec2ba622c7cb64acaf939ee292a30bdf93ebff'],
 ['tenant-api/dist/helpers/auditRedaction.js','backend-patches/audit-history-completeness/tenant-api/dist/helpers/auditRedaction.js',null],
];
for(const [dest,source,before] of files){if(hash(path.join(root,dest))!==before)throw Error('Runtime changed: '+dest);if(!hash(path.join(release,source)))throw Error('Missing release: '+source);}
if(hash(path.join(root,'default-api/dist/helpers/auditRedaction.js'))!=='114ec1846c8d6521cf44e06f362c4aa0b5416a661961312b25105d87db48dc8a')throw Error('Redaction dependency changed');
const backup=fs.mkdtempSync('/var/backups/unified-audit-history-'),manifest=[];
// Dependencies before their readers. Running workers retain the previous loaded modules until reload.
for(const [dest,source,before] of [...files].reverse()){
 const target=path.join(root,dest),input=path.join(release,source);
 if(hash(target)!==before)throw Error('Runtime changed during install: '+dest);
 if(before){const saved=path.join(backup,dest);fs.mkdirSync(path.dirname(saved),{recursive:true});fs.copyFileSync(target,saved);}
 const temp=target+'.audit-install-'+process.pid;fs.copyFileSync(input,temp);fs.chmodSync(temp,0o644);fs.renameSync(temp,target);
 manifest.push({path:dest,before,after:hash(target)});
}
fs.writeFileSync(path.join(backup,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(JSON.stringify({backup,files:manifest.length}));
