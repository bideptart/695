/* The fax test run that the portal shows at /admin-settings/fax-test-run.
 *
 * Three things can go wrong with a page that is generated, committed and then
 * shown to people:
 *
 *   it drifts      somebody edits the cases and forgets to rebuild, so the
 *                  site shows last month's plan
 *   it says too    it is read by any administrator of any company on the
 *   much           staging site: no person's name, no key, no token, and no
 *                  full phone number (the platform's own test line is named
 *                  by its last four digits)
 *   it shows where a plan that says "pay with a real card" must not appear on
 *   it should not  a production site
 *
 * Run from the repository root (the core gate does). Rebuild the bundle first:
 *   npx esbuild src/lib/fax-test-run.ts --bundle --platform=node --format=cjs --outfile=tests/fax-test-run.build.cjs
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { testRunAllowedOn, wrapTestRunPage } = require('./fax-test-run.build.cjs');

let passed = 0;
let failed = 0;
const check = (name, ok, detail) => {
  if (ok) { passed += 1; return; }
  failed += 1;
  console.error(`FAIL ${name}${detail ? `\n     ${detail}` : ''}`);
};

const root = process.cwd();
const committed = path.join(root, 'src', 'pages', 'admin-settings', 'fax-test-run', 'page.generated.html');
const builder = path.join(root, 'scripts', 'fax-test-run', 'build.mjs');
const page = fs.readFileSync(committed, 'utf8');

/* ---- it has not drifted from its sources ---------------------------------- */
{
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'fax-test-run-'));
  try {
    const out = path.join(scratch, 'page.html');
    const built = spawnSync(process.execPath, [builder, out], { cwd: root, encoding: 'utf8' });
    check('the generator runs', built.status === 0, built.stderr);
    const fresh = built.status === 0 ? fs.readFileSync(out, 'utf8') : '';
    check(
      'the committed page is what the sources build',
      fresh === page,
      'run: node scripts/fax-test-run/build.mjs   and commit src/pages/admin-settings/fax-test-run/page.generated.html',
    );
    const again = path.join(scratch, 'again.html');
    spawnSync(process.execPath, [builder, again], { cwd: root });
    check('two builds are identical (nothing dated or random in it)', fs.existsSync(again) && fs.readFileSync(again, 'utf8') === fresh);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/* ---- it is a fragment, self-contained, and ours --------------------------- */
check('it carries no document tags of its own', !/<!doctype|<html|<head[\s>]|<body[\s>]/i.test(page));
check('it has a title', /<title>695 Fax Test Run<\/title>/.test(page));
{
  const loaded = [...page.matchAll(/<(?:script|link|img|iframe|object|embed)\b[^>]*\b(?:src|href)="(https?:[^"]+)"/gi)].map((m) => m[1]);
  const foreign = loaded.filter((url) => !url.startsWith('https://fonts.googleapis.com/'));
  check('nothing is loaded from elsewhere but the typeface', foreign.length === 0, foreign.join(', '));
  check('no script is loaded from anywhere', !/<script\b[^>]*\bsrc=/i.test(page));
}

/* ---- it says no more than it may ------------------------------------------ */
{
  const numbers = [...new Set(page.match(/\+1\d{10}\b/g) || [])];
  check('no full phone number, the platform test line included', numbers.length === 0, numbers.join(', '));
  check('the test line is named by its last four digits', /test fax line \(its number ends 9495\)|test fax line \(ending 9495\)/.test(page));
  const secrets = page.match(/\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|\bwhsec_[A-Za-z0-9]{8,}|\bKEY[0-9A-F]{16,}_[A-Za-z0-9]{8,}|Bearer\s+[A-Za-z0-9._-]{20,}/g);
  check('no key or token', !secrets, secrets && `${secrets.length} found`);
  const ids = page.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi);
  check('no account, person or record id', !ids, ids && `${ids.length} found`);
  check('no person or customer named', !/sushil|yadav|neel\s+sahani/i.test(page));
  check('no e-mail address', !/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(page.replace(/@media|@font-face|@supports|@keyframes/g, '')));
}

/* ---- the plan is still the plan ------------------------------------------- */
{
  const cases = [...new Set(page.match(/\b(?:SET|PS|LIC|ADD|NUM|PRM|SND|MON|RCV|HIS|COV|TWO|MOB|OUT|REG|CAL|BO|OPS|SIG)-\d{2}\b/g) || [])];
  check('it holds the cases', cases.length >= 80, `${cases.length} case ids found`);
  check('the case that lowers the allowance has the one that restores it', cases.includes('MON-02') && cases.includes('MON-10'));
  check('it warns that payments are real', /real money|Real payment/i.test(page));
}

/* ---- where it may be shown ------------------------------------------------ */
check('shown on staging', testRunAllowedOn({ environment: 'staging' }) === true);
check('shown where the site does not say what it is', testRunAllowedOn(null) === true && testRunAllowedOn(undefined) === true && testRunAllowedOn({}) === true);
check('not shown on production', testRunAllowedOn({ environment: 'production' }) === false);
check('not shown on production, however it is spelt', ['Production', ' PRODUCTION ', 'prod', 'main'].every((environment) => testRunAllowedOn({ environment }) === false));
check('a branch name alone does not close it', testRunAllowedOn({ branch: 'main', environment: 'staging' }) === true);

/* ---- the document put around it ------------------------------------------- */
{
  const light = wrapTestRunPage('<p>x</p>', 'light');
  const dark = wrapTestRunPage('<p>x</p>', 'dark');
  check('a whole document, once', light.startsWith('<!doctype html>') && (light.match(/<html\b/g) || []).length === 1 && light.includes('<p>x</p>'));
  check('it follows the portal theme', /<html[^>]*data-theme="light"/.test(light) && /<html[^>]*data-theme="dark"/.test(dark));
  check('an unknown theme is light, never an attribute of its own making', /data-theme="light"/.test(wrapTestRunPage('', '"><script>')) && !wrapTestRunPage('', '"><script>').includes('"><script>'));
  check('search engines are told to stay out', /name="robots" content="noindex, nofollow"/.test(light));
  check('links do not tell other sites where they came from', /name="referrer" content="no-referrer"/.test(light));
}

console.log(`fax-test-run: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
