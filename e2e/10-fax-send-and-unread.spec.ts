import { expect, test, type Page } from '@playwright/test';
import { FAX_LINE, faxArrives, mockApi, signedIn, type MockOptions, type Recorder } from './support/api-mock';

/*
 * Fax, second round - the portal's half of docs/FAX-V2-CONTRACT.md.
 *
 * What is asserted here is mostly what was SENT, not what was drawn. Each of
 * these features is an agreement with a server that was being written at the
 * same time, so the request body is the thing that has to be right:
 *
 *   1  a fax carries one idempotency key: the same one on a second press and
 *      on a retry, a new one when the fax changes
 *   3  unread counts on the rows and the Fax tab, cleared by opening
 *   4  a filter sends the agreed field, and `peek` so it clears nothing
 *   5  "Send again" re-sends the failed fax's own details, with a new key
 *   2  the bill shown is the settled one
 */

const KEY = /^[A-Za-z0-9_-]{16,64}$/;

/* Three pages, by its own page tree - the composer reads the count from here. */
const PDF = {
  name: 'contract.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 3/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'),
};

const openInbox = async (page: Page, fax: NonNullable<MockOptions['fax']>): Promise<Recorder> => {
  const api = await mockApi(page, { fax });
  await signedIn(page);
  await page.goto('/inbox');
  await expect(page.getByText('Fax number')).toBeVisible();
  await expect(page.locator('.mcm-row').first()).toBeVisible();
  return api;
};

const compose = async (page: Page, to: string) => {
  await page.locator('.mcm-col-head').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Send New Fax' }).click();
  await page.getByLabel('Recipient').fill(to);
  await page.locator('#fax-file-upload').setInputFiles(PDF);
  await expect(page.locator('.mcm-doc')).toContainText('3 pages');
};

const sendButton = (page: Page) => page.getByRole('button', { name: 'Send Fax' });
const sends = (api: Recorder) => api.calls.filter((call) => call.url.endsWith('/api/fax/send'));
const keyOf = (call: { body: Record<string, unknown> | null }) => String(call.body?.idempotency_key);

/* The window is come back to. The list of conversations is asked for again. */
const comeBackToWindow = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event('focus')); });

const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));

test.describe('sending a fax once', () => {
  test('two presses of Send in the same moment send one fax', async ({ page }) => {
    const api = await openInbox(page, { threads: 2 });
    await compose(page, '+14155559000');

    /* Both clicks land before the screen has had a chance to disable the
       button, which is the case a disabled button does not cover. */
    await sendButton(page).evaluate((button) => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });

    await expect(page.getByText('Fax sent successfully')).toBeVisible();
    await expect(sendButton(page)).toHaveCount(0);

    expect(sends(api), 'the second press reached the server').toHaveLength(1);
    expect(api.count('/api/media/upload/url'), 'the second press uploaded the PDF again').toBe(1);
    expect(sends(api)[0].body).toMatchObject({ from: FAX_LINE, to: '+14155559000', pageCount: 3 });
    expect(keyOf(sends(api)[0])).toMatch(KEY);
  });

  test('a retry after the connection dropped carries the same key, and is not sent twice', async ({ page }) => {
    /* The first request arrives and the fax goes; the answer is lost. Nobody
       on this side can tell that from a request that never arrived. */
    const api = await openInbox(page, { threads: 2, send: 'answer-lost' });
    await compose(page, '+14155559000');

    await sendButton(page).click();
    await expect(page.getByText(/may not have been sent/).first()).toBeVisible();
    /* Still open, still filled in, ready to be pressed again. */
    await expect(sendButton(page)).toBeEnabled();
    await expect(page.locator('.mcm-doc')).toBeVisible();

    await sendButton(page).click();
    await expect(page.getByText('Already sent - not sent again.')).toBeVisible();
    await expect(sendButton(page)).toHaveCount(0);

    expect(sends(api)).toHaveLength(2);
    expect(keyOf(sends(api)[0])).toMatch(KEY);
    expect(keyOf(sends(api)[1]), 'the retry was sent with a different key').toBe(keyOf(sends(api)[0]));
  });

  test('changing who the fax is to makes it a new fax, with a new key', async ({ page }) => {
    const api = await openInbox(page, { threads: 2, send: 'answer-lost' });
    await compose(page, '+14155559000');

    await sendButton(page).click();
    await expect(page.getByText(/may not have been sent/).first()).toBeVisible();

    await page.getByLabel('Recipient').fill('+14155559001');
    await sendButton(page).click();
    /* Not "already sent": this one is to somebody else. */
    await expect(page.getByText('Fax sent successfully')).toBeVisible();

    expect(sends(api)).toHaveLength(2);
    expect(sends(api)[1].body).toMatchObject({ to: '+14155559001' });
    expect(keyOf(sends(api)[1])).toMatch(KEY);
    expect(keyOf(sends(api)[1]), 'a different fax reused the first one\'s key').not.toBe(keyOf(sends(api)[0]));
  });

  test('"already being sent" is shown as the server says it, and the composer stays open', async ({ page }) => {
    const api = await openInbox(page, { threads: 2, send: 'conflict' });
    await compose(page, '+14155559000');

    await sendButton(page).click();
    await expect(page.getByText('This fax is already being sent.').first()).toBeVisible();
    await expect(sendButton(page)).toBeEnabled();
    await expect(page.getByLabel('Recipient')).toHaveValue('+14155559000');
    await expect(page.locator('.mcm-doc')).toBeVisible();
    await expect(page.getByText('Fax sent successfully')).toHaveCount(0);

    /* Pressing again asks about the same fax, not a new one. */
    await sendButton(page).click();
    await expect.poll(() => sends(api).length).toBe(2);
    expect(keyOf(sends(api)[1])).toBe(keyOf(sends(api)[0]));
  });
});

test.describe('unread faxes', () => {
  test('a count on the row and on the Fax tab, cleared by opening the conversation', async ({ page }) => {
    const api = await openInbox(page, { threads: 3, unread: [0, 2, 1] });
    const rows = page.locator('.mcm-row');
    const tabTotal = page.getByRole('tab', { name: /Fax/ }).locator('.mcm-badge');

    await expect(rows.nth(1).getByText('2 new')).toBeVisible();
    await expect(rows.nth(2).getByText('1 new')).toBeVisible();
    await expect(rows.nth(0).getByText(/ new$/)).toHaveCount(0);
    await expect(tabTotal).toHaveText('3');
    /* Faxes that were already waiting are not announced as new. */
    await expect(page.getByText(/New fax (from|received)/)).toHaveCount(0);

    await rows.nth(1).click();
    await expect(page.locator('.mcm-bub').first()).toBeVisible();
    await expect(rows.nth(1).getByText(/ new$/)).toHaveCount(0);
    await expect(rows.nth(2).getByText('1 new')).toBeVisible();
    await expect(tabTotal).toHaveText('1');

    /* The read that clears the count is the plain one: page 1, no peek. */
    expect(api.lastBody('/api/fax/list')).toEqual({
      search: '', page: 1, limit: 25, filters: { faxMessageId: `${FAX_LINE.slice(1)}_14155551001` },
    });

    await rows.nth(2).click();
    await expect(tabTotal).toHaveCount(0);
  });

  test('a fax that arrives while the page is open is announced once, when the window is come back to', async ({ page }) => {
    const api = await openInbox(page, { threads: 3, unread: [0, 2, 0] });
    const rows = page.locator('.mcm-row');
    const tabTotal = page.getByRole('tab', { name: /Fax/ }).locator('.mcm-badge');
    await expect(tabTotal).toHaveText('2');
    await expect(page.getByText(/New fax (from|received)/)).toHaveCount(0);

    const asked = api.count('/api/fax/to-number-list');
    faxArrives(page, 2);
    await comeBackToWindow(page);

    await expect(page.getByText('New fax from +14155551002')).toHaveCount(1);
    await expect(rows.nth(2).getByText('1 new')).toBeVisible();
    await expect(tabTotal).toHaveText('3');
    expect(api.count('/api/fax/to-number-list')).toBeGreaterThan(asked);

    /* Coming back again with nothing new says nothing new. */
    await page.locator('.Toastify__close-button').click();
    await expect(page.getByText(/New fax (from|received)/)).toHaveCount(0);
    await comeBackToWindow(page);
    await expect.poll(() => api.count('/api/fax/to-number-list')).toBeGreaterThan(asked + 1);
    await expect(page.getByText(/New fax (from|received)/)).toHaveCount(0);
  });

  test('the list is asked for again every 30 seconds while the Fax tab is showing', async ({ page }) => {
    await page.clock.install();
    const api = await openInbox(page, { threads: 3 });
    await expect(page.locator('.mcm-bub').first()).toBeVisible();
    const asked = api.count('/api/fax/to-number-list');

    faxArrives(page, 1);
    await page.clock.fastForward(31_000);

    await expect(page.getByText('New fax from +14155551001')).toBeVisible();
    await expect(page.locator('.mcm-row').nth(1).getByText('1 new')).toBeVisible();
    expect(api.count('/api/fax/to-number-list')).toBeGreaterThan(asked);
  });

  test('a fax arriving in the conversation on screen is read, and its count clears', async ({ page }) => {
    const api = await openInbox(page, { threads: 2 });
    await expect(page.locator('.mcm-bub').first()).toBeVisible();
    const read = api.count('/api/fax/list');

    faxArrives(page, 0);
    await comeBackToWindow(page);

    await expect(page.getByText('New fax from +14155551000')).toBeVisible();
    await expect.poll(() => api.count('/api/fax/list')).toBeGreaterThan(read);
    await expect(page.locator('.mcm-row').first().getByText(/ new$/)).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /Fax/ }).locator('.mcm-badge')).toHaveCount(0);
  });
});

test.describe('filtering a conversation', () => {
  test('each choice sends its field, from page 1, and peeks', async ({ page }) => {
    const api = await openInbox(page, { threads: 2, faxesPerThread: 6 });
    const faxMessageId = `${FAX_LINE.slice(1)}_14155551000`;
    const choices = page.getByRole('group', { name: 'Show faxes' });
    const bubbles = page.locator('.mcm-bub');
    const lastList = () => api.lastBody('/api/fax/list');

    /* Six faxes: sent and received alternate, and the fifth failed. */
    await expect(bubbles).toHaveCount(6);
    await expect(choices.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(lastList()).toEqual({ search: '', page: 1, limit: 25, filters: { faxMessageId } });

    await choices.getByRole('button', { name: 'Failed' }).click();
    await expect(bubbles).toHaveCount(1);
    await expect(choices.getByRole('button', { name: 'Failed' })).toHaveAttribute('aria-pressed', 'true');
    expect(lastList()).toEqual({ search: '', page: 1, limit: 25, filters: { faxMessageId, status: 'failed' }, peek: true });

    await choices.getByRole('button', { name: 'Sent' }).click();
    await expect(bubbles).toHaveCount(3);
    expect(lastList()).toEqual({ search: '', page: 1, limit: 25, filters: { faxMessageId, direction: 'outbound' }, peek: true });

    await choices.getByRole('button', { name: 'Received' }).click();
    await expect(bubbles).toHaveCount(3);
    expect(lastList()).toEqual({ search: '', page: 1, limit: 25, filters: { faxMessageId, direction: 'inbound' }, peek: true });

    /* Nothing the server would refuse was ever sent. */
    const refused = api.calls.filter((call) => call.url.endsWith('/api/fax/list')).filter((call) => {
      const filters = (call.body?.filters || {}) as Record<string, unknown>;
      return Object.keys(filters).some((key) => !['faxMessageId', 'direction', 'status'].includes(key));
    });
    expect(refused).toHaveLength(0);

    /* Another conversation starts from All again. */
    await page.locator('.mcm-row').nth(1).click();
    await expect(choices.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await expect(bubbles).toHaveCount(6);
    expect(lastList()).toEqual({ search: '', page: 1, limit: 25, filters: { faxMessageId: `${FAX_LINE.slice(1)}_14155551001` } });
  });

  test('a filtered view does not mark the conversation read; All does', async ({ page }) => {
    const api = await openInbox(page, { threads: 2, faxesPerThread: 6 });
    const choices = page.getByRole('group', { name: 'Show faxes' });
    const badge = page.locator('.mcm-row').first().getByText('1 new');

    await choices.getByRole('button', { name: 'Failed' }).click();
    await expect(page.locator('.mcm-bub')).toHaveCount(1);
    const read = api.count('/api/fax/list');

    faxArrives(page, 0);
    await comeBackToWindow(page);
    await expect(badge).toBeVisible();
    /* The conversation was read again, to show the fax if it is a failed one -
       with peek, so the count is still there afterwards. */
    await expect.poll(() => api.count('/api/fax/list')).toBeGreaterThan(read);
    expect(api.lastBody('/api/fax/list')).toMatchObject({ peek: true });
    await comeBackToWindow(page);
    await expect(badge).toBeVisible();

    await choices.getByRole('button', { name: 'All' }).click();
    await expect(badge).toHaveCount(0);
  });

  test('a filter with nothing in it says what is empty', async ({ page }) => {
    /* Four faxes, none failed. */
    await openInbox(page, { threads: 1, faxesPerThread: 4 });
    await page.getByRole('group', { name: 'Show faxes' }).getByRole('button', { name: 'Failed' }).click();
    await expect(page.getByText('No failed faxes in this conversation.')).toBeVisible();
    /* The way back is still there. */
    await expect(page.getByRole('group', { name: 'Show faxes' }).getByRole('button', { name: 'All' })).toBeVisible();
  });
});

test.describe('sending a failed fax again', () => {
  test('it asks first, then sends that fax\'s own details with a key of its own', async ({ page }) => {
    const api = await openInbox(page, { threads: 2, faxesPerThread: 4, failedFax: true });
    const failed = page.locator('.mcm-bub').last();
    await expect(failed).toContainText('Failed');

    /* Only the failed one offers it. */
    await expect(page.getByRole('button', { name: 'Send again' })).toHaveCount(1);

    await failed.getByRole('button', { name: 'Send again' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Send this fax to +14155551000 again? 4 pages will be charged.');
    expect(api.count('/api/fax/send'), 'the fax was sent before the question was answered').toBe(0);

    /* Saying no sends nothing. */
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(api.count('/api/fax/send')).toBe(0);

    await failed.getByRole('button', { name: 'Send again' }).click();
    await dialog.getByRole('button', { name: 'Send fax' }).click();
    await expect(page.getByText('Fax sent successfully')).toBeVisible();
    await expect(dialog).toHaveCount(0);

    expect(sends(api)).toHaveLength(1);
    expect(sends(api)[0].body).toEqual({
      from: FAX_LINE,
      to: '+14155551000',
      /* The stored copy, which is the one the mock's faxes carry. */
      mediaUrl: 'https://api.example.invalid/api/media/direct/c/fax/document-3.pdf',
      pageCount: 4,
      fileName: 'document-3.pdf',
      idempotency_key: expect.stringMatching(KEY),
    });

    /* Doing it again is another fax, not a repeat of that one. */
    await failed.getByRole('button', { name: 'Send again' }).click();
    await dialog.getByRole('button', { name: 'Send fax' }).click();
    await expect.poll(() => sends(api).length).toBe(2);
    await expect(dialog).toHaveCount(0);
    expect(keyOf(sends(api)[1])).toMatch(KEY);
    expect(keyOf(sends(api)[1]), '"Send again" reused a key').not.toBe(keyOf(sends(api)[0]));
    await expect(page.getByText('Already sent - not sent again.')).toHaveCount(0);
  });

  test('a lost answer leaves the question up, and the next press is the same fax', async ({ page }) => {
    const api = await openInbox(page, { threads: 1, faxesPerThread: 4, failedFax: true, send: 'answer-lost' });
    await page.locator('.mcm-bub').last().getByRole('button', { name: 'Send again' }).click();
    const dialog = page.getByRole('dialog');

    await dialog.getByRole('button', { name: 'Send fax' }).click();
    await expect(page.getByText(/may not have been sent/).first()).toBeVisible();
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Send fax' }).click();
    await expect(page.getByText('Already sent - not sent again.')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect(sends(api)).toHaveLength(2);
    expect(keyOf(sends(api)[1])).toBe(keyOf(sends(api)[0]));
  });
});

test('a fax the carrier cut short shows what was sent and what it came to', async ({ page }) => {
  await openInbox(page, { threads: 1, faxesPerThread: 4, settledFax: true });
  const first = page.locator('.mcm-bub').first();
  /* Five pages asked for and charged at $0.035; three sent, settled at $0.021. */
  await expect(first).toContainText('3 pages sent of 5');
  await expect(first).toContainText('$0.021');
  await expect(first).not.toContainText('$0.035');
  /* A fax with no settlement reads as it always did. */
  await expect(page.locator('.mcm-bub').nth(2)).toContainText('3 pages');
  await expect(page.locator('.mcm-bub').nth(2)).toContainText('$0.021');
});

test.describe('on a small phone (360x640)', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  const inside = (page: Page, selector: string) =>
    page.locator(selector).first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= window.innerWidth + 1;
    });

  test('the unread counts and the filter row fit, and the header keeps the number', async ({ page }) => {
    await openInbox(page, { threads: 3, faxesPerThread: 24, unread: [0, 120, 1], failedFax: true, settledFax: true });

    /* The list, with a three-figure count on a row and on the tab. */
    const row = page.locator('.mcm-row').nth(1);
    await expect(row.getByText('99+ new')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Fax/ }).locator('.mcm-badge')).toHaveText('99+');
    expect(await inside(page, '.mcm-seg .mcm-badge'), 'the total runs off the Fax tab').toBe(true);
    expect(await sidewaysOverflow(page), 'the list scrolls sideways').toBe(0);
    /* A tab with a count is no taller than the tab beside it would be. */
    const tabHeight = await page.getByRole('tab', { name: /Fax/ }).evaluate((el) => el.getBoundingClientRect().height);
    expect(tabHeight).toBeLessThanOrEqual(30);

    await row.click();
    await expect(page.locator('.mcm-bub').first()).toBeVisible();
    const choices = page.getByRole('group', { name: 'Show faxes' });
    await expect(choices).toBeVisible();
    expect(await sidewaysOverflow(page), 'the filter row made the page scroll sideways').toBe(0);

    /* All four choices are whole, on one line, inside the window. */
    const buttons = await choices.getByRole('button').evaluateAll((all) =>
      all.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          label: el.textContent,
          top: Math.round(r.top),
          inWindow: r.left >= -1 && r.right <= window.innerWidth + 1,
          clipped: el.scrollWidth - el.clientWidth > 1,
        };
      }),
    );
    expect(buttons.map((b) => b.label)).toEqual(['All', 'Sent', 'Received', 'Failed']);
    expect(buttons.every((b) => b.inWindow), 'a filter choice is outside the window').toBe(true);
    expect(buttons.some((b) => b.clipped), 'a filter label is cut off').toBe(false);
    expect(new Set(buttons.map((b) => b.top)).size, 'the filter choices wrapped onto two lines').toBe(1);

    /* The header still has room for who the thread is with (as 08 asks). */
    const number = page.locator('.mcm-thread-head .mcm-thread-num .mcm-num').first();
    const shown = await number.evaluate((el) => ({ clipped: el.scrollWidth - el.clientWidth > 1, width: el.getBoundingClientRect().width }));
    expect(shown.width, 'the other party\'s number has no room in the header').toBeGreaterThan(80);
    expect(shown.clipped, 'the other party\'s number is cut off').toBe(false);
    expect(await inside(page, '.mcm-thread-head'), 'the thread header is not in the window').toBe(true);

    /* The thread still scrolls inside itself with the row above it. */
    const thread = await page.locator('.mcm-thread').evaluate((el) => ({
      scrolls: ['auto', 'scroll'].includes(getComputedStyle(el).overflowY) && el.scrollHeight - el.clientHeight > 1,
      endsInWindow: el.getBoundingClientRect().bottom <= window.innerHeight + 1,
    }));
    expect(thread.scrolls, 'the thread no longer scrolls inside itself').toBe(true);
    expect(thread.endsInWindow, 'the thread runs past the bottom of the window').toBe(true);

    /* "Send again" and the settled bill do not widen a bubble past the thread. */
    await expect(page.getByRole('button', { name: 'Send again' }).last()).toBeVisible();
    const widest = await page.evaluate(() => {
      const box = document.querySelector('.mcm-thread')!.getBoundingClientRect();
      return Math.max(...[...document.querySelectorAll('.mcm-bub')].map((b) => b.getBoundingClientRect().right - box.right));
    });
    expect(widest, 'a fax bubble is wider than the thread').toBeLessThanOrEqual(1);

    /* The newest fax here is one we sent, so it sits on the right, under the
       floating "New fax" button's side of the thread. Neither it nor its
       "Send again" may be covered. */
    await page.locator('.mcm-thread').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const covered = await page.evaluate(() => {
      const button = document.querySelector('button[title="Send new fax"]')!.getBoundingClientRect();
      const bubbles = [...document.querySelectorAll('.mcm-bub')];
      const last = bubbles[bubbles.length - 1].getBoundingClientRect();
      const w = Math.min(button.right, last.right) - Math.max(button.left, last.left);
      const h = Math.min(button.bottom, last.bottom) - Math.max(button.top, last.top);
      return w > 0 && h > 0 ? Math.round(w * h) : 0;
    });
    expect(covered, 'the floating button covers part of the newest fax').toBe(0);

    await choices.getByRole('button', { name: 'Failed' }).click();
    await expect(choices.getByRole('button', { name: 'Failed' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.mcm-bub').first()).toBeVisible();
    expect(await sidewaysOverflow(page), 'a filtered view scrolls sideways').toBe(0);

    /* The question before "Send again" fits the window too. */
    await page.getByRole('button', { name: 'Send again' }).last().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('again?');
    const fits = await dialog.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= -1 && r.top >= -1 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1;
    });
    expect(fits, 'the "Send again" question is larger than the window').toBe(true);
    await expect(dialog.getByRole('button', { name: 'Send fax' })).toBeInViewport();
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    /* Back at the list, the count that was opened is gone. */
    await page.getByRole('button', { name: 'Back to fax conversations' }).click();
    await expect(page.locator('.mcm-row').nth(1).getByText(/ new$/)).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /Fax/ }).locator('.mcm-badge')).toHaveText('1');
  });
});
