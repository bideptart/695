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
  /* What happens to the number: it can be brought back for as long as the
     server says (30 days here), unassigned, and after that it cannot. */
  await expect(dialog).toContainText('For 30 days it can be brought back from Numbers › Released — unassigned.');
  await expect(dialog).toContainText('After 30 days it cannot be brought back.');
  /* Nothing about the day the carrier gets it, and no promise that bringing
     it back will work. */
  await expect(dialog).not.toContainText(/carrier/i);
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

/* A call number used to have to be unrouted and unassigned before it could be
   released. The server does both itself now (docs/FAX-ROUND-3.md, A2), so the
   dialog says what the release does and can be confirmed. */
test('a call number that is still routed is released as it stands, and the dialog says what that does', async ({ page }) => {
  const api = await openNumbers(page);
  await action(rowOf(page, 'Main DID'), 'Release Number').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Release number');
  await expect(dialog).toContainText(
    `Release ${VOICE_NUMBER_ROW.did_number}? It stops working straight away: it is taken off whoever has it, loses its call handling and is nobody’s caller ID. ` +
      'For 30 days it can be brought back from Numbers › Released — unassigned and with no call handling. After 30 days it cannot be brought back.',
  );
  await expect(dialog).not.toContainText('You must remove the assignment');
  await expect(dialog).not.toContainText(/carrier/i);
  /* A call number has no licence to speak of. */
  await expect(dialog).not.toContainText('licence');

  await dialog.getByRole('button', { name: 'Release number' }).click();
  const path = `/api/did/delete-did/${VOICE_NUMBER_ROW.did_number}`;
  await expect.poll(() => api.count(path)).toBe(1);
  await expect(
    page.getByText('Number released. It is kept for 30 days in case you need it back. After that it cannot be brought back.'),
  ).toBeVisible();
  await expect(rowOf(page, 'Main DID')).toHaveCount(0);
});

test('with no figure from the server the dialog names no number of days', async ({ page }) => {
  await openNumbers(page, { pendingRelease: { coolingOffDays: null } });
  await action(rowOf(page, 'Spare DID'), 'Release Number').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('For a limited time it can be brought back from Numbers › Released');
  await expect(dialog).toContainText('After that it cannot be brought back.');
  await expect(dialog).not.toContainText(/\d+ days?/);
});

test('somebody who may not release a number is told so in the server\'s words', async ({ page }) => {
  const path = `/api/did/delete-did/${UNROUTED_NUMBER_ROW.did_number}`;
  const api = await openNumbers(page, {
    refuse: { [path]: refusal('You do not have permission to release numbers.', 'virtual_numbers.action.release') },
  });
  await action(rowOf(page, 'Spare DID'), 'Release Number').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Release number' }).click();
  await expect.poll(() => api.count(path)).toBe(1);
  await expect(page.getByText('You do not have permission to release numbers. Nothing was released.')).toHaveCount(1);
  /* The number is still in the table. */
  await page.keyboard.press('Escape');
  await expect(rowOf(page, 'Spare DID')).toBeVisible();
});

/* ------------------------------------------------------------ the Released tab */

const RELEASED = '/admin-settings/numbers/released';
const pending = (uuid: string, did_number: string, days_left: number | null, did_name = 'Old line') => ({
  uuid, did_number, did_name, did_type: 'L', did_country: 'United States',
  released_at: '2026-10-01T09:00:00.000Z', release_on: '2026-10-31T09:00:00.000Z', days_left,
});
const pendingRow = (page: Page, number: string) => page.getByTestId('pending-release-row').filter({ hasText: number });

test.describe('the Released tab', () => {
  test('says for how long a number can be brought back, in the server\'s figures', async ({ page }) => {
    await openNumbers(page, {
      pendingRelease: { coolingOffDays: 30, rows: [pending('r-1', '+12135550101', 12), pending('r-2', '+12135550102', 1), pending('r-3', '+12135550103', null)] },
    }, RELEASED);
    await expect(page.getByTestId('pending-release-intro')).toHaveText(
      'A released number can be brought back for 30 days. It comes back unassigned, with no call handling. After 30 days it cannot be brought back.',
    );
    await expect(pendingRow(page, '+12135550101').getByTestId('pending-release-left')).toHaveText('12 days left');
    await expect(pendingRow(page, '+12135550102').getByTestId('pending-release-left')).toHaveText('1 day left');
    /* A row the server gave no figure for says so; it is not given one here. */
    await expect(pendingRow(page, '+12135550103').getByTestId('pending-release-left')).toHaveText('Not said');
    /* No date on which the carrier gets it. */
    await expect(page.getByTestId('pending-release')).not.toContainText(/carrier|Goes back on/i);
  });

  test('with no figure from the server it names no number of days', async ({ page }) => {
    await openNumbers(page, { pendingRelease: { coolingOffDays: null, rows: [pending('r-1', '+12135550101', 12)] } }, RELEASED);
    const intro = page.getByTestId('pending-release-intro');
    await expect(intro).toContainText('can be brought back for a limited time - each row says how long it has left');
    expect(await intro.innerText()).not.toMatch(/\d/);
    await expect(pendingRow(page, '+12135550101').getByTestId('pending-release-left')).toHaveText('12 days left');
  });

  test('a number that was just released is there, and bringing it back says what the server says', async ({ page }) => {
    const api = await openNumbers(page);
    await action(rowOf(page, 'Spare DID'), 'Release Number').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Release number' }).click();
    await expect(rowOf(page, 'Spare DID')).toHaveCount(0);

    await page.goto(RELEASED);
    const row = pendingRow(page, UNROUTED_NUMBER_ROW.did_number);
    await expect(row.getByTestId('pending-release-left')).toHaveText('30 days left');
    await row.getByRole('button', { name: 'Bring back' }).click();

    await expect(
      page.getByText(`${UNROUTED_NUMBER_ROW.did_number} is back on the account. It is unassigned and has no forwarding; set those up again from Numbers.`),
    ).toBeVisible();
    expect(api.count('/api/did/undo-release/')).toBe(1);
    await expect(row).toHaveCount(0);
  });

  test('a number the carrier no longer has cannot be brought back: the server\'s words, and the row goes', async ({ page }) => {
    const GONE = 'The carrier no longer has this number, so it cannot be brought back.';
    const api = await openNumbers(page, {
      pendingRelease: {
        rows: [pending('r-1', '+12135550101', 12), pending('r-2', '+12135550102', 5)],
        undo: { 'r-1': { status: 409, body: { success: false, message: GONE } } },
      },
    }, RELEASED);
    const asked = api.count('/api/did/pending-release');
    await pendingRow(page, '+12135550101').getByRole('button', { name: 'Bring back' }).click();

    await expect(page.getByText(GONE)).toBeVisible();
    /* The list was read again, and the row it could not bring back is gone. */
    await expect.poll(() => api.count('/api/did/pending-release')).toBeGreaterThan(asked);
    await expect(pendingRow(page, '+12135550101')).toHaveCount(0);
    await expect(pendingRow(page, '+12135550102')).toBeVisible();
  });

  test('a number given out again since is said in the server\'s words too', async ({ page }) => {
    const REUSED = 'This number has been given out again, or returned to stock, since it was released, so it cannot be brought back.';
    await openNumbers(page, {
      pendingRelease: { rows: [pending('r-1', '+12135550101', 12)], undo: { 'r-1': { status: 409, body: { success: false, message: REUSED } } } },
    }, RELEASED);
    await pendingRow(page, '+12135550101').getByRole('button', { name: 'Bring back' }).click();
    await expect(page.getByText(REUSED)).toBeVisible();
    await expect(pendingRow(page, '+12135550101')).toHaveCount(0);
  });

  test('when the carrier cannot be asked just now, the row stays so it can be tried again', async ({ page }) => {
    const LATER = 'This number could not be checked with the carrier just now, so it was not brought back. Nothing was changed. Please try again in a moment.';
    await openNumbers(page, {
      pendingRelease: { rows: [pending('r-1', '+12135550101', 12)], undo: { 'r-1': { status: 503, body: { success: false, message: LATER } } } },
    }, RELEASED);
    await pendingRow(page, '+12135550101').getByRole('button', { name: 'Bring back' }).click();
    await expect(page.getByText(LATER)).toBeVisible();
    await expect(pendingRow(page, '+12135550101')).toBeVisible();
    await expect(pendingRow(page, '+12135550101').getByRole('button', { name: 'Bring back' })).toBeEnabled();
  });

  test('somebody who may not release numbers is not offered Bring back', async ({ page }) => {
    await openNumbers(page, {
      numberActions: { ...NUMBER_ACTIONS, release: false },
      pendingRelease: { rows: [pending('r-1', '+12135550101', 12)] },
    }, RELEASED);
    await expect(pendingRow(page, '+12135550101')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Bring back' })).toHaveCount(0);
  });
});

test('a call number nobody uses is released the same way', async ({ page }) => {
  await openNumbers(page);
  await action(rowOf(page, 'Spare DID'), 'Release Number').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(`Release ${UNROUTED_NUMBER_ROW.did_number}? It stops working straight away`);
  await expect(dialog.getByRole('button', { name: 'Release number' })).toBeEnabled();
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
    await expect(dialog).toContainText('it cannot be brought back');
    const box = await dialog.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360 + 1).toBe(true);
  });
});
