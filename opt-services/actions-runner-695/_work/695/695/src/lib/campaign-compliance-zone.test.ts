/* zoneCountryMismatch, run with node:test after bundling with esbuild:
 *
 *   npx esbuild src/lib/campaign-compliance-zone.test.ts --bundle --platform=node \
 *     --format=cjs --outfile=tests/campaign-compliance-zone.build.cjs \
 *     --external:node:test --external:node:assert
 *   node --test tests/campaign-compliance-zone.build.cjs
 *
 * It is a file of its own because its sibling campaign-compliance.test.ts is
 * written for vitest, which is not installed in this checkout (see
 * tests/vitest/README.md) and so cannot be run to prove a change.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zoneCountryMismatch } from './campaign-compliance';

test('a team zone outside the called country is warned about, not blocked', () => {
  /* 11 Sep: `progressive1` called +91 leads with a New York team zone. */
  const check = zoneCountryMismatch({
    timezone: 'America/New_York',
    countryName: 'India',
    countryZones: ['Asia/Kolkata'],
  });
  assert.ok(check);
  assert.equal(check.timezone, 'America/New_York');
  assert.equal(check.country, 'India');
  assert.match(check.text, /America\/New_York/);
  assert.match(check.text, /not a India timezone/);
  assert.match(check.text, /their local time/);
});

test('a team zone that belongs to the called country says nothing', () => {
  assert.equal(
    zoneCountryMismatch({
      timezone: 'Asia/Kolkata',
      countryName: 'India',
      countryZones: ['Asia/Kolkata'],
    }),
    null,
  );
  /* A country with several zones: any one of them is fine. */
  assert.equal(
    zoneCountryMismatch({
      timezone: 'America/Chicago',
      countryName: 'United States',
      countryZones: ['America/New_York', 'America/Chicago', 'America/Los_Angeles'],
    }),
    null,
  );
});

test('an unknown zone list or a half-answered wizard warns about nothing', () => {
  assert.equal(
    zoneCountryMismatch({ timezone: 'America/New_York', countryName: 'India', countryZones: [] }),
    null,
  );
  assert.equal(
    zoneCountryMismatch({ timezone: '', countryName: 'India', countryZones: ['Asia/Kolkata'] }),
    null,
  );
  assert.equal(
    zoneCountryMismatch({
      timezone: 'Asia/Kolkata',
      countryName: '',
      countryZones: ['Asia/Kolkata'],
    }),
    null,
  );
  assert.equal(zoneCountryMismatch({}), null);
});
