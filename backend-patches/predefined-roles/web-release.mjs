import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const project='/home/ucaas/mycountrymobile-web', live='/home/mycountrymobile-web/dist';
const [mode,release]=process.argv.slice(2);
if (!['build','publish'].includes(mode) || !release?.startsWith(project+'/node_modules/.cache/role-release.')) throw new Error('Invalid release arguments');
const sha = data => createHash('sha256').update(data).digest('hex');
const fileHash = file => sha(fs.readFileSync(file));
function fingerprint() {
 const hash=createHash('sha256');
 const visit=relative=>{
  const absolute=path.join(project,relative);
  if(!fs.existsSync(absolute))return;
  for(const entry of fs.readdirSync(absolute,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
   const child=path.join(relative,entry.name);
   if(entry.isDirectory())visit(child);
   else if(entry.isFile())hash.update(child).update(fs.readFileSync(path.join(project,child)));
  }
 };
 visit('src');visit('public');
 for(const file of ['index.html','vite.config.ts','package.json','package-lock.json','tsconfig.json','tsconfig.app.json'])hash.update(file).update(fs.readFileSync(path.join(project,file)));
 return hash.digest('hex');
}
function config(root) {
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const entry=html.match(/<script[^>]*src="([^"]+)"/)?.[1];
 if(!entry)throw new Error('Missing entry script');
 const js=fs.readFileSync(path.join(root,entry),'utf8');
 return Object.fromEntries([...js.matchAll(/(VITE_[A-Z_]+):("(?:[^"\\]|\\.)*"|void 0|true|false)/g)].map(m=>[m[1],m[2]]));
}
const stage=path.join(release,'dist'), recordFile=path.join(release,'build.json');
if(mode==='build'){
 const record={started:new Date().toISOString(),source:fingerprint(),previousIndex:fileHash(live+'/index.html')};
 const result=spawnSync(process.execPath,[project+'/node_modules/vite/bin/vite.js','build','--outDir',stage],{cwd:project,stdio:'inherit'});
 const previous=config(live), built=result.status===0?config(stage):{};
 const keys=[...new Set([...Object.keys(previous),...Object.keys(built)])];
 Object.assign(record,{finished:new Date().toISOString(),exitCode:result.status,sourceUnchanged:record.source===fingerprint(),
  changedConfigKeys:keys.filter(key=>previous[key]!==built[key]),comparedConfigKeys:keys.length});
 fs.writeFileSync(recordFile,JSON.stringify(record,null,2));
 if(result.status!==0||!record.sourceUnchanged||record.changedConfigKeys.length)throw new Error('Build or verification failed; do not publish');
 console.log(JSON.stringify(record)); 
}else{
 const record=JSON.parse(fs.readFileSync(recordFile,'utf8'));
 const verify=()=>{
  if(record.exitCode!==0||!record.sourceUnchanged||record.changedConfigKeys.length||fingerprint()!==record.source)throw new Error('Source differs from verified build');
  if(fileHash(live+'/index.html')!==record.previousIndex)throw new Error('Another release is now live; do not overwrite');
 };
 verify();
 fs.copyFileSync(live+'/index.html',release+'/previous-index.html',fs.constants.COPYFILE_EXCL);
 const copy=relative=>{
  for(const entry of fs.readdirSync(path.join(stage,relative),{withFileTypes:true})){
   const child=path.join(relative,entry.name),src=path.join(stage,child),dest=path.join(live,child);
   if(entry.isDirectory()){fs.mkdirSync(dest,{recursive:true});copy(child);}
   else if(entry.isFile()&&child!=='index.html'){
    if(fs.existsSync(dest)&&fileHash(dest)!==fileHash(src))throw new Error('Refusing to overwrite existing nonmatching asset: '+child);
    if(!fs.existsSync(dest))fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL);
    if(fileHash(dest)!==fileHash(src))throw new Error('Asset verification failed');
   }
  }
 };
 copy('');
 verify();
 const owner=fs.statSync(live+'/index.html'),temp=live+'/.index-predefined-roles.tmp';
 fs.copyFileSync(stage+'/index.html',temp,fs.constants.COPYFILE_EXCL);
 fs.chmodSync(temp,0o644);fs.chownSync(temp,owner.uid,owner.gid);
 verify();fs.renameSync(temp,live+'/index.html');
 const deployed={published:new Date().toISOString(),indexHash:fileHash(live+'/index.html'),previousIndex:record.previousIndex,source:record.source,oldAssetsRetained:true};
 fs.writeFileSync(release+'/deployment.json',JSON.stringify(deployed,null,2));
 console.log(JSON.stringify(deployed));
}
