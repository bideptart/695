/* The reference platform is never named in code. COMMON-RULES: "never write a
 * competitor's name in code, comments, UI text, branch names or commit
 * messages ('the reference platform' is the phrase)." Audit defect D-4 found
 * 49 added lines that did, including an exported identifier and a type literal.
 *
 * The hard part is that this product's own on-screen keypad is also called a
 * dialpad, in ~150 files of origin/main, and that word is ordinary English for
 * a telephone keypad. So the detector looks only at forms that can only be the
 * company: its help-centre domain, the DIALPAD_SOURCES identifier, the
 * verified-dialpad literal, and the capitalised proper noun used in prose.
 * `dialpad-context.tsx`, `<Dialpad />` and `DIALPAD_MANDATORY_PERMISSION_...`
 * are the keypad and are left alone.
 *
 * docs/ is exempt: the audit, the register and the research notes have to be
 * able to say what was compared against what.
 */

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const AREAS = ['src', 'tests', 'scripts', 'backend-patches'];
const EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.cjs', '.mjs', '.py', '.sh',
  '.css', '.json', '.lua']);

let pass = 0;
const failures = [];
const check = (name, fn) => {
  try {
    fn();
    pass += 1;
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  }
};

function walk(dir) {
  const found = [];
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      found.push(...walk(full));
    } else if (entry.isFile() && EXT.has(path.extname(entry.name))) {
      found.push(full);
    }
  }
  return found;
}

/* Forms that cannot be the keypad. */
const NAMES_THE_COMPANY = [
  { what: 'help-centre domain', re: /dialpad\.com/i },
  { what: 'DIALPAD_SOURCES identifier', re: /\bDIALPAD_SOURCES\b/ },
  { what: "'verified-dialpad' literal", re: /verified-dialpad/ },
  /* The proper noun in prose. `\bDialpad\b` does not match DialpadProvider,
     dialpad-context or <DialpadGlobalOverlay>, because those continue with a
     letter or a hyphen-lowercase. It does match "Dialpad ships ...". */
  { what: 'the name as a standalone proper noun', re: /\bDialpad\b/ },
];

const offences = (text) =>
  NAMES_THE_COMPANY.filter(({ re }) => re.test(text)).map(({ what }) => what);

/* ------------------------------------------------ controls, run FIRST */

check('CONTROL: the detector sees the domain', () => {
  assert.ok(offences('see help.dialpad.com/docs/x').length > 0);
});

check('CONTROL: the detector sees the proper noun in prose', () => {
  assert.ok(offences(' * Dialpad ships five fixed admin access types').length > 0);
});

check('CONTROL: the detector sees the exported identifier', () => {
  assert.ok(offences('export const DIALPAD_SOURCES = {').length > 0);
});

check('NEGATIVE CONTROL: the keypad vocabulary is not an offence', () => {
  const keypad = [
    "import { useDialpad } from '@/context/dialpad-context';",
    'const DIALPAD_MANDATORY_PERMISSION_PROMPTS = [];',
    "const TERMINAL_DIALPAD_SESSION_STATUSES = new Set(['ended']);",
    'export default DialpadGlobalOverlay;',
    '<div className="dialpad-mini-frame" />',
  ].join('\n');
  assert.deepStrictEqual(offences(keypad), [],
    'the keypad component vocabulary was flagged — the detector is too broad '
    + 'and would fail on ~150 files origin/main already ships');
});

check('NEGATIVE CONTROL: the sanctioned phrase is not an offence', () => {
  assert.deepStrictEqual(offences('the reference platform ships this ON'), []);
});

/* ------------------------------------------------------------ the sweep */

/* Pre-existing on origin/main when D-4 was filed, 21 Sep 2026 — every one
 * checked against origin/main, not assumed. Two kinds:
 *
 *   the keypad component literally named `Dialpad` (the icon name, the
 *   component, the "Dialpad Permissions" label). The proper-noun rule cannot
 *   tell that apart from the company by reading one line, and this is the
 *   honest limit of a static check.
 *
 *   genuine company references in comments, and TWO CUSTOMER-VISIBLE UI
 *   STRINGS in company-policies.tsx ("Keep indefinitely (Dialpad default)" and
 *   "Like Dialpad, content is kept indefinitely by default"). Those are worse
 *   than anything D-4 found. They are reported to the coordinator rather than
 *   edited here: this lane did not write them, they are in main, and one
 *   builder owns a file.
 *
 * The list may only shrink. */
const INHERITED_FROM_MAIN = new Set([
  // the keypad component, not the company
  'src/assets/icons/icon.tsx',
  'src/assets/icons/index.tsx',
  'src/assets/icons/type.ts',
  'src/components/dialpad/dialpad-global-overlay.tsx',
  'src/components/dialpad/index.tsx',
  'src/context/dialpad-context.tsx',
  'src/pages/phone/console/index.tsx',
  'src/pages/phone/console/use-console-call.ts',
  'src/pages/phone/index.tsx',
  // this file has to spell the forms it looks for
  'tests/reference-platform-naming-test.cjs',
  // the company, in main already
  'src/lib/pending-number-purchases.ts',
  'src/lib/plan-compare.ts',
  'src/lib/product-plans.ts',
  'src/lib/workday-permissions.ts',
  'src/pages/admin-settings/company/company-policies.tsx',
  'tests/addons.build.cjs',
  'tests/plan-compare-test.cjs',
  'tests/product-plans-live.build.cjs',
  'tests/product-plans.build.cjs',
  'tests/queue-alerts-test.cjs',
  'backend-patches/blocked-numbers/README.md',
  'backend-patches/default-api/CompanySettingsReadGuard.dist.js',
  'backend-patches/invites/web.patch',
  'backend-patches/sheet-remediation-20260918/source-before-vite.sha256',
]);

const files = AREAS.flatMap((area) => walk(path.join(ROOT, area)));

check('there are files to sweep at all', () => {
  assert.ok(files.length >= 500,
    `only ${files.length} files found — the sweep is looking in the wrong place`);
});

const hits = [];
for (const file of files) {
  const rel = path.relative(ROOT, file);
  const found = offences(fs.readFileSync(file, 'utf8'));
  if (found.length) hits.push({ rel, found });
}

const fresh = hits.filter(({ rel }) => !INHERITED_FROM_MAIN.has(rel));
const remaining = hits.filter(({ rel }) => INHERITED_FROM_MAIN.has(rel));

check('no code file names the reference platform', () => {
  assert.deepStrictEqual(fresh.map((h) => `${h.rel}  (${h.found.join(', ')})`), [],
    'use "the reference platform" instead:\n    '
    + fresh.map((h) => `${h.rel}  (${h.found.join(', ')})`).join('\n    '));
});

/* The six D-4 files by name, so a regression names itself. */
for (const rel of [
  'src/lib/contact-center-roles.ts',
  'src/lib/role-model.ts',
  'src/lib/person-transfer.ts',
  'src/lib/voicemail-pin-policy.ts',
  'tests/contact-center-roles-test.cjs',
  'tests/role-model-test.cjs',
]) {
  check(`D-4: ${rel} is clean`, () => {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.deepStrictEqual(offences(text), []);
    assert.ok(!/dialpad/i.test(text),
      'the name survives in some other casing');
  });
}

check('D-4: the renamed identifier and literal are the ones in use', () => {
  const lib = fs.readFileSync(path.join(ROOT, 'src/lib/contact-center-roles.ts'), 'utf8');
  assert.ok(/export const REFERENCE_SOURCES\b/.test(lib), 'REFERENCE_SOURCES is not exported');
  assert.ok(/'verified-reference'/.test(lib), "'verified-reference' is not used");
  const spec = fs.readFileSync(path.join(ROOT, 'tests/contact-center-roles-test.cjs'), 'utf8');
  assert.ok(/REFERENCE_SOURCES/.test(spec), 'the test still imports the old name');
});

console.log(`reference-platform-naming: ${pass} passed, ${failures.length} failed `
  + `(${files.length} files swept)`);
console.log(`  inherited backlog still open: ${remaining.length} of `
  + `${INHERITED_FROM_MAIN.size} files, pre-existing on origin/main`);
if (failures.length) {
  for (const line of failures) console.error(`  FAIL ${line}`);
  process.exit(1);
}
