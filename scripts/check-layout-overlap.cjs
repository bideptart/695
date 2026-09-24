#!/usr/bin/env node
/* Is any text on a screen drawn on top of other text?
 *
 * WHY THIS EXISTS - 24 September 2026.
 * A flex item may be shrunk below its own content. On the department editor's
 * Settings & Permissions step the settings block was a flex item carrying
 * `min-h-0`, which removes the automatic minimum that would have stopped it, so
 * the flex algorithm squashed it to ZERO height and its rows were painted
 * straight over the Open/Closed panel beneath them. `tsc`, eslint and every
 * static render pass on that markup: the defect only exists as boxes on a page.
 *
 * So this renders the real screens to HTML, loads them with the app's own
 * stylesheet in headless Chromium, and reports any two pieces of text that
 * overlap. Rects alone would lie - content scrolled out of a panel still
 * reports its full box - so every rect is intersected with its scrolling
 * ancestors first (tests/layout-overlap-probe.js).
 *
 * It needs two things this repository does not carry, which is why it is a
 * script and not part of `npm run test:core`:
 *   * a Chromium build (playwright's, or any), via --chromium or CHROMIUM
 *   * the app's compiled CSS, via --css (default: the deployed stylesheet)
 *
 *   node scripts/check-layout-overlap.cjs
 *   node scripts/check-layout-overlap.cjs --css dist/assets/index-*.css
 *
 * Exit 0 = nothing overlaps. Exit 1 = something does, and it is named.
 * Every screen is also measured with `shrink-0` stripped out of the markup: that
 * CONTROL must report overlaps, or a clean run proves nothing.
 */
'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCREENS = ['department', 'call-queue', 'ivr-menu'];

const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : fallback;
};

const CHROMIUM = arg('chromium', process.env.CHROMIUM
  || '/root/.cache/ms-playwright/chromium-1187/chrome-linux/chrome');
const CSS = arg('css', '/home/mycountrymobile-web/dist/assets/index-DIyKWhHZ.css');
const PLAYWRIGHT = arg('playwright', process.env.PLAYWRIGHT_MODULES
  || '/root/.npm/_npx/5fdb855d8f7e0fd1/node_modules');

for (const [what, where] of [['Chromium', CHROMIUM], ['the stylesheet', CSS]]) {
  if (!fs.existsSync(where)) {
    console.error(`REFUSED: ${what} is not at ${where}. Nothing was measured.`);
    console.error('Pass --chromium / --css, or build the app first. A skipped check is not a pass.');
    process.exit(2);
  }
}
try {
  require.resolve('playwright', { paths: [PLAYWRIGHT] });
} catch {
  console.error(`REFUSED: playwright is not under ${PLAYWRIGHT}. Pass --playwright.`);
  process.exit(2);
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-layout-'));
process.on('exit', () => { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} });

const run = (program, args, env) => {
  const result = spawnSync(program, args, { cwd: ROOT, stdio: 'inherit', env: Object.assign({}, process.env, env || {}) });
  if (result.status !== 0) throw new Error(`${program} failed (${result.status ?? result.signal})`);
};

/* The same compile the closed-hours test uses, so the screens under measurement
   are the real ones with only the browser-only modules stubbed. */
const bundle = path.join(scratch, 'render.cjs');
run(path.join(ROOT, 'node_modules/.bin/esbuild'), [
  'tests/layout-overlap.render.tsx', '--bundle', '--platform=node', '--format=cjs',
  '--jsx=automatic', '--log-level=error',
  '--loader:.css=empty', '--loader:.svg=text', '--loader:.json=json', '--loader:.png=text',
  '--loader:.webp=text', '--loader:.jpg=text', '--loader:.jpeg=text', '--loader:.gif=text',
  '--loader:.mp3=text', '--loader:.mp4=text', '--loader:.wav=text', '--loader:.woff=text',
  '--loader:.woff2=text', '--loader:.ttf=text',
  '--inject:./tests/closed-hours-stubs/browser-globals.js',
  '--alias:@/services/api/axios=./src/services/api/axios',
  '--alias:@/components/ui/dialog=./tests/closed-hours-stubs/dialog.tsx',
  '--alias:@/hooks/use-user=./tests/closed-hours-stubs/use-user.cjs',
  '--alias:@/services/api=./tests/closed-hours-stubs/api.cjs',
  '--alias:@=./src', '--define:import.meta.env={}',
  `--outfile=${bundle}`,
]);

fs.copyFileSync(CSS, path.join(scratch, 'live.css'));
for (const screen of SCREENS) {
  run(process.execPath, [bundle, screen, path.join(scratch, `${screen}.html`)], { TZ: 'Asia/Kolkata' });
}

const probe = fs.readFileSync(path.join(ROOT, 'tests/layout-overlap-probe.js'), 'utf8');
const driver = path.join(scratch, 'drive.cjs');
fs.writeFileSync(driver, `
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const SCREENS = ${JSON.stringify(SCREENS)};
const probe = ${JSON.stringify(probe)};
/* The dialog these steps live in is about 1000px wide and does not grow with
   the window: a step taller than it must scroll, not overlap. */
const page_for = (body) => '<!doctype html><html><head><meta charset="utf-8">'
  + '<link rel="stylesheet" href="live.css"></head><body class="mcm-page">'
  + '<div id="dialog" style="width:1000px;height:640px;margin:20px;display:flex;flex-direction:column;overflow:hidden;background:#fff">'
  + body + '</div></body></html>';
(async () => {
  const browser = await chromium.launch({ executablePath: ${JSON.stringify(CHROMIUM)} });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  let failed = 0, blind = 0;
  for (const screen of SCREENS) {
    const body = fs.readFileSync(path.join(__dirname, screen + '.html'), 'utf8');
    for (const mode of ['fixed', 'control']) {
      const markup = mode === 'control' ? body.split('shrink-0 ').join('') : body;
      const file = path.join(__dirname, 'page-' + screen + '-' + mode + '.html');
      fs.writeFileSync(file, page_for(markup));
      await page.goto('file://' + file);
      await page.addScriptTag({ content: probe });
      await page.waitForTimeout(120);
      const pairs = await page.evaluate(() => window.__mcmOverlaps('#dialog'));
      if (mode === 'fixed') {
        console.log((pairs.length ? '  FAIL  ' : '  ok    ') + screen + ': ' + pairs.length + ' overlapping text pairs');
        pairs.slice(0, 5).forEach((p) => console.log('          "' + p.a + '"  over  "' + p.b + '"  (' + p.overlap + ')'));
        if (pairs.length) failed += 1;
      } else if (pairs.length === 0) {
        blind += 1;
        console.log('        (' + screen + ' control found nothing - this screen never had a shrinkable block)');
      } else {
        console.log('        (' + screen + ' control: ' + pairs.length + ' pairs without shrink-0, so the check can fail)');
      }
    }
  }
  await browser.close();
  if (blind === SCREENS.length) {
    console.log('\\nEVERY control was clean, so this run proves nothing. Look before believing it.');
    process.exit(2);
  }
  console.log(failed ? '\\nFAIL' : '\\nPASS - no text is drawn over other text on these screens.');
  process.exit(failed ? 1 : 0);
})();
`);

const result = spawnSync(process.execPath, [driver], {
  cwd: scratch, stdio: 'inherit',
  env: Object.assign({}, process.env, { NODE_PATH: PLAYWRIGHT }),
});
process.exit(result.status === null ? 1 : result.status);
