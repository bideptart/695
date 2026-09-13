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
