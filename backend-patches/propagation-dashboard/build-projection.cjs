const fs = require('node:fs');
const path = require('node:path');
const ts = require('/home/ucaas/UCAAS/mcm-repos/default-api/node_modules/typescript');
const output = path.join(__dirname, 'projection-rollout');
fs.mkdirSync(output, { recursive: true });
for (const name of ['ProjectionVerificationService', 'PropagationAuditService']) {
  const result = ts.transpileModule(fs.readFileSync(path.join(__dirname, 'backend', `${name}.ts`), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true }, reportDiagnostics: true,
  });
  if (result.diagnostics.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(result.diagnostics, { getCurrentDirectory: () => __dirname, getCanonicalFileName: (x) => x, getNewLine: () => '\n' }));
  fs.writeFileSync(path.join(output, `${name}.js`), result.outputText);
}
