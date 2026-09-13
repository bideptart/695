import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { savedDialMethodForUpsert } from '@/lib/campaign-dial-mode';

/* The mode a save may write.
 *
 * The rule itself is exercised in src/lib/campaign-dial-mode.test.ts. This
 * file proves the two things about the mapper that the rule cannot: that the
 * payload is built FROM the rule, and that the fallback which used to sit on
 * that line is gone.
 *
 * It reads the source rather than calling buildCampaignUpsertPayload because
 * the mapper's import chain reaches `import.meta.env`, which exists under Vite
 * and not under a plain Node test runner. Making it importable would mean
 * changing how the production bundle reads its API host - too much risk for a
 * test - so the wiring is asserted instead, and the behaviour separately.
 */

const mapperSource = readFileSync(
  fileURLToPath(new URL('./campaign-mappers.ts', import.meta.url)),
  'utf8',
);

test('the upsert payload takes its mode from the saved-mode rule', () => {
  assert.match(mapperSource, /dialMethod: savedDialMethodForUpsert\(\{/);
  assert.match(mapperSource, /isEdit: Boolean\(selectedCampaignId\)/);
  assert.match(mapperSource, /savedDialMethod: existingDialMethod/);
});

test('the old Preview fallback is gone from the payload', () => {
  /* `dialMethod: dialMethod || formValues?.dialMethod || DIALER_TYPE.PREVIEW`
     is what turned an edit made before the campaign record arrived into a
     conversion to Preview. */
  assert.doesNotMatch(mapperSource, /dialMethod:\s*dialMethod\s*\|\|/);
});

/* And the rule the mapper now calls, on the live campaign it was written for:
   "Sajid kapadia", saved PREDICTIVE, whose edit wizard opened on Preview. */
test('an edit on a predictive campaign still saves it as predictive', () => {
  assert.equal(
    savedDialMethodForUpsert({
      isEdit: true,
      savedDialMethod: 'PREDICTIVE',
      chosenDialMethod: 'PREVIEW',
      formDialMethod: 'PREVIEW',
    }),
    'PREDICTIVE',
  );
});

test('an edit with no mode in hand writes no mode at all', () => {
  assert.equal(savedDialMethodForUpsert({ isEdit: true }), '');
});

/* W7, 13 Sep: how long an answered customer waits for an agent.
 *
 * The value rides under `settings`, NOT under `dialerSetting`. That is not a
 * style choice: campaign-api's dialerSetting is a strict mongoose subdocument
 * and drops a key it does not name, silently, with a 200 back to the browser -
 * so a field put there would look saved and never be. `settings` is free-form
 * on both the campaign and the queue, and campaign-api copies it verbatim onto
 * the campaign's own queue, which is the record the switch router reads its
 * campaign timings from.
 *
 * Asserted against the source for the same reason as the test above: the
 * mapper's import chain reaches import.meta.env, which a plain Node test
 * runner does not have. The behaviour of the numbers themselves is proven in
 * src/lib/campaign-customer-wait.test.ts. */

test('the wait is sent under settings, where the server will actually keep it', () => {
  assert.match(
    mapperSource,
    /customer_wait_seconds: clampCustomerWait\(\s*formValues\?\.settings\?\.customer_wait_seconds,\s*\)/,
  );
  /* And not under dialerSetting, where it would be dropped on save. */
  assert.doesNotMatch(mapperSource, /dialerSetting\?\.customer_wait_seconds/);
});

test('and it is read back from settings, defaulting only when nothing was saved', () => {
  assert.match(
    mapperSource,
    /customer_wait_seconds:\s*readCustomerWait\(settings\?\.customer_wait_seconds\) \?\? CUSTOMER_WAIT_RANGE\.default/,
  );
});

test('the wait is always clamped on the way out, so a stale value cannot reach the switch', () => {
  assert.match(mapperSource, /customer_wait_seconds: clampCustomerWait\(/);
});
