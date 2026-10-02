import { expect, test, type Page } from '@playwright/test';
import {
  FAX_NUMBER_ROW,
  ME_UUID,
  OTHER_UUID,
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

test('the fax row offers a change of owner, a label and a release, and nothing that belongs to a voice number', async ({ page }) => {
  await openNumbers(page);
  const row = faxRow(page);

  await expect(action(row, 'Reassign fax line')).toBeVisible();
  await expect(action(row, 'Edit Label')).toBeVisible();
  await expect(action(row, 'Release Number')).toBeVisible();
  await expect(row.getByRole('button')).toHaveCount(3);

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

test('releasing a fax line says what now happens, and then does it', async ({ page }) => {
  const api = await openNumbers(page);
  await action(faxRow(page), 'Release Number').click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Release fax number');
  await expect(dialog).toContainText(`Release ${FAX_NUMBER_ROW.did_number}?`);
  /* Who loses the line, and when. */
  await expect(dialog).toContainText('Grace Hopper loses this fax line at once and can no longer send or receive faxes on it');
  /* What happens to the number: kept 30 days, restorable, then gone. */
  await expect(dialog).toContainText('kept for 30 days');
  await expect(dialog).toContainText('bring it back from the Released tab');
  await expect(dialog).toContainText('it comes back unassigned');
  await expect(dialog).toContainText('given back to the carrier and cannot be recovered');
  /* What happens to the money: the licence is spare, and still billed. */
  await expect(dialog).toContainText('Its fax licence becomes spare, and is still billed until you remove it on the Add-ons page');
  /* It used to say the release could not be undone. For 30 days it can. */
  await expect(dialog).not.toContainText('cannot be undone');
  /* And it is not held up on "remove the assignment first": a fax line is
     always somebody's. */
  await expect(dialog).not.toContainText('You must remove the assignment');

  expect(api.count('/api/did/delete-did')).toBe(0);
  await dialog.getByRole('button', { name: 'Release fax number' }).click();
  await expect.poll(() => api.count(RELEASE_PATH)).toBe(1);
  expect(api.calls.find((call) => call.url.endsWith(RELEASE_PATH))?.method).toBe('DELETE');

  /* The server's own sentence is what is said afterwards. */
  await expect(
    page.getByText('Number released. It is kept for 30 days in case you need it back, then given back to the carrier.'),
  ).toBeVisible();
  /* And the line is gone from the table. */
  await expect(faxRow(page)).toHaveCount(0);
});

test('a number the server says is not on the account is reported in its words', async ({ page }) => {
  const api = await openNumbers(page, {
    refuse: { [RELEASE_PATH]: { status: 404, body: { success: false, message: 'That number is not on this account.' } } },
  });
  await action(faxRow(page), 'Release Number').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Release fax number' }).click();
  await expect.poll(() => api.count(RELEASE_PATH)).toBe(1);
  const said = page.getByText('That number is not on this account. Nothing was released.');
  await expect(said).toHaveCount(1);
  /* Not wrapped in "it is still on your account", which would contradict it. */
  await expect(page.getByText(/still on your account/)).toHaveCount(0);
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

test('a fax line nobody holds says so, and is given to somebody as a fax line - never as a call number', async ({ page }) => {
  const api = await openNumbers(page, {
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

  /* Its own action, through the fax line's own call. */
  await action(row, 'Assign fax line').click();
  const dialog = page.getByTestId('reassign-fax-line');
  await expect(dialog).toContainText('Assign fax line');
  await expect(dialog).toContainText(`${FAX_NUMBER_ROW.did_number} is not assigned to anyone`);
  /* There is nobody to take it off, so that is not a choice. */
  await expect(dialog.getByRole('option', { name: /Nobody/ })).toHaveCount(0);
  await dialog.getByLabel('Who is it for?').selectOption({ label: 'Grace Hopper' });
  await dialog.getByRole('button', { name: 'Assign fax line' }).click();

  await expect.poll(() => api.count('/api/fax/reassign-line')).toBe(1);
  expect(api.lastBody('/api/fax/reassign-line')).toEqual({ uuid: FAX_NUMBER_ROW.uuid, assign_to_user_uuid: OTHER_UUID });
  expect(api.count('/api/did/assign-did')).toBe(0);
  await expect(page.getByText(`${FAX_NUMBER_ROW.did_number} is now Grace Hopper's fax line.`)).toBeVisible();
  await expect(faxRow(page).getByTestId('fax-destination')).toHaveText("Faxes go to Grace Hopper's Inbox");
});

test.describe('reassigning a fax line', () => {
  test('it goes to another person through reassign-line, and nothing else is called', async ({ page }) => {
    const api = await openNumbers(page);
    await action(faxRow(page), 'Reassign fax line').click();

    const dialog = page.getByTestId('reassign-fax-line');
    await expect(dialog).toContainText('Reassign fax line');
    await expect(dialog).toContainText(`${FAX_NUMBER_ROW.did_number} is Grace Hopper's fax line.`);
    await expect(dialog).toContainText('This changes who it belongs to and nothing else');
    /* Whoever has it now is not offered: that would change nothing. */
    await expect(dialog.getByRole('option', { name: 'Grace Hopper', exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('option', { name: 'Ada Lovelace', exact: true })).toHaveCount(1);
    await expect(dialog.getByRole('button', { name: 'Reassign fax line' })).toBeDisabled();

    await dialog.getByLabel('Give it to').selectOption({ label: 'Ada Lovelace' });
    await dialog.getByRole('button', { name: 'Reassign fax line' }).click();

    await expect.poll(() => api.count('/api/fax/reassign-line')).toBe(1);
    expect(api.lastBody('/api/fax/reassign-line')).toEqual({ uuid: FAX_NUMBER_ROW.uuid, assign_to_user_uuid: ME_UUID });
    /* Never the number-assign a voice number uses: it writes call handling
       onto the number, and the server refuses it for a fax line. */
    expect(api.count('/api/did/assign-did')).toBe(0);
    expect(api.count('/api/did/remove-assign-did')).toBe(0);
    expect(api.count('/api/did/call-forwarding')).toBe(0);

    await expect(page.getByText(`${FAX_NUMBER_ROW.did_number} is now Ada Lovelace's fax line.`)).toBeVisible();
    await expect(faxRow(page).getByTestId('fax-destination')).toHaveText("Faxes go to Ada Lovelace's Inbox");
  });

  test('taking it off somebody sends an explicit null', async ({ page }) => {
    const api = await openNumbers(page);
    await action(faxRow(page), 'Reassign fax line').click();
    const dialog = page.getByTestId('reassign-fax-line');
    await dialog.getByLabel('Give it to').selectOption({ label: 'Nobody — take it off Grace Hopper and leave it unassigned' });
    await dialog.getByRole('button', { name: 'Reassign fax line' }).click();

    await expect.poll(() => api.count('/api/fax/reassign-line')).toBe(1);
    /* The server refuses a body with the field missing, so it is always sent. */
    expect(api.lastBody('/api/fax/reassign-line')).toEqual({ uuid: FAX_NUMBER_ROW.uuid, assign_to_user_uuid: null });
    await expect(page.getByText(`${FAX_NUMBER_ROW.did_number} is no longer assigned to anyone.`, { exact: false })).toBeVisible();
    await expect(faxRow(page).getByTestId('fax-destination')).toHaveText('Not assigned to anyone, so its faxes reach no Inbox');
  });

  test('a refusal is shown as the server words it, and the dialog stays open', async ({ page }) => {
    await openNumbers(page, {
      refuse: { '/api/fax/reassign-line': refusal('That person is not on this account.', undefined, 422) },
    });
    await action(faxRow(page), 'Reassign fax line').click();
    const dialog = page.getByTestId('reassign-fax-line');
    await dialog.getByLabel('Give it to').selectOption({ label: 'Ada Lovelace' });
    await dialog.getByRole('button', { name: 'Reassign fax line' }).click();
    await expect(dialog.getByTestId('reassign-refusal')).toHaveText('That person is not on this account.');
    await expect(page.getByText(/is now Ada Lovelace's fax line/)).toHaveCount(0);
    await expect(faxRow(page).getByTestId('fax-destination')).toHaveText("Faxes go to Grace Hopper's Inbox");
  });

  test('somebody who may not buy numbers is not offered it', async ({ page }) => {
    /* The server asks for both the buy and the assign permission. */
    await openNumbers(page, { numberActions: { ...NUMBER_ACTIONS, buy: false } });
    const row = faxRow(page);
    await expect(action(row, 'Release Number')).toBeVisible();
    await expect(action(row, 'Reassign fax line')).toHaveCount(0);
  });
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
