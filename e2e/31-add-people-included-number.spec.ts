import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockApi, signedIn, type Recorder } from './support/api-mock';

/*
 * People > Add people, and "give them a number".
 *
 * Once people are added the wizard offers to give each a number: one the
 * company already owns, or - "Get new numbers" - a NEW number ordered at the
 * carrier with no payment, which the server allows only for the number a seat
 * includes. A seat with none left is refused:
 *
 *   422  "This seat has no included number left. Buy a number for it instead."
 *
 * Most seats have none left. So the wizard has to be truthful: the person is
 * added whatever happens to the number; a seat known to have none is not
 * offered a new one; nobody refused is said to have been given one; each
 * person is told their own outcome - the route's own "Partial success" names
 * nobody; and when nobody answers, that is what is said.
 *
 * Ported from the portal security branch (it was spec 26 there) onto the
 * People wizard rebuilt from the owner's prototype on 10 Oct 2026.
 */

const SENTENCE = 'This seat has no included number left. Buy a number for it instead.';

type Person = { first: string; last: string; email: string; extension: string };
const KATHERINE: Person = { first: 'Katherine', last: 'Johnson', email: 'katherine@example.invalid', extension: '1234' };
const DOROTHY: Person = { first: 'Dorothy', last: 'Vaughan', email: 'dorothy@example.invalid', extension: '1235' };

/* Only the person being edited shows; the one on screen is filled. */
const fillCard = async (dialog: Locator, person: Person) => {
  const field = (placeholder: string) => dialog.locator(`input[placeholder="${placeholder}"]:visible`).first();
  await field('First name').fill(person.first);
  await field('Last name').fill(person.last);
  await field('name@company.com').fill(person.email);
  await field('Extension').fill(person.extension);
};

/* Add the people through the wizard, up to the screen that says they are added. */
const addPeople = async (page: Page, api: Recorder, people: Person[]) => {
  await page.goto('/admin-settings/people');
  await page.getByRole('button', { name: 'Add people' }).click();

  const dialog = page.getByRole('dialog');
  const location = dialog.locator('.mcm-invite-loc input[role="combobox"]');
  await location.click();
  await location.fill('Head');
  await page.keyboard.press('Enter');
  for (let index = 1; index < people.length; index += 1) {
    await dialog.getByRole('button', { name: 'Add another person' }).click();
  }
  for (let index = 0; index < people.length; index += 1) {
    /* One pill a person (the prototype's), each a "Go to <name>" button. */
    if (people.length > 1) await dialog.getByRole('button', { name: /^Go to / }).nth(index).click();
    await fillCard(dialog, people[index]);
  }
  await page.waitForTimeout(900);

  await dialog.getByRole('button', { name: 'Save & Continue' }).last().click();
  const add = dialog.getByRole('button', { name: /^Add \d+ (person|people)/ });
  await expect(add).toBeEnabled();
  await add.click();
  await expect.poll(() => api.count('/api/user/add-member'), { timeout: 20_000 }).toBe(1);
  await expect(page.getByRole('heading', { name: /added successfully!/ })).toBeVisible();
};

/* From the finished screen to the window that orders a new number: the
   company's own numbers come first, and "Get new numbers" is one press on. */
const openNewNumbers = async (page: Page) => {
  await page.getByRole('button', { name: /^Assign (a number|numbers) now$/ }).click();
  await page.getByRole('button', { name: 'Get new numbers' }).first().click();
  const window = page.getByTestId('assign-numbers-dialog');
  await expect(window).toBeVisible();
  return window;
};

/* Choose a number for one person in that window: country, state, area code,
   the prefix row, then the number itself. */
const NUMBERS: Record<string, string> = { '9001': '+1 (213) 555-0101', '9002': '+1 (213) 555-0102', '9003': '+1 (213) 555-0103' };
const pickNumber = async (page: Page, window: Locator, name: string, id: keyof typeof NUMBERS) => {
  /* One card a person (assign-item.tsx), told apart by the name at its top. */
  const card = window.getByTestId('assign-item').filter({ hasText: name });
  const selects = card.locator('input[role="combobox"]');
  for (const [index, text] of [[0, 'United'], [1, 'Calif'], [2, '213']] as const) {
    await expect(selects.nth(index)).toBeEnabled();
    await selects.nth(index).click();
    await selects.nth(index).fill(text);
    await page.keyboard.press('Enter');
  }
  await card.getByRole('radio', { name: /Los Angeles/ }).click();
  /* By its text, as a person would. The id carries the card's place, so the
     same number's text in the second card chooses it there and not in the first. */
  await card.getByText(NUMBERS[id], { exact: true }).click();
  await expect(card.locator(`button[role="radio"][value="${id}"]`)).toHaveAttribute('aria-checked', 'true');
};

const submitButton = (window: Locator) => window.getByRole('button', { name: /^Assign (number|\d+ numbers)$/ });

test('a new person whose seat has no included number is added, and is not offered a number they cannot be given', async ({ page }) => {
  const api = await mockApi(page, { includedNumbers: { newSeats: [{ total: 1, used: 1 }] } });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE]);

  /* The person exists: that is said, and so is what cannot happen here. */
  await expect(page.getByText('1 person added successfully!')).toBeVisible();
  const buy = page.getByTestId('people-added-buy');
  await expect(buy).toContainText('Katherine Johnson: this seat has no included number left, so a new one cannot be given here.');
  await expect(buy).toContainText('Buy a number in Numbers, or give them one the company already owns.');

  /* The window that orders a new number names them and offers nothing to press. */
  const window = await openNewNumbers(page);
  await expect(window.getByTestId('assign-number-not-offered')).toContainText('Not offered here: Katherine Johnson.');
  await expect(window.getByTestId('assign-number-buy')).toContainText('The people themselves are unchanged.');
  await expect(window.getByTestId('assign-item')).toHaveCount(0);
  await expect(submitButton(window)).toHaveCount(0);
  await window.getByRole('button', { name: 'Go to Numbers' }).click();
  await expect(page).toHaveURL(/\/admin-settings\/numbers\/all$/);
  expect(api.count('/api/did/assign-number')).toBe(0);
  expect(api.count('/api/didw/reservation/general')).toBe(0);
});

test('with the company\'s own numbers on offer, a seat with none left is pointed at Numbers instead of a new number', async ({ page }) => {
  const api = await mockApi(page, {
    includedNumbers: { newSeats: [{ total: 1, used: 1 }] },
    numbers: [
      {
        uuid: 'did-spare-1',
        did_number: '+12125550199',
        did_type: 'L',
        did_country: 'US',
        did_state: 'NY',
        user_uuid: null,
        forward_call_actions: null,
        features: null,
      },
    ],
  });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE]);
  await page.getByRole('button', { name: /^Assign (a number|numbers) now$/ }).click();

  await expect(page.getByText('Give them a number')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get a new number instead' })).toHaveCount(0);
  await expect(page.getByTestId('buy-in-numbers')).toHaveText('No included number left: buy one in Numbers');
  expect(api.count('/api/did/assign-number')).toBe(0);
});

test('a refusal for one person is shown in the server\'s words, and the person is not said to have a number', async ({ page }) => {
  /* A seat whose row does not say what it includes: the step is offered, and
     it is the server that refuses. */
  const api = await mockApi(page, { includedNumbers: { newSeats: [null], refused: ['new-person-1'] } });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE]);
  await expect(page.getByTestId('people-added-buy')).toHaveCount(0);

  const window = await openNewNumbers(page);
  await pickNumber(page, window, 'Katherine', '9001');
  await submitButton(window).click();

  await expect.poll(() => api.count('/api/did/assign-number')).toBe(1);
  expect(api.lastBody('/api/did/assign-number')).toMatchObject({ users: [{ id: '9001', user_uuid: 'new-person-1' }] });

  const report = window.getByTestId('assign-number-report');
  await expect(report).toContainText('Katherine Johnson was not given a number.');
  await expect(report).toContainText(SENTENCE);
  await expect(window.getByTestId('assign-number-outcome')).toHaveAttribute('data-ok', 'no');
  /* Nothing on the page claims a number was assigned... */
  await expect(page.locator('body')).not.toContainText('Number assigned');
  await expect(page.locator('body')).not.toContainText('was given');
  await expect(page.locator('body')).not.toContainText('Partial success');
  /* ...the person is still added, and is told where a number is bought. */
  await expect(window.getByTestId('assign-number-buy')).toContainText('The people themselves are unchanged.');
  expect(api.count('/api/user/add-member')).toBe(1);
  /* Asking again would get the same answer, so there is nothing to press. */
  await expect(submitButton(window)).toHaveCount(0);

  await window.getByRole('button', { name: 'Go to Numbers' }).click();
  await expect(page).toHaveURL(/\/admin-settings\/numbers\/all$/);
  expect(api.count('/api/did/assign-number')).toBe(1);
});

test('in a batch, each person is told their own outcome: one given a number, one refused', async ({ page }) => {
  const api = await mockApi(page, { includedNumbers: { newSeats: [null, null], refused: ['new-person-2'] } });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE, DOROTHY]);

  const window = await openNewNumbers(page);
  await pickNumber(page, window, 'Katherine', '9001');
  await pickNumber(page, window, 'Dorothy', '9002');
  await submitButton(window).click();

  /* One request a person, so each answer is that person's. */
  await expect.poll(() => api.count('/api/did/assign-number')).toBe(2);
  const sent = api.calls.filter((call) => call.url.endsWith('/api/did/assign-number')).map((call) => (call.body as any).users);
  expect(sent.map((users) => users.length)).toEqual([1, 1]);
  expect(sent.map((users) => users[0].user_uuid)).toEqual(['new-person-1', 'new-person-2']);

  const report = window.getByTestId('assign-number-report');
  await expect(report).toContainText('1 person given a number, 1 person not.');
  const lines = window.getByTestId('assign-number-outcome');
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toHaveText('Katherine Johnson was given +12135550101.');
  await expect(lines.nth(0)).toHaveAttribute('data-ok', 'yes');
  await expect(lines.nth(1)).toHaveText(`Dorothy Vaughan was not given a number. ${SENTENCE}`);
  await expect(lines.nth(1)).toHaveAttribute('data-ok', 'no');
  await expect(page.locator('body')).not.toContainText('Partial success');
  await expect(page.locator('body')).not.toContainText('Dorothy Vaughan was given');
  await expect(window.getByRole('button', { name: 'Go to Numbers' })).toBeVisible();
  /* Nobody is left to ask for: one has a number, and the other would be
     refused again. */
  await expect(submitButton(window)).toHaveCount(0);
});

test('when every person can be given their number, the window says so and closes as before', async ({ page }) => {
  const api = await mockApi(page, { includedNumbers: { newSeats: [{ total: 1, used: 0 }] } });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE]);

  const window = await openNewNumbers(page);
  await pickNumber(page, window, 'Katherine', '9001');
  await submitButton(window).click();

  await expect.poll(() => api.count('/api/did/assign-number')).toBe(1);
  await expect(page.getByText('Number assigned.').first()).toBeVisible();
  await expect(page.getByTestId('assign-numbers-dialog')).toHaveCount(0);
  await expect(page.getByTestId('assign-number-report')).toHaveCount(0);
});

/*
 * Nobody answered.
 *
 * The request orders a number at the carrier, which can take longer than a
 * gateway will wait. A dropped connection or a 504 says nothing about what the
 * server went on to do - the order may have completed. The window used to say
 * "Not assigned" and offer the same press again, which could order a second
 * number.
 */
for (const [what, answer] of [
  ['the connection drops', null],
  ['a gateway gives up with a 504', { status: 504, contentType: 'text/html', body: '<html><body>504 Gateway Time-out</body></html>' }],
] as const) {
  test(`when ${what} the window says nobody answered, claims nothing, and does not ask again`, async ({ page }) => {
    const api = await mockApi(page, { includedNumbers: { newSeats: [null, null] } });
    const asked: string[] = [];
    await page.route('**/api/did/assign-number', (route) => {
      asked.push(String((route.request().postDataJSON() as any)?.users?.[0]?.user_uuid || ''));
      return answer ? route.fulfill(answer) : route.abort('connectionreset');
    });
    await signedIn(page);
    await addPeople(page, api, [KATHERINE, DOROTHY]);

    const window = await openNewNumbers(page);
    await pickNumber(page, window, 'Katherine', '9001');
    await pickNumber(page, window, 'Dorothy', '9002');
    await submitButton(window).click();

    const report = window.getByTestId('assign-number-report');
    await expect(report).toContainText('No answer for 1 person, 1 person not asked for.');
    const unknown = window.locator('[data-testid="assign-number-outcome"][data-state="unknown"]');
    await expect(unknown).toHaveCount(1);
    await expect(unknown).toHaveText('Katherine Johnson: No answer from the server. Check People before trying again.');
    await expect(window.locator('[data-testid="assign-number-outcome"][data-state="not-asked"]')).toContainText('Dorothy Vaughan');

    /* Nothing is claimed either way. */
    await expect(page.locator('body')).not.toContainText('Nothing was changed');
    await expect(page.locator('body')).not.toContainText('was not given a number');
    await expect(page.locator('body')).not.toContainText('Number assigned');

    /* The asking stopped there: the second person was never sent. */
    expect(asked).toEqual(['new-person-1']);
    await page.waitForTimeout(1_500);
    expect(asked).toEqual(['new-person-1']);

    /* Only the person nobody was asked for is offered again. */
    await expect(submitButton(window)).toHaveText('Assign number');
    await submitButton(window).click();
    await expect.poll(() => asked.length).toBe(2);
    expect(asked).toEqual(['new-person-1', 'new-person-2']);
  });
}

test('Cancel and the close button wait while requests are going out', async ({ page }) => {
  const api = await mockApi(page, { includedNumbers: { newSeats: [null] } });
  /* The server is slow to answer, as a carrier order is. */
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/did/assign-number', async (route) => {
    await held;
    await route.fallback();
  });
  await signedIn(page);
  await addPeople(page, api, [KATHERINE]);
  const window = await openNewNumbers(page);
  await pickNumber(page, window, 'Katherine', '9001');
  await submitButton(window).click();

  await expect(window.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
  await expect(window.getByRole('button', { name: 'Close', exact: true })).toBeDisabled();
  release();
  await expect(page.getByText('Number assigned.').first()).toBeVisible();
});
