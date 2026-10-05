import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockApi, signedIn, type Recorder } from './support/api-mock';

/*
 * People > Add people, and "give them a number".
 *
 * Once people are added the wizard offers to assign each a number. That step
 * orders a NEW number at the carrier and takes no payment, which the server
 * allows only for the number a seat includes. A seat with none left is refused:
 *
 *   422  "This seat has no included number left. Buy a number for it instead."
 *
 * Most seats have none left. So the wizard has to be truthful in three ways:
 * the person is added whatever happens to the number; nobody refused is said
 * to have been given one; and when several people are asked for, each is told
 * their own outcome - the route's own "Partial success" names nobody.
 */

const SENTENCE = 'This seat has no included number left. Buy a number for it instead.';

type Person = { first: string; last: string; email: string; extension: string };
const KATHERINE: Person = { first: 'Katherine', last: 'Johnson', email: 'katherine@example.invalid', extension: '1234' };
const DOROTHY: Person = { first: 'Dorothy', last: 'Vaughan', email: 'dorothy@example.invalid', extension: '1235' };

/* Every person's card stays in the page; only the one being edited shows. So
   a card is found by its place in the list, not by its placeholder alone. */
const fillCard = async (dialog: Locator, index: number, person: Person) => {
  const field = (placeholder: string) => dialog.getByPlaceholder(placeholder).nth(index);
  await field('First name').fill(person.first);
  await field('Last name').fill(person.last);
  await field('name@company.com').fill(person.email);
  await field('Extension').fill(person.extension);
};

/* Add the people through the wizard, up to the notice that says they are added. */
const addPeople = async (page: Page, api: Recorder, people: Person[]) => {
  await page.goto('/admin-settings/people');
  await page.getByRole('button', { name: 'Add people' }).click();

  const dialog = page.getByRole('dialog');
  const location = dialog.locator('.mcm-invite-loc input[role="combobox"]');
  await location.click();
  await location.fill('Head');
  await page.keyboard.press('Enter');
  await fillCard(dialog, 0, people[0]);
  for (let index = 1; index < people.length; index += 1) {
    await dialog.getByRole('button', { name: 'Add another person' }).click();
    await dialog.locator('.mcm-pager-chip').nth(index).click();
    await fillCard(dialog, index, people[index]);
  }

  await dialog.getByRole('button', { name: 'Save & Continue' }).last().click();
  const add = dialog.getByRole('button', { name: /^Add \d+ (person|people)/ });
  await expect(add).toBeEnabled();
  await add.click();
  await expect.poll(() => api.count('/api/user/add-member'), { timeout: 20_000 }).toBe(1);
};

/* Choose a number for one person in the assign dialog: country, state, area
   code, the prefix row, then the number itself. */
const NUMBERS: Record<string, string> = { '9001': '+12135550101', '9002': '+12135550102', '9003': '+12135550103' };
const pickNumber = async (page: Page, name: string, id: keyof typeof NUMBERS) => {
  /* One card a person (assign-item.tsx), told apart by the name at its top. */
  const card = page.locator('div.mt-3.p-3.rounded-xl.flex-col', { hasText: 'Name:' }).filter({ hasText: name });
  const selects = card.locator('input[role="combobox"]');
  for (const [index, text] of [[0, 'United'], [1, 'Calif'], [2, '213']] as const) {
    await expect(selects.nth(index)).toBeEnabled();
    await selects.nth(index).click();
    await selects.nth(index).fill(text);
    await page.keyboard.press('Enter');
  }
  await card.getByRole('row', { name: /Los Angeles/ }).getByRole('radio').click();
  /* By its text, as a person would. Every card used to give the same number
     the same id, so pressing the text in the second person's card chose the
     number for the first; the check below is what catches that coming back. */
  await card.getByText(NUMBERS[id], { exact: true }).click();
  await expect(card.locator(`button[role="radio"][value="${id}"]`)).toHaveAttribute('aria-checked', 'true');
};

test('a new person whose seat has no included number is added, and is not offered a number they cannot be given', async ({ page }) => {
  const api = await mockApi(page, { includedNumbers: { newSeats: [{ total: 1, used: 1 }] } });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE]);

  /* The person exists: that is said, and so is what has not happened. */
  const notice = page.getByTestId('people-added-notice');
  await expect(page.getByText('Person added', { exact: true })).toBeVisible();
  await expect(notice).toContainText('They can sign in now, but they have no phone number yet.');
  await expect(notice).toContainText('Katherine Johnson: this seat has no included number left, so a new one cannot be given here.');
  await expect(notice).toContainText('Buy a number in Numbers, or give them one the company already owns.');

  /* The step that would be refused is not offered; the way to buy one is. */
  await expect(page.getByRole('button', { name: /Assign a number/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Go to Numbers' }).click();
  await expect(page).toHaveURL(/\/admin-settings\/numbers\/all$/);
  expect(api.count('/api/did/assign-number')).toBe(0);
  expect(api.count('/api/didw/reservation/general')).toBe(0);
});

test('a refusal for one person is shown in the server\'s words, and the person is not said to have a number', async ({ page }) => {
  /* A seat whose row does not say what it includes: the step is offered, and
     it is the server that refuses. */
  const api = await mockApi(page, { includedNumbers: { newSeats: [null], refused: ['new-person-1'] } });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE]);

  await expect(page.getByText('Person added', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Assign a number now' }).click();
  await pickNumber(page, 'Katherine', '9001');
  await page.getByRole('button', { name: 'Assign Number', exact: true }).click();

  await expect.poll(() => api.count('/api/did/assign-number')).toBe(1);
  expect(api.lastBody('/api/did/assign-number')).toMatchObject({ users: [{ id: '9001', user_uuid: 'new-person-1' }] });

  const report = page.getByTestId('assign-number-report');
  await expect(report).toContainText('Katherine Johnson was not given a number.');
  await expect(report).toContainText(SENTENCE);
  await expect(page.getByTestId('assign-number-outcome')).toHaveAttribute('data-ok', 'no');
  /* Nothing on the page claims a number was assigned... */
  await expect(page.locator('body')).not.toContainText('Number assigned');
  await expect(page.locator('body')).not.toContainText('was given');
  await expect(page.locator('body')).not.toContainText('Partial success');
  /* ...the person is still added, and is told where a number is bought. */
  await expect(page.getByTestId('assign-number-buy')).toContainText('The people themselves are unchanged.');
  expect(api.count('/api/user/add-member')).toBe(1);
  /* Asking again would get the same answer, so the picker is gone. */
  await expect(page.getByRole('button', { name: 'Assign Number', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Go to Numbers' }).click();
  await expect(page).toHaveURL(/\/admin-settings\/numbers\/all$/);
  expect(api.count('/api/did/assign-number')).toBe(1);
});

test('in a batch, each person is told their own outcome: one given a number, one refused', async ({ page }) => {
  const api = await mockApi(page, { includedNumbers: { newSeats: [null, null], refused: ['new-person-2'] } });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE, DOROTHY]);

  await expect(page.getByText('People added', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Assign numbers now' }).click();
  await pickNumber(page, 'Katherine', '9001');
  await pickNumber(page, 'Dorothy', '9002');
  await page.getByRole('button', { name: 'Assign Number', exact: true }).click();

  /* One request a person, so each answer is that person's. */
  await expect.poll(() => api.count('/api/did/assign-number')).toBe(2);
  const sent = api.calls.filter((call) => call.url.endsWith('/api/did/assign-number')).map((call) => (call.body as any).users);
  expect(sent.map((users) => users.length)).toEqual([1, 1]);
  expect(sent.map((users) => users[0].user_uuid)).toEqual(['new-person-1', 'new-person-2']);

  const report = page.getByTestId('assign-number-report');
  await expect(report).toContainText('1 person given a number, 1 person not.');
  const lines = page.getByTestId('assign-number-outcome');
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toHaveText('Katherine Johnson was given +12135550101.');
  await expect(lines.nth(0)).toHaveAttribute('data-ok', 'yes');
  await expect(lines.nth(1)).toHaveText(`Dorothy Vaughan was not given a number. ${SENTENCE}`);
  await expect(lines.nth(1)).toHaveAttribute('data-ok', 'no');
  await expect(page.locator('body')).not.toContainText('Partial success');
  await expect(page.locator('body')).not.toContainText('Dorothy Vaughan was given');
  await expect(page.getByRole('button', { name: 'Go to Numbers' })).toBeVisible();
  /* Nobody is left to ask for: one has a number, and the other would be
     refused again. */
  await expect(page.getByRole('button', { name: 'Assign Number', exact: true })).toHaveCount(0);
});

test('when every person can be given their number, the dialog says so and closes as before', async ({ page }) => {
  const api = await mockApi(page, { includedNumbers: { newSeats: [{ total: 1, used: 0 }] } });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE]);

  await page.getByRole('button', { name: 'Assign a number now' }).click();
  await pickNumber(page, 'Katherine', '9001');
  await page.getByRole('button', { name: 'Assign Number', exact: true }).click();

  await expect.poll(() => api.count('/api/did/assign-number')).toBe(1);
  await expect(page.getByText('Number assigned.').first()).toBeVisible();
  await expect(page.getByTestId('assign-number-report')).toHaveCount(0);
});

/*
 * Nobody answered.
 *
 * The request orders a number at the carrier, which can take longer than a
 * gateway will wait. A dropped connection or a 504 says nothing about what the
 * server went on to do - the order may have completed. The dialog used to say
 * "The number could not be assigned. Nothing was changed." and offer the same
 * press again, which could order a second number.
 */
for (const [what, answer] of [
  ['the connection drops', null],
  ['a gateway gives up with a 504', { status: 504, contentType: 'text/html', body: '<html><body>504 Gateway Time-out</body></html>' }],
] as const) {
  test(`when ${what} the dialog says nobody answered, claims nothing, and does not ask again`, async ({ page }) => {
    const api = await mockApi(page, { includedNumbers: { newSeats: [null, null] } });
    let asked = 0;
    await page.route('**/api/did/assign-number', (route) => {
      asked += 1;
      return answer ? route.fulfill(answer) : route.abort('connectionreset');
    });
    await signedIn(page);
    await addPeople(page, api, [KATHERINE, DOROTHY]);

    await page.getByRole('button', { name: 'Assign numbers now' }).click();
    await pickNumber(page, 'Katherine', '9001');
    await pickNumber(page, 'Dorothy', '9002');
    await page.getByRole('button', { name: 'Assign Number', exact: true }).click();

    const report = page.getByTestId('assign-number-report');
    await expect(report).toContainText('No answer for 1 person, 1 person not asked for.');
    const lines = page.getByTestId('assign-number-outcome');
    await expect(lines).toHaveCount(1);
    await expect(lines.first()).toHaveText('Katherine Johnson: No answer from the server. Check People before trying again.');
    await expect(lines.first()).toHaveAttribute('data-state', 'unknown');

    /* Nothing is claimed either way. */
    await expect(page.locator('body')).not.toContainText('Nothing was changed');
    await expect(page.locator('body')).not.toContainText('was not given a number');
    await expect(page.locator('body')).not.toContainText('Number assigned');

    /* The asking stopped there: the second person was never sent, and is
       still in the form; the first is not offered again. */
    expect(asked).toBe(1);
    await expect(page.locator('div.mt-3.p-3.rounded-xl.flex-col', { hasText: 'Name:' })).toHaveCount(1);
    await expect(page.locator('div.mt-3.p-3.rounded-xl.flex-col', { hasText: 'Name:' })).toContainText('Dorothy');
    await page.waitForTimeout(1_500);
    expect(asked).toBe(1);
  });
}

test('Cancel and the close button wait while requests are going out', async ({ page }) => {
  const api = await mockApi(page, { includedNumbers: { newSeats: [null] } });
  /* The server is slow to answer, as a carrier order is. */
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/did/assign-number', async (route) => {
    await held;
    await route.fallback();
  });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE]);
  await page.getByRole('button', { name: 'Assign a number now' }).click();
  await pickNumber(page, 'Katherine', '9001');
  await page.getByRole('button', { name: 'Assign Number', exact: true }).click();

  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
  release();
  await expect(page.getByText('Number assigned.').first()).toBeVisible();
});
