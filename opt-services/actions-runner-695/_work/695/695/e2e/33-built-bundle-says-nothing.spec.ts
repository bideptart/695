import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/*
 * A built bundle has no console.log, console.info or console.debug in it.
 *
 * The portal's source has several hundred of them, many written to watch a
 * response or a session object go by - and a response carries the request it
 * answered, with the session token in its Authorization header. Five were
 * printing the token on success paths on 2 Oct 2026. So the build removes all
 * three (vite.config.ts tells the minifier they are calls with no effect), and
 * this reads the files the browser is actually sent and fails if one is still
 * there - a line written as `() => console.log(x)`, whose value is used, would
 * survive the minifier, and so would a build made without the setting.
 *
 * It reads the build these browser tests run against (`dist/`, served by
 * `vite preview`), so it is the bundle a deploy would publish that is checked,
 * not a copy made for the test. console.warn and console.error stay: what
 * they may be handed is checked in source (tests/console-safety-test.cjs).
 *
 * Not checked: files under public/ that are copied into the build as they
 * are (the vendored meeting library in dist/scripts, the widget packs). They
 * are other people's code, are never handed one of the portal's responses,
 * and are not touched by the build.
 */

const BUNDLE = path.resolve('dist', 'assets');
const SILENCED = /\bconsole\s*\.\s*(log|info|debug)\s*\(/g;

test('the built bundle has no console.log, console.info or console.debug call left in it', async () => {
  expect(fs.existsSync(BUNDLE), `no build at ${BUNDLE}: run "vite build" first`).toBe(true);
  const scripts = fs.readdirSync(BUNDLE).filter((name) => /\.(js|mjs)$/.test(name));
  expect(scripts.length, 'the build has scripts in it').toBeGreaterThan(10);

  const left: string[] = [];
  for (const name of scripts) {
    const text = fs.readFileSync(path.join(BUNDLE, name), 'utf8');
    for (const match of text.matchAll(SILENCED)) {
      const at = match.index ?? 0;
      left.push(`${name}: …${text.slice(Math.max(0, at - 40), at + 80).replace(/\s+/g, ' ')}…`);
    }
  }
  expect(left, `${left.length} console call(s) survived the build:\n${left.slice(0, 20).join('\n')}`).toEqual([]);
});

test('the control: the check does find such a call when one is there, and the build still reports faults', async () => {
  /* The pattern is not fooled into silence by a minifier's spacing. */
  for (const planted of ['console.log("x",e)', 'console .info(e)', 'x&&console.debug(e)', 'return console.log(a)']) {
    expect([...planted.matchAll(SILENCED)].length, planted).toBe(1);
  }
  expect([...'console.warn(e);console.error(e);consoleXlog(e);myconsole.logger(e)'.matchAll(SILENCED)].length).toBe(0);

  /* warn and error are kept: a fault in the field still says so. */
  const scripts = fs.readdirSync(BUNDLE).filter((name) => /\.(js|mjs)$/.test(name));
  const kept = scripts.filter((name) => /\bconsole\.(warn|error)\(/.test(fs.readFileSync(path.join(BUNDLE, name), 'utf8')));
  expect(kept.length, 'console.warn and console.error are still in the build').toBeGreaterThan(0);
});

test('nothing is printed to the console by signing in and opening a screen that the build was told to keep quiet about', async ({ page }) => {
  const { mockApi, signedIn, TOKEN } = await import('./support/api-mock');
  const said: string[] = [];
  page.on('console', (message) => said.push(`${message.type()}: ${message.text()}`));
  await mockApi(page, { fax: { threads: 3, faxesPerThread: 2 } });
  await signedIn(page);
  await page.goto('/inbox');
  await expect(page.getByText('Fax number')).toBeVisible();
  await page.locator('.mcm-row').first().click();
  await expect(page.getByTestId('fax-doc-name').first()).toBeVisible();

  expect(said.filter((line) => /^(log|info|debug):/.test(line)), 'console.log/info/debug lines printed by the built portal').toEqual([]);
  expect(said.filter((line) => line.includes(TOKEN)), 'console lines carrying the session token').toEqual([]);
});
