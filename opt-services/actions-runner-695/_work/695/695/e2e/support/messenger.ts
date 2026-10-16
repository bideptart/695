import { expect, type Locator, type Page } from '@playwright/test';
import { ME_UUID, OTHER_UUID, socketConnected, socketEmits } from './api-mock';

/*
 * Opening a direct conversation in the Messenger, for the journeys that type
 * in one. The page has to have been given `mockApi(page, { socket: {},
 * messenger: {} })`: the conversation list arrives over the socket, and the
 * Messenger reads a second service whose lists the mock answers only then.
 */

/** The conversation between the signed-in person (Ada) and Grace Hopper. */
export const CHAT_ID = `${ME_UUID}_${OTHER_UUID}`;
export const CHAT_URL = `/messenger?chatType=chat&chatId=${CHAT_ID}&type=direct`;

/** Open it, and hand back its composer once it is there. */
export const openTheConversation = async (page: Page): Promise<Locator> => {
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

/** Everything this tab has stored, as one string to look for words in. */
export const storedText = (page: Page) =>
  page.evaluate(() => JSON.stringify({ ...window.sessionStorage }) + JSON.stringify({ ...window.localStorage }));

/** A stored draft, in the shape the Messenger keeps one (pages/messenger/chat/index.tsx). */
export const draftOf = (text: string) => ({
  message: [{ type: 'paragraph', children: [{ text }] }],
  messageItemAction: { action: '', msgObj: null },
  attachments: [],
  updatedAt: Date.now(),
});
