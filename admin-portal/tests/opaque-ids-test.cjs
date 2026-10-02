/* An id is an opaque key.
 *
 * Three live plans (Starter, Professional, Ultimate - 71 companies are on
 * them) have ids of GUID shape with letters outside hex. A screen that checks
 * an id against the shape of a GUID, parses it, trims it or folds its case
 * refuses or mangles a real plan. So the Number stock, Fax lines and company
 * plan screens keep every id the server sends as the exact string it came as
 * (BackOffice/words.ts, knownId), compare it only with ===, and send it back
 * unchanged.
 *
 * This reads the source of those screens and fails if any of it validates,
 * parses or tidies an id. What each module does with such an id is tested
 * beside the module: stock-test, fax-lines-test, company-overview-test.
 */
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- no screen checks, parses or tidies an id ---');
/* None of the three screens' source checks, parses or case-folds an id. */
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'src', 'components');
const files = [];
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
  const full = path.join(dir, e.name);
  if (e.isDirectory()) walk(full); else if (/\.(ts|tsx)$/.test(e.name)) files.push(full);
});
['BackOffice', 'DIDInventory', 'FaxLines', 'CompanyPlanDetails', path.join('UserInfo', 'Screens', 'PlanDetails')].forEach((d) => walk(path.join(src, d)));
const code = files.map((f) => ({ f: path.relative(src, f), text: fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '') }));
const none = (name, pattern) => {
  const hits = code.filter((c) => pattern.test(c.text)).map((c) => c.f);
  t(`${name}${hits.length ? ' - found in ' + hits.join(', ') : ''}`, hits.length === 0);
};
t('the screens\' source was found to look through', code.length >= 15 && code.every((c) => c.text.length > 0));
/* The controls: each pattern below does find what it is looking for. */
t('control: the patterns find a GUID check when there is one',
  /\.uuid\(\s*\)/.test('yup.string().uuid()') && /isUuid|isUUID|uuidValidate|from ["\']uuid["\']/.test('import { validate } from "uuid"')
  && /\[0-9a-f|\[a-f0-9|\[0-9A-F|\[A-F0-9|\\da-f/i.test('/^[0-9a-f-]{36}$/i') && /\{8\}-|\{36\}/.test('/^[0-9a-f-]{36}$/i')
  && /knownText\([^)]*(uuid|_id\b|\.id\b)/i.test('knownText(row.plan_uuid)')
  && /(uuid|Uuid|_id)\b[^;\n]{0,40}\.(toLowerCase|toUpperCase|trim)\(/.test('const key = row.plan_uuid.toLowerCase();'));
none('no yup or zod .uuid() on an id', /\.uuid\(\s*\)/);
none('no isUUID', /isUuid|isUUID|uuidValidate|from ["\']uuid["\']/);
none('no pattern of hex digits', /\[0-9a-f|\[a-f0-9|\[0-9A-F|\[A-F0-9|\\da-f/i);
none('no GUID-length pattern', /\{8\}-|\{36\}/);
none('no id is read as tidy-able text', /knownText\([^)]*(uuid|_id\b|\.id\b)/i);
none('no id is case-folded or trimmed', /(uuid|Uuid|_id)\b[^;\n]{0,40}\.(toLowerCase|toUpperCase|trim)\(/);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
