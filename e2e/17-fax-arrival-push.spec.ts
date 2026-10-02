import { expect, test, type Page } from '@playwright/test';
import {
  FAX_LINE,
  FAX_LINE_2,
  faxArrives,
  faxPushArrives,
  mockApi,
  signedIn,
  socketConnected,
  socketEmits,
  type MockOptions,
  type Recorder,
} from './support/api-mock';

/*
 * Knowing a fax has arrived - docs/FAX-ROUND-3.md, section B.
 *
 * The server now tells the person a fax line belongs to the moment a fax is
 * received, over the socket: an event named `fax_received` carrying
 * { type, did_number, from, fax_id, pages }, then `notification-unread`. The
 * page asks for the fax conversations again at once and says "New fax from
 * <number>" - once. One fax can be seen by the socket event and by the
 * conversation list's unread count going up, in either order, so most of what
 * is checked here is that the sentence is said once for one fax - it is known
 * by its `fax_id` - and that it is still said when the socket has nothing to
 * say and the 30-second refresh is all there is.
 *
 * These run against a socket the mock answers (e2e/support/api-mock.ts,
 * `socket`). The rule itself is proved without a browser in
 * tests/fax-arrival-test.cjs.
 */

const THEM = '+14155551001';

const pushOf = (from: string, faxId = 'fax-new-1', line = FAX_LINE) => ({
  type: 'fax_received',
  did_number: line,
  from,
  fax_id: faxId,
  pages: 2,
});

/* Every toast that has said a fax arrived since the page opened. `handleAlert`
   takes the toast that is up away before showing the next, so two in a row
   look like one to anything that only looks at the page afterwards. */
const countFaxToasts = (page: Page) =>
  page.evaluate(() => {
    const seen = new WeakSet<Element>();
    (window as any).__faxToasts = 0;
    const look = () => {
      document.querySelectorAll('.Toastify__toast').forEach((toast) => {
        if (seen.has(toast) || !/New fax (from|received)/.test(toast.textContent || '')) return;
        seen.add(toast);
        (window as any).__faxToasts += 1;
      });
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true });
    look();
  });
const faxToasts = (page: Page) => page.evaluate(() => Number((window as any).__faxToasts));

const open = async (page: Page, path: string, options: MockOptions = {}): Promise<Recorder> => {
  const api = await mockApi(page, { fax: { threads: 3 }, socket: {}, ...options });
  await signedIn(page);
  await page.goto(path);
  await expect.poll(() => socketConnected(page), { message: 'the page never connected its socket' }).toBe(true);
  await countFaxToasts(page);
  return api;
};

const openFaxTab = async (page: Page, options: MockOptions = {}): Promise<Recorder> => {
  const api = await open(page, '/inbox', options);
  await expect(page.getByText('Fax number')).toBeVisible();
  await expect(page.locator('.mcm-row').first()).toBeVisible();
  return api;
};

/* Long enough for a second announcement to have been made, had there been one. */
const settle = (page: Page) => page.waitForTimeout(1_500);

const asked = (api: Recorder) => api.count('/api/fax/to-number-list');
const tabTotal = (page: Page) => page.getByRole('tab', { name: /Fax/ }).locator('.mcm-badge');

test.describe('a fax arrives and the server says so', () => {
  test('the conversations are asked for at once and the fax is announced once', async ({ page }) => {
    const api = await openFaxTab(page);
    const before = asked(api);
    const pushedAt = Date.now();

    const [faxId] = faxArrives(page, 1);
    faxPushArrives(page, pushOf(THEM, faxId));

    await expect(page.getByText(`New fax from ${THEM}`)).toBeVisible();
    await expect.poll(() => asked(api)).toBeGreaterThan(before);
    await expect(page.locator('.mcm-row').nth(1).getByText('1 new')).toBeVisible();
    await expect(tabTotal(page)).toHaveText('1');
    /* Well inside the 30 seconds the refresh waits: it was the push. */
    expect(Date.now() - pushedAt).toBeLessThan(15_000);
    /* The refresh asked which fax it was - without marking anything read - so
       that it could tell it was the one the push had announced. */
    await expect
      .poll(() => api.calls.some((call) => call.url.endsWith('/api/fax/list') && call.body?.peek === true && (call.body?.filters as any)?.direction === 'inbound'))
      .toBe(true);
    await expect(page.locator('.mcm-row').nth(1).getByText('1 new')).toBeVisible();

    /* The refresh the push set off saw the count rise, and said nothing more. */
    await settle(page);
    expect(await faxToasts(page)).toBe(1);
  });

  test('the same event delivered twice is one announcement', async ({ page }) => {
    await openFaxTab(page);
    const [faxId] = faxArrives(page, 1);
    faxPushArrives(page, pushOf(THEM, faxId));
    await expect(page.getByText(`New fax from ${THEM}`)).toBeVisible();
    faxPushArrives(page, pushOf(THEM, faxId));
    await settle(page);
    expect(await faxToasts(page)).toBe(1);
  });

  test('a second fax from the same sender is announced too', async ({ page }) => {
    await openFaxTab(page);
    const [first] = faxArrives(page, 1);
    faxPushArrives(page, pushOf(THEM, first));
    await expect(page.locator('.mcm-row').nth(1).getByText('1 new')).toBeVisible();
    await expect.poll(() => faxToasts(page)).toBe(1);
    await settle(page);

    const [second] = faxArrives(page, 1);
    faxPushArrives(page, pushOf(THEM, second));
    await expect(page.locator('.mcm-row').nth(1).getByText('2 new')).toBeVisible();
    await settle(page);
    expect(await faxToasts(page)).toBe(2);
  });

  test('a second fax whose push never came is still announced, seconds after the first', async ({ page }) => {
    await openFaxTab(page);
    const [first] = faxArrives(page, 1);
    faxPushArrives(page, pushOf(THEM, first));
    await expect.poll(() => faxToasts(page)).toBe(1);
    await settle(page);

    /* Same sender, moments later, and nothing over the socket: only the
       refresh sees it. It is a different fax - its id says so - and is said. */
    faxArrives(page, 1);
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')); });
    await expect(page.locator('.mcm-row').nth(1).getByText('2 new')).toBeVisible();
    await expect.poll(() => faxToasts(page)).toBe(2);
  });

  test('when the 30-second refresh finds the fax first, the push that follows says nothing', async ({ page }) => {
    await page.clock.install();
    const api = await openFaxTab(page);
    const before = asked(api);

    const [faxId] = faxArrives(page, 1);
    await page.clock.fastForward(31_000);
    await expect(page.getByText(`New fax from ${THEM}`)).toBeVisible();
    await expect.poll(() => asked(api)).toBeGreaterThan(before);

    faxPushArrives(page, pushOf(THEM, faxId));
    await expect.poll(() => asked(api)).toBeGreaterThan(before + 1);
    await page.clock.runFor(1_500);
    expect(await faxToasts(page)).toBe(1);
  });

  test('a fax whose sender the carrier did not give is announced without a number, once', async ({ page }) => {
    await page.clock.install();
    await openFaxTab(page);
    const [faxId] = faxArrives(page, 1);
    /* `from` is null in the payload; the stored notification says "an unknown number". */
    faxPushArrives(page, { ...pushOf(THEM, faxId), from: null, pages: null }, { from: 'an unknown number', didNumber: FAX_LINE });

    await expect(page.getByText('New fax received')).toBeVisible();
    await expect(tabTotal(page)).toHaveText('1');
    /* The refresh knows whose conversation it is, and still does not say it again. */
    await page.clock.runFor(1_500);
    expect(await faxToasts(page)).toBe(1);
  });

  test('an event with nothing in it at all is announced from its notification, once', async ({ page }) => {
    const api = await openFaxTab(page);
    const before = asked(api);

    faxArrives(page, 1);
    /* The event carries nothing; the sender is in the stored notification. */
    faxPushArrives(page, null, { from: THEM, didNumber: FAX_LINE });

    await expect(page.getByText(`New fax from ${THEM}`)).toBeVisible();
    await expect.poll(() => asked(api)).toBeGreaterThan(before);
    await expect(tabTotal(page)).toHaveText('1');
    await settle(page);
    expect(await faxToasts(page)).toBe(1);
  });

  test('it is announced on another page of the portal, where no fax list is showing', async ({ page }) => {
    const api = await open(page, '/admin-settings/people');
    await expect(page.getByRole('button', { name: /actions for Grace Hopper/i })).toBeVisible();

    faxPushArrives(page, pushOf('+14155557777', 'fax-elsewhere', FAX_LINE_2));

    await expect(page.getByText('New fax from +14155557777')).toBeVisible();
    expect(await faxToasts(page)).toBe(1);
    /* Nothing on this page reads the conversations, so none were asked for. */
    expect(asked(api)).toBe(0);
  });

  test('a notification of another kind announces no fax and asks for nothing', async ({ page }) => {
    const api = await openFaxTab(page);
    const before = asked(api);
    /* What the number-purchase failure notice looks like on the same socket. */
    socketEmits(page, 'did_purchase');
    socketEmits(page, 'notification-unread', { unread: 1, unreadSMS: 0 });
    await settle(page);
    expect(await faxToasts(page)).toBe(0);
    expect(asked(api)).toBe(before);
  });
});

test.describe('the bell and the link', () => {
  /* A plan with text messages too: the Inbox then has two tabs and opens on SMS. */
  const openInbox = async (page: Page, path: string) => {
    await mockApi(page, { fax: { threads: 2, withSms: true } });
    await signedIn(page);
    await page.goto(path);
    await expect(page.getByRole('tab', { name: /Fax/ })).toBeVisible();
  };
  const faxTab = (page: Page) => page.getByRole('tab', { name: /Fax/ });
  const smsTab = (page: Page) => page.getByRole('tab', { name: /SMS/ });

  test('the Inbox opens on SMS, and /inbox?tab=fax opens it on the Fax tab', async ({ page }) => {
    await openInbox(page, '/inbox');
    await expect(smsTab(page)).toHaveAttribute('data-state', 'active');

    /* Where the "new fax" email and the bell's fax notification send somebody. */
    await openInbox(page, '/inbox?tab=fax');
    await expect(faxTab(page)).toHaveAttribute('data-state', 'active');
    await expect(page.getByText('Fax number')).toBeVisible();
    await expect(page.locator('.mcm-row').first()).toBeVisible();
  });

  test('it does not pull the person back once they have switched tab', async ({ page }) => {
    await openInbox(page, '/inbox?tab=fax');
    await expect(faxTab(page)).toHaveAttribute('data-state', 'active');

    await smsTab(page).click();
    await expect(smsTab(page)).toHaveAttribute('data-state', 'active');
    /* The address stops saying "fax", so a reload stays where the person is. */
    await expect.poll(() => new URL(page.url()).searchParams.has('tab')).toBe(false);
    await page.waitForTimeout(1_000);
    await expect(smsTab(page)).toHaveAttribute('data-state', 'active');
  });

  test('the bell shows a fax notification as a fax, and it leads to the Fax tab', async ({ page }) => {
    await mockApi(page, {
      fax: { threads: 2, withSms: true },
      socket: {
        notifications: [{
          _id: 'notice-1', type: 'fax_received', from: THEM, didNumber: FAX_LINE,
          description: `New fax from ${THEM}`, unread: true, time: new Date().toISOString(),
        }],
      },
    });
    await signedIn(page);
    await page.goto('/admin-settings/people');
    await expect.poll(() => socketConnected(page)).toBe(true);
    socketEmits(page, 'notification-unread', { unread: 1, unreadSMS: 0 });

    /* The bell, by the count it now carries. */
    await page.locator('span.min-h-9.min-w-9').filter({ hasText: /^1$/ }).click();
    const notice = page.getByRole('button', { name: /^Unread: Fax: New fax from/ });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(`New fax from ${THEM}`);
    /* Its source is Fax, and that opens the Inbox on the Fax tab. */
    await notice.getByRole('button', { name: /Open Inbox/ }).click();
    await expect(page).toHaveURL(/\/inbox/);
    await expect(faxTab(page)).toHaveAttribute('data-state', 'active');
  });
});
