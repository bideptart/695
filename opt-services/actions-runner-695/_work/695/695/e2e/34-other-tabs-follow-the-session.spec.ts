import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ME_UUID, OTHER_UUID, mockApi, signedIn, TOKEN } from './support/api-mock';
import { CHAT_ID, draftOf, openTheConversation, storedText } from './support/messenger';

/*
 * The other tabs.
 *
 * Storage is shared between the tabs of one browser, and the session token is
 * in it. Signing out in one tab used to take the token from under the others,
 * which went on showing the person's screens; signing in as somebody else in
 * one tab left the others sending the new person's token while showing the
 * first person's state.
 *
 * A tab that holds a session now reloads when the token it was using is no
 * longer the one in storage. These open two pages in one browser context -
 * two tabs of one browser - and change the session in one of them.
 */

/* The signed-in person's avatar in the header. People now lists Ada as a
   button of her own too, so the avatar is found by its label. */
const twoTabs = async (context: BrowserContext): Promise<[Page, Page]> => {
  const first = await context.newPage();
  const second = await context.newPage();
  for (const page of [first, second]) await mockApi(page);
  await signedIn(first);
  await first.goto('/dashboard');
  await second.goto('/admin-settings/people');
  for (const page of [first, second]) await expect(page.locator('button[aria-label="Ada Lovelace"]')).toBeVisible();
  /* Something only a reload removes: a mark on the page itself. */
  await second.evaluate(() => { (window as any).__beforeTheChange = true; });
  return [first, second];
};

test('signing out in one tab takes the other tab to the sign-in page', async ({ context }) => {
  const [first, second] = await twoTabs(context);
  await expect(second.getByText('Grace Hopper').first()).toBeVisible();

  await first.locator('button[aria-label="Ada Lovelace"]').click();
  await first.getByText('Sign out', { exact: true }).click();
  await expect(first.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });

  /* The other tab was never touched. */
  await expect(second.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });
  await expect(second.getByText('Grace Hopper')).toHaveCount(0);
  await expect(second.locator('button[aria-label="Ada Lovelace"]')).toHaveCount(0);
  expect(await second.evaluate(() => (window as any).__beforeTheChange)).toBeUndefined();
});

test('another session taking this one\'s place reloads the tab, so it never carries on under a token it did not start with', async ({ context }) => {
  const [first, second] = await twoTabs(context);

  /* Somebody else signs in on the first tab: the token in storage is theirs now. */
  await first.evaluate(() => window.localStorage.setItem('ucaas-public-token', 'another-persons-token'));

  /* Asked while the page may be half way through reloading. */
  await expect
    .poll(() => second.evaluate(() => (window as any).__beforeTheChange).catch(() => 'reloading'), { timeout: 20_000 })
    .toBeUndefined();
  /* It came back up from storage as it is now, not from what it held in memory. */
  await expect(second.locator('button[aria-label="Ada Lovelace"]')).toBeVisible({ timeout: 20_000 });
  expect(await second.evaluate(() => window.localStorage.getItem('ucaas-public-token'))).toBe('another-persons-token');
});

/* The reload can be refused. A tab with a live call, joined to a campaign or
   saving a recording asks "leave this page?", and pressing Stay keeps it. It
   used to keep the first person's screens with it - and, once a different
   token was in storage, to send the second person's. */
test('a tab that refuses the reload still loses its screens, and sends nothing under the other token', async ({ context }) => {
  const [first, second] = await twoTabs(context);
  await expect(second.getByText('Grace Hopper').first()).toBeVisible();

  /* The tab asks before it is left, and the answer is Stay. The click is what
     lets a browser show that question at all. */
  await second.getByRole('heading', { name: 'People' }).first().click();
  await second.evaluate(() => {
    window.addEventListener('beforeunload', (event) => {
      event.preventDefault();
      event.returnValue = 'There is an ongoing call.';
    });
  });
  second.on('dialog', (dialog) => { void dialog.dismiss(); });
  const sent: string[] = [];
  second.on('request', (request) => {
    if (request.url().includes('/api/')) sent.push(`${request.headers().authorization || 'no token'} ${new URL(request.url()).pathname}`);
  });

  await first.evaluate(() => window.localStorage.setItem('ucaas-public-token', 'another-persons-token'));

  /* The screens are gone and the notice is in their place... */
  await expect(second.getByTestId('session-ended')).toBeVisible({ timeout: 20_000 });
  await expect(second.getByText('Grace Hopper')).toHaveCount(0);
  await expect(second.locator('button[aria-label="Ada Lovelace"]')).toHaveCount(0);
  /* ...in the tab that stayed: it was not reloaded. */
  await second.waitForTimeout(3_000);
  expect(await second.evaluate(() => (window as any).__beforeTheChange)).toBe(true);
  /* Nothing went out under the token that is now in storage, and the storage
     that is now somebody else's is as they left it. */
  expect(sent.filter((line) => line.includes('another-persons-token'))).toEqual([]);
  expect(await second.evaluate(() => window.localStorage.getItem('ucaas-public-token'))).toBe('another-persons-token');
});

test('a change to anything else in storage, or the same token written again, reloads nothing', async ({ context }) => {
  const [first, second] = await twoTabs(context);

  await first.evaluate((token) => {
    window.localStorage.setItem('mcm-theme', 'dark');
    window.localStorage.setItem('ucaas-public-token', token);
    window.localStorage.setItem('some-other-key', 'x');
    window.localStorage.removeItem('some-other-key');
  }, TOKEN);
  await second.waitForTimeout(2_000);

  expect(await second.evaluate(() => (window as any).__beforeTheChange)).toBe(true);
  await expect(second.locator('button[aria-label="Ada Lovelace"]')).toBeVisible();
});

test('a tab that is not signed in is left alone when another tab signs in', async ({ context }) => {
  const first = await context.newPage();
  const second = await context.newPage();
  for (const page of [first, second]) await mockApi(page);
  await second.goto('/');
  await expect(second.getByRole('heading', { name: 'Log in to your account' })).toBeVisible();
  await second.getByPlaceholder('Enter Your Email').fill('half-typed@example.invalid');
  await second.evaluate(() => { (window as any).__beforeTheChange = true; });

  await signedIn(first);
  await first.goto('/dashboard');
  await expect(first.locator('button[aria-label="Ada Lovelace"]')).toBeVisible();
  await second.waitForTimeout(2_000);

  /* What was being typed is still there. */
  expect(await second.evaluate(() => (window as any).__beforeTheChange)).toBe(true);
  await expect(second.getByPlaceholder('Enter Your Email')).toHaveValue('half-typed@example.invalid');
});

/* A tab with no session of its own - a sign-in half typed, a sign-up form, a
   guest in a meeting - used to be reloaded when some OTHER tab signed out:
   the rule looked at what storage had held, not at what this tab was using. */
test('a tab that is not signed in is left alone when another tab signs out', async ({ context }) => {
  const guest = await context.newPage();
  const signedInTab = await context.newPage();
  for (const page of [guest, signedInTab]) await mockApi(page);

  /* The guest tab is opened first, before anybody is signed in. */
  await guest.goto('/');
  await expect(guest.getByRole('heading', { name: 'Log in to your account' })).toBeVisible();
  await guest.getByPlaceholder('Enter Your Email').fill('half-typed@example.invalid');
  await guest.evaluate(() => { (window as any).__beforeTheChange = true; });

  await signedIn(signedInTab);
  await signedInTab.goto('/dashboard');
  await signedInTab.locator('button[aria-label="Ada Lovelace"]').click();
  await signedInTab.getByText('Sign out', { exact: true }).click();
  await expect(signedInTab.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });
  await guest.waitForTimeout(2_000);

  expect(await guest.evaluate(() => (window as any).__beforeTheChange)).toBe(true);
  await expect(guest.getByPlaceholder('Enter Your Email')).toHaveValue('half-typed@example.invalid');
  await expect(guest.getByTestId('session-ended')).toHaveCount(0);
});

/*
 * What a second tab still holds.
 *
 * Session storage belongs to the tab. Signing out in one tab emptied the
 * storage the tabs share and could not reach the other tab's own: an unsent
 * message typed there was still in it after the reload, and the next person to
 * sign in on that tab and open the same conversation was shown it.
 */
test.describe('an unsent message typed in a second tab', () => {
  const DRAFT = 'Typed in the second tab and never sent';

  test('is gone from that tab when the session ends in the first, and the next sign-in on it opens an empty composer', async ({ context }) => {
    const first = await context.newPage();
    const second = await context.newPage();
    await mockApi(first);
    await mockApi(second, { socket: {}, messenger: {} });
    await signedIn(first);
    await first.goto('/dashboard');
    await expect(first.locator('button[aria-label="Ada Lovelace"]')).toBeVisible();

    const composer = await openTheConversation(second);
    await composer.click();
    await second.keyboard.type(DRAFT, { delay: 10 });
    await expect.poll(() => storedText(second)).toContain(DRAFT);

    /* Sign out in the FIRST tab. The second is never touched. */
    await first.locator('button[aria-label="Ada Lovelace"]').click();
    await first.getByText('Sign out', { exact: true }).click();
    await expect(first.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });

    await expect(second.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });
    expect(await storedText(second)).not.toContain(DRAFT);
    expect(await second.evaluate(() => Object.keys(window.sessionStorage).filter((key) => key.includes('draft')).map((key) => `${key}=${window.sessionStorage.getItem(key)}`))).toEqual([]);

    /* The next sign-in on that tab, in the same conversation. */
    await signedIn(second);
    const again = await openTheConversation(second);
    await expect(again).not.toContainText('Typed in the second tab');
    await expect(second.locator('body')).not.toContainText(DRAFT);
    expect(await storedText(second)).not.toContain(DRAFT);
  });

  /* And if something IS left behind - by a tab that crashed, by a version
     before this one - it still cannot be handed to somebody else: a draft is
     kept under the person as well as the conversation. */
  test('a draft left in a tab under another person, or under no person, is not shown; one\'s own is', async ({ page }) => {
    await mockApi(page, { socket: {}, messenger: {} });
    await signedIn(page);
    const plant = (drafts: Record<string, unknown>) =>
      page.evaluate((value) => window.sessionStorage.setItem('mcm_chat_drafts_saved', value), JSON.stringify(drafts));

    await plant({
      [`${OTHER_UUID}:${CHAT_ID}_main`]: draftOf('Left here by Grace'),
      [`${CHAT_ID}_main`]: draftOf('Left here before drafts had a name on them'),
    });
    const composer = await openTheConversation(page);
    await expect(composer).not.toContainText('Left here');
    await expect(page.locator('body')).not.toContainText('Left here by Grace');
    await expect(page.locator('body')).not.toContainText('before drafts had a name');

    /* The control: the same shape under the signed-in person's own name is
       her draft, and is shown. */
    await plant({ [`${ME_UUID}:${CHAT_ID}_main`]: draftOf('Ada left this for herself') });
    const hers = await openTheConversation(page);
    await expect(hers).toContainText('Ada left this for herself');
  });
});
