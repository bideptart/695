import { readFileSync } from 'node:fs';
import { resolveScriptNodes, scriptTokensUsed, scriptValuesFromCall } from './src/script-variables';

/* Every call script that exists on the platform today, run through the
   resolver: none of them uses a placeholder yet, so every one must come back
   byte for byte identical. A feature that quietly rewrites existing scripts
   would be worse than no feature. */
const scripts = JSON.parse(readFileSync('./real-scripts.json', 'utf8')) as Array<any>;
const values = scriptValuesFromCall({ customerName: 'Priya Sharma', agentName: 'Sam Taylor', companyName: 'Northwind' });
let fail = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++; };

ok(scripts.length > 0, `read ${scripts.length} real scripts from the platform`);
let changed = 0;
for (const row of scripts) {
  const before = JSON.stringify(row.script);
  const after = JSON.stringify(resolveScriptNodes(row.script, values));
  if (before !== after) { changed++; console.log('   changed:', row.name, before.slice(0, 120)); }
}
ok(changed === 0, 'every existing script renders exactly as it does today');
ok(scripts.every((row) => scriptTokensUsed(row.script).length === 0), 'none of them uses a placeholder yet, as expected');

/* And the same scripts with a placeholder added resolve correctly. */
const sample = JSON.parse(JSON.stringify(scripts[0].script));
sample[0].children[0].text = 'Hello {{Customer.FirstName}}, ' + sample[0].children[0].text;
const out: any = resolveScriptNodes(sample, values);
ok(out[0].children[0].text.startsWith('Hello Priya, '), `a placeholder added to a real script resolves: "${out[0].children[0].text.slice(0, 60)}"`);
console.log(fail ? `FAILURES: ${fail}` : 'ALL PASS');
process.exit(fail ? 1 : 0);
