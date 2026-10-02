import { test, expect } from '@playwright/test';
import { ME_UUID, OTHER_UUID, mockApi, signedIn, socketConnected, socketEmits } from './support/api-mock';

/* Journey 6 of 6: sign out.
   This journey has no refusal path - nobody is ever told they may not leave -
   so the second test is the other half that matters: the session really is
   gone afterwards, not merely hidden. */

const openAvatarMenu = async (page: import('@playwright/test').Page) => {
  await page.goto('/dashboard');
  // The avatar labels itself with the signed-in person's name (header/index.tsx).
  const avatar = page.getByRole('button', { name: 'Ada Lovelace' });
  await expect(avatar).toBeVisible();
  await avatar.click();
};

test('signs out and tells the server', async ({ page }) => {
  const api = await mockApi(page);
  await signedIn(page);
  await openAvatarMenu(page);

  await page.getByText('Sign out', { exact: true }).click();

  await expect.poll(() => api.count('/api/logout'), { timeout: 20_000 }).toBe(1);
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('ucaas-public-token')), { timeout: 20_000 })
    .toBeNull();
});

/* Sign out used to remove the token and one other key, and leave whatever
   else the portal had stored for the person in the browser for the next
   person to find. Everything goes now except what belongs to the device
   (src/lib/sign-out-storage.ts). */
test('signing out forgets what the portal stored for the person, and keeps what belongs to the device', async ({ page }) => {
  await mockApi(page);
  await signedIn(page);
  await page.evaluate(() => {
    /* the person's */
    window.localStorage.setItem('floatchat.messenger.conversationListFilters', '{"inbox":"7"}');
    window.localStorage.setItem('mcm.notifications.hidden.aaaaaaaa-0000-0000-0000-000000000001', '["n1"]');
    window.localStorage.setItem('mcm-directory-favourites', '["person:bbbbbbbb-0000-0000-0000-000000000002"]');
    window.localStorage.setItem('mcm.pendingNumberPurchases.v1', '[{"didNumber":"+16146359495","startedAt":1}]');
    window.localStorage.setItem('a-key-no-rule-was-written-for', 'x');
    window.sessionStorage.setItem('a-draft', 'half a message');
    /* the device's */
    window.localStorage.setItem('mcm-theme', 'dark');
    window.localStorage.setItem('ucaas-device-id', 'device-1');
  });
  await openAvatarMenu(page);
  await page.getByText('Sign out', { exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });
  const left = await page.evaluate(() => ({
    local: Object.keys(window.localStorage).sort(),
    draft: window.sessionStorage.getItem('a-draft'),
  }));
  expect(left.local).not.toContain('ucaas-public-token');
  expect(left.local).not.toContain('floatchat.messenger.conversationListFilters');
  expect(left.local.filter((key) => key.startsWith('mcm.notifications.hidden.'))).toEqual([]);
  expect(left.local).not.toContain('mcm-directory-favourites');
  expect(left.local).not.toContain('mcm.pendingNumberPurchases.v1');
  expect(left.local).not.toContain('a-key-no-rule-was-written-for');
  expect(left.draft).toBeNull();
  expect(left.local).toContain('mcm-theme');
  expect(left.local).toContain('ucaas-device-id');
});

/* A message somebody started and did not send.
 *
 * The Messenger keeps unsent text for each conversation - in memory, and in
 * session storage so that it survives a reload. Sign-out emptied session
 * storage and then reloaded; the reload fired the Messenger's own "leaving the
 * page" handler, which wrote the drafts it still held in memory straight back.
 * Session storage survives a reload, so the next person to sign in on that tab
 * was shown what the last one had been typing, in the same conversation.
 *
 * So this types a real draft, in a real conversation, and looks for it after
 * signing out and again after somebody signs in. */
const DRAFT = 'Half a message that was never sent';
const CHAT_ID = `${ME_UUID}_${OTHER_UUID}`;
const CHAT_URL = `/messenger?chatType=chat&chatId=${CHAT_ID}&type=direct`;

const openTheConversation = async (page: import('@playwright/test').Page) => {
  await page.goto(CHAT_URL);
  const composer = page.locator('[data-slate-editor]');
  /* The server sends the person's conversations over the socket. Said again
     until the conversation is open: each page load makes a new connection,
     and what is said before it is made is not heard. */
  await expect(async () => {
    expect(socketConnected(page)).toBe(true);
    socketEmits(page, 'get-chats', {
      chats: [{
        chatId: CHAT_ID,
        isGroupChat: false,
        isDeleted: false,
        unreadCount: 0,
        updatedAt: new Date().toISOString(),
        users: [
          { uuid: ME_UUID, first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.invalid', extension: '1001' },
          { uuid: OTHER_UUID, first_name: 'Grace', last_name: 'Hopper', email: 'grace@example.invalid', extension: '1002' },
        ],
      }],
    });
    await expect(composer).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  return composer;
};

const storedText = (page: import('@playwright/test').Page) =>
  page.evaluate(() => JSON.stringify({ ...window.sessionStorage }) + JSON.stringify({ ...window.localStorage }));

test('a message that was being typed is not left for the next person: gone from the browser at sign-out, and the composer is empty after the next sign-in', async ({ page }) => {
  await mockApi(page, { socket: {}, messenger: {} });
  await signedIn(page);

  const composer = await openTheConversation(page);
  await composer.click();
  await page.keyboard.type(DRAFT, { delay: 10 });
  /* It really is being kept: this is the draft, in the browser's storage. */
  await expect.poll(() => storedText(page)).toContain(DRAFT);

  /* Sign out, from the same screen. */
  const avatar = page.getByRole('button', { name: 'Ada Lovelace' });
  await avatar.click();
  await page.getByText('Sign out', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible({ timeout: 20_000 });

  /* Nothing of it is left in this tab's storage - not written back by the
     page as it was torn down, and not under any key. */
  expect(await storedText(page)).not.toContain(DRAFT);
  expect(await page.evaluate(() => Object.keys(window.sessionStorage).filter((key) => key.includes('draft')).map((key) => `${key}=${window.sessionStorage.getItem(key)}`))).toEqual([]);

  /* The next sign-in on this tab opens the same conversation to an empty box. */
  await signedIn(page);
  const again = await openTheConversation(page);
  await expect(again).not.toContainText(DRAFT);
  await expect(again).not.toContainText('Half a message');
  await expect(page.locator('body')).not.toContainText(DRAFT);
  expect(await storedText(page)).not.toContain(DRAFT);
});

test('a signed-out browser cannot reach a screen by typing its address', async ({ page }) => {
  await mockApi(page);
  // No signedIn() here: this is the control for the test above.
  await page.goto('/admin-settings/people');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Log in to your account' })).toBeVisible();
});
