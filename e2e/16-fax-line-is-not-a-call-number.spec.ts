import { expect, test, type Page } from '@playwright/test';
import {
  FAX_NUMBER_ROW,
  UNROUTED_NUMBER_ROW,
  VOICE_NUMBER_ROW,
  mockApi,
  signedIn,
} from './support/api-mock';

/*
 * A fax line is not a call number.
 *
 * It sends and receives faxes and takes no calls, so it must not be offered
 * wherever the company's numbers are turned into a choice of number to call
 * from, ring or text. This reads one of those places as an admin would, with
 * voice numbers beside the fax lines so the list is shown to still work. The
 * rules themselves - which rows are fax lines, a person's own numbers without
 * their fax line, a queue refusing one, whether any number could be the main
 * number - are proved without a browser in tests/number-labels-test.cjs and
 * tests/queue-numbers-test.cjs.
 */

const SPARE_FAX_ROW = {
  ...FAX_NUMBER_ROW,
  uuid: 'did-fax-0002',
  did_number: '+16145550123',
  did_name: 'Spare fax',
  user_uuid: null,
  owner_type: null,
  owner_uuid: null,
  User: null,
};

const digitsIn = async (page: Page, locator: ReturnType<Page['locator']>) =>
  (await locator.innerText()).replace(/\D/g, '');
const digitsOf = (number: string) => number.replace(/\D/g, '');

test('the number picker for a person does not offer a fax line', async ({ page }) => {
  const api = await mockApi(page, {
    fax: {},
    numbers: [FAX_NUMBER_ROW, SPARE_FAX_ROW, VOICE_NUMBER_ROW, UNROUTED_NUMBER_ROW],
  });
  await signedIn(page);
  await page.goto('/admin-settings/people');
  await page.getByRole('button', { name: /actions for Grace Hopper/i }).click();
  await page.getByRole('menuitem', { name: 'Assign a number' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(/Grace Hopper/);
  /* The voice numbers are there to be chosen... */
  await expect.poll(async () => digitsIn(page, dialog)).toContain(digitsOf(VOICE_NUMBER_ROW.did_number));
  const shown = await digitsIn(page, dialog);
  expect(shown).toContain(digitsOf(UNROUTED_NUMBER_ROW.did_number));
  /* ...and neither fax line is: not the one somebody holds, and not the spare
     one, which is unassigned and would otherwise look free to give out. */
  expect(shown).not.toContain(digitsOf(FAX_NUMBER_ROW.did_number));
  expect(shown).not.toContain(digitsOf(SPARE_FAX_ROW.did_number));
  expect(api.count('/api/did/assign-did')).toBe(0);
});
