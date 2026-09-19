const fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto'), { execFileSync } = require('node:child_process');
const root = '/var/www/prod';
const files = [
 ['video-identity-consumer/src/server.js', 'backend-patches/non-ai-propagation/video-consumer/src/server.js', 'ace22532e560b9e51ac9d11c44818571ef10a52c9c993f5f389f207cc6cc0e12'],
 ['campaign-identity-consumer/src/server.js', 'backend-patches/non-ai-propagation/campaign-consumer/src/server.js', '76370c13bbff706127872f1089bc5a686acce8c16134cb5de0d28e4458411db3'],
 ['video-identity-consumer/src/projectionVerification.js', 'backend-patches/non-ai-propagation/video-consumer/src/projectionVerification.js', null],
 ['campaign-identity-consumer/src/projectionVerification.js', 'backend-patches/non-ai-propagation/campaign-consumer/src/projectionVerification.js', null],
 ['default-api/dist/services/PropagationAuditService.js', 'backend-patches/propagation-dashboard/projection-rollout/PropagationAuditService.js', '5ed1a2340ed8fbc9d5155c0bbddce305350c525aac55b5b9fd2a2a11b5799925'],
 ['default-api/dist/services/ProjectionVerificationService.js', 'backend-patches/propagation-dashboard/projection-rollout/ProjectionVerificationService.js', null],
];
const stage = process.argv[2];
if (!stage?.startsWith('/root/deploy-projection-verification-')) throw new Error('invalid staging directory');
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for (const [target, source, preimage] of files) {
 const file = path.join(root, target);
 if (preimage ? !fs.existsSync(file) || hash(file) !== preimage : fs.existsSync(file)) throw new Error(`live file changed: ${target}`);
 execFileSync(process.execPath, ['--check', path.join(stage, source)]);
}
const backup = fs.mkdtempSync('/var/backups/unified-projection-verification-');
for (const [target, , preimage] of files) if (preimage) { fs.mkdirSync(path.dirname(path.join(backup,target)),{recursive:true}); fs.copyFileSync(path.join(root,target),path.join(backup,target)); }
const services = ['video-identity-consumer', 'campaign-identity-consumer', 'default-api'];
const restart = () => { for (const service of services) execFileSync('pm2',['restart',service],{stdio:'ignore'}); };
try {
 // Copy every module before restarting any consumer. No data/schema mutation.
 for (const [target, source] of files) {
  const destination = path.join(root,target), temp = `${destination}.projection-install-tmp`;
  fs.copyFileSync(path.join(stage,source),temp,fs.constants.COPYFILE_EXCL); fs.chmodSync(temp,0o644); fs.renameSync(temp,destination);
  if (hash(destination) !== hash(path.join(stage,source))) throw new Error(`installed hash mismatch ${target}`);
 }
 restart();
 execFileSync('pm2',['save'],{stdio:'ignore'});
 console.log(JSON.stringify({backup,installed:files.map(([target])=>({target,sha256:hash(path.join(root,target))})),restarted:services}));
} catch (error) {
 for (const [target, , preimage] of files) if (preimage) fs.copyFileSync(path.join(backup,target),path.join(root,target));
 // New additive modules may remain unused after restoring the entrypoints.
 restart(); throw error;
}
