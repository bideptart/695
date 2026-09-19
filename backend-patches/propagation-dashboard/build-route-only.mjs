import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
const project = '/home/ucaas/mycountrymobile-web';
const out = path.join(project,'backend-patches/propagation-dashboard/projection-web-rollout');
const index = './index-y1igkHHx.js';
const entry = path.join(project,'src/pages/admin-settings/company/company-change-log.tsx');
const local = {
 '@/lib/change-log': path.join(project,'src/lib/change-log.ts'),
 '@/lib/propagation-audit-api': path.join(project,'src/lib/propagation-audit-api.ts'),
};
// Export names verified against the live route's imports and call sites.
const shims = {
 react: `import {r} from '${index}'; export const useMemo=r.useMemo,useState=r.useState;`,
 'react/jsx-runtime': `import {j} from '${index}'; export const jsx=j.jsx,jsxs=j.jsxs,Fragment=j.Fragment;`,
 '@tanstack/react-query': `export {a as useQuery} from '${index}';`,
 'lucide-react': `export {H as History} from './history-CRQhmrQM.js';`,
 '@/components/ui/button': `export {B as Button} from '${index}';`,
 '@/components/ui/input': `export {a0 as Input} from '${index}';`,
 '@/components/custom/loader': `export {L as default} from '${index}';`,
 '@/services/api': `export {er as listAuditLog} from '${index}';`,
 '@/services/api/axios': `export {au as apiClient} from '${index}';`,
 '@/lib/company-settings-api': `export {P as unwrapResult,eo as listSections,ep as isListResult,eq as sectionHistory,S as isEndpointAbsent} from '${index}';`,
 '@/lib/ip-allowlist': `export {a as migrateLegacyAllowlist} from './ip-allowlist-Dm2_FopF.js';`,
 './section-heading': `export {S as SectionHeading} from './section-actions-CvfQR72q.js';`,
 './section-actions': `export {B as BackButton} from './section-actions-CvfQR72q.js';`,
};
const external = [index,'./history-CRQhmrQM.js','./ip-allowlist-Dm2_FopF.js','./section-actions-CvfQR72q.js'];
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files = [entry,...Object.values(local)];
const sourceHashes = Object.fromEntries(files.map((file)=>[file,hash(file)]));
fs.mkdirSync(out,{recursive:true});
const output = path.join(out,'company-change-log-Bdn-L6Va.js');
const result = await build({ entryPoints:[entry],outfile:output,bundle:true,format:'esm',platform:'browser',target:'es2020',jsx:'automatic',minify:true,metafile:true,plugins:[{
 name:'reuse-live-dashboard-dependencies',setup(builder){
  builder.onResolve({filter:/.*/},args=>{
   if (external.includes(args.path)) return {path:args.path,external:true};
   if (args.path in shims) return {path:args.path,namespace:'live-shim'};
   if (args.path in local) return {path:local[args.path]};
   if (args.path===entry) return {path:entry};
   throw new Error(`Unexpected dependency; refusing to publish unrelated code: ${args.path}`);
  });
  builder.onLoad({filter:/.*/,namespace:'live-shim'},args=>({contents:shims[args.path],loader:'js'}));
 }
}]});
for (const file of files) if(hash(file)!==sourceHashes[file]) throw new Error('Source changed during build');
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({built_at:new Date().toISOString(),sourceHashes,output_sha256:hash(output),expected_index_sha256:'a908125b2676dca37fdad75e7e5eadd3b04fbebebd3d579b2c6803bc2751ddc1',expected_route_sha256:'fddf1f41a91936d0df4991a0a64c97ab6599ff771f81779d81b007a2493ca27b',external,metafile:result.metafile},null,2));
console.log(JSON.stringify({output,sha256:hash(output),source_files:files.length,reused_production_dependencies:external}));
