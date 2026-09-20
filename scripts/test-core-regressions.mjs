import { mkdtempSync, mkdirSync, copyFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Never trust checked-in generated test bundles. Compile the current source
// into an isolated fixture so concurrent builds cannot overwrite each other.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = mkdtempSync(join(tmpdir(), 'unified-core-regressions-'));
const tests = join(scratch, 'tests');
mkdirSync(tests);
symlinkSync(join(root, 'src'), join(scratch, 'src'), 'dir');
const run = (program, args) => {
  const result = spawnSync(program, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed (${result.status ?? result.signal})`);
};

try {
  for (const name of ['product-plans', 'product-plans-live', 'plan-catalogue', 'plan-compare', 'pricing-cards', 'save-confirmed-dnd', 'incoming-alert-visibility', 'person-profile-fields', 'company-settings-save', 'account-record-save', 'personal-greetings-payload', 'build-env-contract']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }

  /* Modules that do NOT live in src/lib, or that pull in @/lib/utils on their
     way past. The account-page save builders are the reason: proving that
     saving one section cannot erase another means running each page's REAL
     payload builder, and three of them sit beside their screen rather than in
     lib. Two extra esbuild flags make them loadable under plain node —
     tests/browser-globals-stub.js for the `Audio` and `window` that utils
     touches at import time, and an empty `import.meta.env`, which is undefined
     in a CommonJS bundle and is read by getEnv() the moment utils loads.
     Neither flag is applied to the list above, so nothing already passing here
     changes shape. */
  for (const [name, entry] of [
    ['preferences-payload', 'src/pages/settings/general/preferences-payload.ts'],
    ['profile-update-payload', 'src/pages/settings/basic-info/profile-update-payload.ts'],
    ['call-forwarding-record', 'src/lib/call-forwarding-record.ts'],
    ['account-section-isolation', 'src/lib/account-section-isolation.ts'],
    ['notification-settings-payload', 'src/lib/notification-settings-payload.ts'],
  ]) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      entry, '--bundle', '--platform=node', '--format=cjs',
      '--inject:tests/browser-globals-stub.js',
      '--define:import.meta.env={}',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }

  for (const name of ['plans-fixture.json', 'product-plans-live-fixture.json', 'product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'company-settings-save-test.cjs', 'account-record-save-test.cjs', 'personal-greetings-payload-test.cjs', 'build-env-contract-test.cjs', 'account-section-isolation-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
  }
  for (const name of ['product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'company-settings-save-test.cjs', 'account-record-save-test.cjs', 'personal-greetings-payload-test.cjs', 'build-env-contract-test.cjs', 'account-section-isolation-test.cjs']) {
    run(process.execPath, [join(tests, name)]);
  }
  console.log('Core regression gate passed against freshly compiled source.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // This exact directory was created by mkdtemp above and holds only our outputs.
  rmSync(scratch, { recursive: true, force: true });
}
