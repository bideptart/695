import { expect, test, type Page } from '@playwright/test';
import {
  FAX_NUMBER_ROW,
  UNROUTED_NUMBER_ROW,
  VOICE_NUMBER_ROW,
  mockApi,
  refusal,
  signedIn,
} from './support/api-mock';

/*
 * A fax line in Admin settings > Numbers.
 *
 * A fax line is a number bought for one person to send and receive faxes on.
 * It takes no calls, so it has no call routing, and it is not forwarded
 * anywhere - its faxes arrive in that person's Inbox. The first one on the
 * live site was drawn as a voice number with everything missing: a yellow
 * "Not routed" badge beside the blue FAX one, "--" under Forwarded to, "None"
 * under Features although the row said `features: ["fax"]`, and no actions.
 *
 * Every test here has an ordinary number beside the fax line, because the fix
 * must not have changed what the table says about those.
 */

/* What an admin's plan lets them do to a number, as on the live account. */
const NUMBER_ACTIONS = {
  set_forwarding: true,
  update_forwarding: true,
  remove_forwarding: true,
  release: true,
};

const RELEASE_PATH = `/api/did/delete-did/${FAX_NUMBER_ROW.did_number}`;

type Options = Parameters<typeof mockApi>[1];

const openNumbers = async (page: Page, options: Options = {}, path = '/admin-settings/numbers/all') => {
  const api = await mockApi(page, {
    fax: {},
    numberActions: NUMBER_ACTIONS,
    numbers: [FAX_NUMBER_ROW, VOICE_NUMBER_ROW, UNROUTED_NUMBER_ROW],
    ...options,
  });
  await signedIn(page);
  await page.goto(path);
  return api;
};

/* Rows are found by their label, which is the one cell that is plain text. */
const rowOf = (page: Page, label: string) => page.locator('tbody tr', { hasText: label });
const faxRow = (page: Page) => rowOf(page, 'Fax DID');
const action = (row: ReturnType<typeof rowOf>, name: string) => row.getByRole('button', { name, exact: true });

test('a fax line is not called "Not routed", and a voice number with no routing still is', async ({ page }) => {
  await openNumbers(page);

  await expect(faxRow(page)).toContainText('FAX');
  await expect(faxRow(page)).not.toContainText('Not routed');

  /* The badge still does its job for the numbers it was written for. */
  await expect(rowOf(page, 'Spare DID')).toContainText('Not routed');
  await expect(rowOf(page, 'Main DID')).not.toContainText('Not routed');
  await expect(page.getByText('Not routed', { exact: true })).toHaveCount(1);
});

test('the fax row says whose Inbox its faxes go to, and that it does fax', async ({ page }) => {
  await openNumbers(page);
  const row = faxRow(page);

  await expect(row).toContainText('Grace Hopper');
  await expect(row.getByTestId('fax-destination')).toHaveText("Faxes go to Grace Hopper's Inbox");
  await expect(row).not.toContainText('--');

  /* Features: the row carries ["fax"], and that is what is shown. The column
     is found by its heading (drawn in capitals by the stylesheet, so compared
     without regard to case) rather than by counting cells. */
  const headings = await page.locator('thead th').allTextContents();
  const column = headings.findIndex((text) => text.trim().toLowerCase() === 'features');
  expect(column).toBeGreaterThan(-1);
  await expect(row.locator('td').nth(column)).toHaveText('Fax');

  /* The voice numbers beside it record nothing, and still say so. */
  await expect(rowOf(page, 'Main DID').locator('td').nth(column)).toHaveText('Not recorded');
});

test('the fax row offers a label and a release, and nothing that belongs to a voice number', async ({ page }) => {
  await openNumbers(page);
  const row = faxRow(page);

  await expect(action(row, 'Edit Label')).toBeVisible();
  await expect(action(row, 'Release Number')).toBeVisible();
  await expect(row.getByRole('button')).toHaveCount(2);

  for (const name of [
    'Assign Number',
    'Swap Number',
    'Remove Assignment',
    'Set Forwarding',
    'Update Forwarding',
    'Remove Forwarding',
    'Make main number',
  ]) {
    await expect(action(row, name)).toHaveCount(0);
  }
  /* Nor the inline links that do the same things from inside a cell. */
  await expect(row).not.toContainText('Assign to extension');
  await expect(row).not.toContainText('Set Forwarding');

  /* CONTROL: the voice numbers keep theirs. */
  const routed = rowOf(page, 'Main DID');
  for (const name of ['Update Forwarding', 'Remove Forwarding', 'Edit Label', 'Make main number', 'Release Number']) {
    await expect(action(routed, name)).toBeVisible();
  }
  const spare = rowOf(page, 'Spare DID');
  for (const name of ['Set Forwarding', 'Assign Number', 'Make main number', 'Release Number']) {
    await expect(action(spare, name)).toBeVisible();
  }
});

test('releasing a fax line warns that it goes back to the carrier for good, and then does it', async ({ page }) => {
  const api = await openNumbers(page);
  await action(faxRow(page), 'Release Number').click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Release fax number');
  await expect(dialog).toContainText(`Release ${FAX_NUMBER_ROW.did_number}?`);
  await expect(dialog).toContainText('gives the fax number back to the carrier');
  await expect(dialog).toContainText('cannot be undone');
  await expect(dialog).toContainText('cannot be recovered');
  await expect(dialog).toContainText('Grace Hopper will no longer be able to send or receive faxes on it');
  /* A voice number is kept for 30 days. Nothing of the kind is promised here. */
  await expect(dialog).not.toContainText('30 days');
  await expect(dialog).not.toContainText('Released tab');
  /* And it is not held up on "remove the assignment first": a fax line is
     always somebody's. */
  await expect(dialog).not.toContainText('You must remove the assignment');

  expect(api.count('/api/did/delete-did')).toBe(0);
  await dialog.getByRole('button', { name: 'Release fax number' }).click();
  await expect.poll(() => api.count(RELEASE_PATH)).toBe(1);
  expect(api.calls.find((call) => call.url.endsWith(RELEASE_PATH))?.method).toBe('DELETE');
});

test('cancelling the release sends nothing', async ({ page }) => {
  const api = await openNumbers(page);
  await action(faxRow(page), 'Release Number').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  expect(api.count('/api/did/delete-did')).toBe(0);
});

test('a release the carrier refuses is reported as NOT released', async ({ page }) => {
  const api = await openNumbers(page, {
    refuse: { [RELEASE_PATH]: refusal('HTTP 404: Not Found', undefined, 422) },
  });
  await action(faxRow(page), 'Release Number').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Release fax number' }).click();
  await expect.poll(() => api.count(RELEASE_PATH)).toBe(1);

  const said = page.getByText(/was NOT released/);
  await expect(said).toHaveCount(1);
  await expect(said).toContainText(FAX_NUMBER_ROW.did_number);
  await expect(said).toContainText('still on your account');
  await expect(said).toContainText('HTTP 404: Not Found');
});

test('a voice number that is still routed cannot be released, as before', async ({ page }) => {
  await openNumbers(page);
  await action(rowOf(page, 'Main DID'), 'Release Number').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('You must remove the assignment or forwarding before releasing this number.');
  await expect(dialog.getByRole('button', { name: 'Confirm' })).toBeDisabled();
});

test('a fax line can be given a label, saved to its own column and nowhere else', async ({ page }) => {
  const api = await openNumbers(page);
  await action(faxRow(page), 'Edit Label').click();

  const dialog = page.getByRole('dialog');
  const input = dialog.getByRole('textbox').first();
  await expect(input).toHaveValue('Fax DID');
  /* The footnote that is true of a voice number's label is not shown for this. */
  await expect(dialog).not.toContainText('call handling');

  await input.fill('Accounts fax');
  await dialog.getByRole('button', { name: 'Save label' }).click();

  await expect.poll(() => api.count(`/api/did/${FAX_NUMBER_ROW.uuid}`)).toBe(1);
  expect(api.lastBody(`/api/did/${FAX_NUMBER_ROW.uuid}`)).toEqual({ did_name: 'Accounts fax' });
  /* Never the call-handling write: that would put routing on a fax line. */
  expect(api.count('/api/did/call-forwarding')).toBe(0);
});

test('a fax line nobody holds says so, and is not offered to be assigned', async ({ page }) => {
  await openNumbers(page, {
    numbers: [
      { ...FAX_NUMBER_ROW, user_uuid: null, owner_type: null, owner_uuid: null, User: null },
      VOICE_NUMBER_ROW,
    ],
  });
  const row = faxRow(page);
  await expect(row.getByTestId('fax-destination')).toHaveText('Not assigned to anyone, so its faxes reach no Inbox');
  await expect(row).toContainText('Nobody');
  await expect(row).not.toContainText('Assign to extension');
  await expect(action(row, 'Assign Number')).toHaveCount(0);
  await expect(row).not.toContainText('Not routed');
  await expect(action(row, 'Release Number')).toBeVisible();
});

test('the call coverage audit does not count a fax line as a number that drops calls', async ({ page }) => {
  await openNumbers(page, {}, '/admin-settings/numbers/coverage');

  /* The voice number in use is audited... */
  await expect(page.getByText(VOICE_NUMBER_ROW.did_number)).toBeVisible();
  /* ...and the fax line is not there to be "fixed" with call handling. */
  await expect(page.getByText(FAX_NUMBER_ROW.did_number)).toHaveCount(0);
  await expect(page.getByText(/of 1 would drop a call/)).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test('the table scrolls sideways inside itself and the page does not', async ({ page }) => {
    await openNumbers(page);
    await expect(faxRow(page)).toBeVisible();

    const pageOverflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
    expect(pageOverflow).toBe(0);

    const table = await page.locator('.table-scroll').first().evaluate((el) => ({
      wider: el.scrollWidth - el.clientWidth > 1,
      overflowX: getComputedStyle(el).overflowX,
      right: el.getBoundingClientRect().right,
    }));
    expect(table.wider).toBe(true);
    expect(['auto', 'scroll']).toContain(table.overflowX);
    expect(table.right).toBeLessThanOrEqual(360 + 1);

    /* The actions at the far end of the row can be scrolled to and used. */
    const release = action(faxRow(page), 'Release Number');
    await release.scrollIntoViewIfNeeded();
    await release.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('cannot be recovered');
    const box = await dialog.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360 + 1).toBe(true);
  });
});
