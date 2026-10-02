import { expect, test, type Page } from '@playwright/test';
import { FAX_LINE, faxSettles, mockApi, signedIn, type MockOptions, type Recorder } from './support/api-mock';

/*
 * What somebody sees when a fax fails, and while one is on its way.
 *
 * From the first real fax sent on the live site (2 Oct 2026): the carrier
 * failed it with `fax_signaling_error`, the person pressed Send again and it
 * was delivered. The platform did the right thing throughout; the screen did
 * not. It said "Reason: Fax Signaling Error", went on showing "Sending" long
 * after the carrier had answered, told somebody on the Failed filter there
 * were no failed faxes, and called the document by the random name it was
 * stored under.
 *
 *   G1  a failed fax says why in a sentence, with the carrier's code kept in
 *       small print; a conversation's row says "Failed", not "failed"
 *   G2  an open conversation with a fax still on its way is asked for again
 *       every five seconds, and not at all once every fax in it is finished
 *   G3  the bubble is titled with the name the document was attached under
 *   G4  the carrier is not asked for a preview nobody opens
 */

const CONVERSATION = `${FAX_LINE.slice(1)}_14155551000`;

const openInbox = async (page: Page, fax: NonNullable<MockOptions['fax']>): Promise<Recorder> => {
  const api = await mockApi(page, { fax });
  await signedIn(page);
  await page.goto('/inbox');
  await expect(page.getByText('Fax number')).toBeVisible();
  await expect(page.locator('.mcm-bub').first()).toBeVisible();
  return api;
};

const lastBubble = (page: Page) => page.locator('.mcm-bub').last();
/* Reads of the open conversation, filtered or not, watch included. */
const reads = (api: Recorder) =>
  api.calls.filter((call) => call.url.endsWith('/api/fax/list') && (call.body?.filters as any)?.faxMessageId === CONVERSATION);

test.describe('why a fax failed', () => {
  const CASES = [
    {
      name: 'a signalling error, not charged: try again',
      failure: { reason: 'fax_signaling_error', detail: 'fs_fax_diconnected_after_permitted_retries', settledCost: 0 },
      sentence: 'The other fax machine answered, but the two could not complete the connection. This is usually temporary. Nothing was charged - try Send again.',
      code: 'Carrier code: fax_signaling_error · fs_fax_diconnected_after_permitted_retries',
    },
    {
      name: 'a number that does not exist: check it',
      failure: { reason: 'receiver_unallocated_number', settledCost: 0 },
      sentence: 'This number does not exist. Nothing was charged - check it: Send again will not help.',
      code: 'Carrier code: receiver_unallocated_number',
    },
    {
      /* No settled figure came with this one, so nothing is claimed about the charge. */
      name: 'a problem on our side: contact support, with the code',
      failure: { reason: 'account_disabled' },
      sentence: 'This fax could not be sent because of a problem on our side. Contact support and quote the code below.',
      code: 'Carrier code: account_disabled',
    },
  ];

  for (const { name, failure, sentence, code } of CASES) {
    test(name, async ({ page }) => {
      await openInbox(page, { threads: 2, failedFax: true, failure });
      const bubble = lastBubble(page);
      await expect(bubble.getByTestId('fax-status')).toHaveText('Failed');
      await expect(bubble.getByTestId('fax-failure')).toContainText(sentence);
      /* The carrier's own code stays on the screen, small, for whoever is asked to help. */
      await expect(bubble.getByTestId('fax-failure-code')).toHaveText(code);
      /* And is not what the person is given to read. */
      await expect(bubble).not.toContainText('Reason:');
      expect(await bubble.getByTestId('fax-failure').locator('p').first().innerText()).not.toMatch(/_/);
    });
  }

  test('a reason this page has not met still gets a sentence, and its code', async ({ page }) => {
    await openInbox(page, { threads: 2, failedFax: true, failure: { reason: 'carrier_invented_this_today' } });
    const bubble = lastBubble(page);
    await expect(bubble.getByTestId('fax-failure')).toContainText(
      'The fax could not be sent. Try Send again; if it keeps failing, contact support and quote the code below.',
    );
    await expect(bubble.getByTestId('fax-failure-code')).toHaveText('Carrier code: carrier_invented_this_today');
  });

  test('a conversation\'s row says how its last fax stands, as a word', async ({ page }) => {
    await openInbox(page, { threads: 4 });
    const previews = page.locator('.mcm-row');
    await expect(previews.nth(0)).toContainText('Delivered');
    await expect(previews.nth(1)).toContainText('Received');
    await expect(previews.nth(3)).toContainText('Failed');
    /* Not the stored status as it came. */
    for (const raw of ['delivered', 'received', 'failed']) {
      await expect(page.locator('.mcm-row').getByText(raw, { exact: true })).toHaveCount(0);
    }
  });
});

test.describe('a fax that is still on its way', () => {
  test('turns to Delivered without a reload, and then is not asked for again', async ({ page }) => {
    await page.clock.install();
    const api = await openInbox(page, { threads: 2, inFlight: {} });
    const bubble = lastBubble(page);
    await expect(bubble.getByTestId('fax-status')).toHaveText('Sending…');
    await expect(page.locator('.mcm-row').first()).toContainText('Sending…');

    /* Asked for again every five seconds while it is on its way. */
    const opened = reads(api).length;
    await page.clock.runFor(5_000);
    await expect.poll(() => reads(api).length).toBeGreaterThan(opened);
    await page.clock.runFor(5_000);
    await expect.poll(() => reads(api).length).toBeGreaterThan(opened + 1);
    await expect(bubble.getByTestId('fax-status')).toHaveText('Sending…');

    /* The carrier delivers it. Nothing is pushed: the next look finds out. */
    faxSettles(page, 'delivered');
    await page.clock.runFor(5_000);
    await expect(bubble.getByTestId('fax-status')).toHaveText('Delivered');
    await expect(page.locator('.mcm-row').first()).toContainText('Delivered');

    /* Every fax in the conversation is finished now, so it is left alone:
       twenty seconds pass and it is not read once. */
    await page.clock.runFor(1_000);
    await page.waitForTimeout(500);
    const settled = reads(api).length;
    await page.clock.runFor(20_000);
    await page.waitForTimeout(500);
    expect(reads(api).length).toBe(settled);
  });

  test('a conversation where every fax is finished is read once and left alone', async ({ page }) => {
    await page.clock.install();
    const api = await openInbox(page, { threads: 2 });
    await expect(lastBubble(page)).toBeVisible();
    const opened = reads(api).length;
    await page.clock.runFor(25_000);
    await page.waitForTimeout(500);
    expect(reads(api).length).toBe(opened);
  });

  test('somebody waiting on the Failed filter sees the fax when it fails, without a reload', async ({ page }) => {
    await page.clock.install();
    const api = await openInbox(page, { threads: 2, faxesPerThread: 2, inFlight: {} });
    await expect(lastBubble(page).getByTestId('fax-status')).toHaveText('Sending…');

    await page.getByRole('group', { name: 'Show faxes' }).getByRole('button', { name: 'Failed' }).click();
    await expect(page.getByText('No failed faxes in this conversation.')).toBeVisible();
    const plainReads = () => reads(api).filter((call) => call.body?.peek !== true).length;
    const plainBefore = plainReads();

    /* The whole conversation is watched meanwhile - and with `peek`, so that
       looking for a failure marks nothing read. */
    await page.clock.runFor(5_000);
    await expect.poll(() => reads(api).some((call) => call.body?.peek === true && !(call.body?.filters as any)?.status)).toBe(true);

    faxSettles(page, 'failed', { failureReason: 'fax_signaling_error', settledCost: 0 });
    await page.clock.runFor(5_000);
    await expect(lastBubble(page).getByTestId('fax-status')).toHaveText('Failed');
    await expect(lastBubble(page).getByTestId('fax-failure')).toContainText('Nothing was charged - try Send again.');
    await expect(page.getByText('No failed faxes in this conversation.')).toHaveCount(0);
    /* Every read since the filter went on carried `peek`. */
    expect(plainReads()).toBe(plainBefore);

    /* It has finished, so the watching stops. The 30-second refresh of the
       conversation list comes round once in the meantime and shows the row's
       last activity has moved, which reads the conversation one more time;
       after that it is left alone. */
    await page.clock.runFor(31_000);
    await page.waitForTimeout(500);
    const settled = reads(api).length;
    await page.clock.runFor(20_000);
    await page.waitForTimeout(500);
    expect(reads(api).length).toBe(settled);
  });
});

test.describe('the document keeps its own name', () => {
  test('the bubble is titled with the name the server kept, not the one the file is stored under', async ({ page }) => {
    await openInbox(page, { threads: 2, inFlight: { fileName: 'fax-test-page.pdf' } });
    const title = lastBubble(page).getByTestId('fax-doc-name');
    await expect(title).toHaveText('fax-test-page.pdf');
    await expect(lastBubble(page)).not.toContainText('21281509');
  });

  test('a fax the server kept no name for shows the name it was stored under', async ({ page }) => {
    await openInbox(page, { threads: 2, inFlight: { fileName: null } });
    await expect(lastBubble(page).getByTestId('fax-doc-name')).toHaveText('21281509-6f1c-4c1e-9d3a-7b0c5a1e2f33.pdf');
  });

  test('a name is shown as text, whatever is in it', async ({ page }) => {
    await openInbox(page, { threads: 2, inFlight: { fileName: '<img src=x onerror="window.__ran=1">.pdf' } });
    await expect(lastBubble(page).getByTestId('fax-doc-name')).toHaveText('<img src=x onerror="window.__ran=1">.pdf');
    expect(await lastBubble(page).locator('img').count()).toBe(0);
    expect(await page.evaluate(() => (window as any).__ran)).toBeUndefined();
  });

  test('sending a fax sends the attached file\'s name, and asks the carrier for no preview', async ({ page }) => {
    const api = await openInbox(page, { threads: 2 });
    await page.locator('.mcm-col-head').getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Send New Fax' }).click();
    await page.getByLabel('Recipient').fill('+14155559000');
    await page.locator('#fax-file-upload').setInputFiles({
      name: 'fax-test-page.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'),
    });
    await expect(page.locator('.mcm-doc')).toContainText('1 page');
    await page.getByRole('button', { name: 'Send Fax' }).click();
    await expect(page.getByText('Fax sent successfully')).toBeVisible();

    const sent = api.lastBody('/api/fax/send');
    expect(sent).toMatchObject({ from: FAX_LINE, to: '+14155559000', pageCount: 1, fileName: 'fax-test-page.pdf' });
    /* The stored address is the upload's own, random name; the name sent beside it is the document's. */
    expect(String(sent?.mediaUrl)).toContain('e2e-fax-test-page.pdf');
    expect(Object.keys(sent || {})).not.toContain('storePreview');
    expect(Object.keys(sent || {})).not.toContain('previewFormat');
  });
});
