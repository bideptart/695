import { expect, test, type Page } from '@playwright/test';
import {
  FAX_LINE,
  FAX_LINE_2,
  FAX_NUMBER_ROW,
  ME_UUID,
  OTHER_UUID,
  VOICE_NUMBER_ROW,
  mockApi,
  refusal,
  signedIn,
  type MockOptions,
  type Recorder,
} from './support/api-mock';

/*
 * A fax line's monthly pages: on Billing, and in the composer.
 *
 * Each line includes a number of pages a month (docs/FAX-LICENCE-MODEL.md,
 * "The allowance"). It is per line and not pooled; pages beyond it are charged
 * per page. Every figure on these screens is the server's - POST /api/fax/usage
 * for what each line has used, POST /api/fax/licence for what a line includes
 * and the most pages one fax may carry.
 *
 * The cases these are mostly about are the edges: the warning has to come
 * before pages start to cost money (from four fifths), a line with no
 * allowance has to say so in words and not as "0 of 0", and a document over
 * the page limit has to be stopped in the composer, with the limit.
 */

const fax = (uuid: string, number: string, holder: string | null, first = '', last = '') => ({
  ...FAX_NUMBER_ROW,
  uuid,
  did_number: number,
  user_uuid: holder,
  owner_uuid: holder,
  owner_type: holder ? 'person' : null,
  User: holder ? { first_name: first, last_name: last, email: `${first.toLowerCase()}@example.invalid`, extension: '1002' } : null,
});

const LINES = [
  fax('did-fax-1', '+16146359495', OTHER_UUID, 'Grace', 'Hopper'),
  fax('did-fax-2', FAX_LINE, ME_UUID, 'Ada', 'Lovelace'),
  fax('did-fax-3', FAX_LINE_2, ME_UUID, 'Ada', 'Lovelace'),
  fax('did-fax-4', '+14155550199', null),
];

const line = (did_number: string, user_name: string | null, used: number, remaining: number | null, extra: Record<string, unknown> = {}) => ({
  did_number,
  user_uuid: user_name ? 'someone' : null,
  user_name,
  used,
  remaining,
  faxes: 0,
  pages: used,
  charged_pages: 0,
  cost: 0,
  ...extra,
});

const USAGE = {
  period: '2026-10',
  included_pages: 1000,
  lines: [
    line('+16146359495', 'Grace Hopper', 250, 750, { faxes: 12 }),
    line(FAX_LINE, 'Ada Lovelace', 850, 150, { faxes: 40 }),
    line(FAX_LINE_2, 'Ada Lovelace', 1000, 0, { faxes: 51, pages: 1040, charged_pages: 40, cost: 0.28 }),
    line('+14155550199', null, 0, 1000),
  ],
};

const LICENCE = { held: 5, included_pages: 1000, max_pages_per_fax: 100, max_lines: 10 };

const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));

/* ------------------------------------------------------------------ Billing */

const openUsage = async (page: Page, options: MockOptions = {}): Promise<Recorder> => {
  const api = await mockApi(page, { fax: {}, numbers: LINES, faxLicence: LICENCE, faxUsage: USAGE, ...options });
  await signedIn(page);
  await page.goto('/admin-settings/billing/resources');
  await page.getByRole('button', { name: 'Fax', exact: true }).click();
  await expect(page.getByTestId('fax-usage')).toBeVisible();
  return api;
};

const usageLine = (page: Page, number: string) => page.getByTestId('fax-usage-line').filter({ hasText: number });

test.describe('Billing: fax lines and their pages this month', () => {
  test('each line, whose it is, and pages used of pages included', async ({ page }) => {
    await openUsage(page);
    await expect(page.getByTestId('fax-usage-period')).toHaveText('October 2026');
    await expect(page.getByTestId('fax-usage-line')).toHaveCount(4);

    const grace = usageLine(page, '+16146359495');
    await expect(grace).toContainText('Grace Hopper');
    await expect(grace.getByTestId('fax-usage-used')).toHaveText('250 of 1,000 included pages used');
    await expect(grace.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    await expect(grace).toContainText('12 faxes · 250 pages sent');
    /* A quarter used: no warning, and nothing said about pages beyond it. */
    await expect(grace.getByTestId('fax-usage-warning')).toHaveCount(0);
    await expect(grace.getByTestId('fax-usage-beyond')).toHaveCount(0);

    /* A line nobody holds is said to be nobody's. */
    await expect(usageLine(page, '+14155550199')).toContainText('Nobody');

    /* The licence, in the server's figures. Five held, four lines, one spare. */
    await expect(page.getByTestId('fax-fact-Fax licences')).toHaveText('5 held · 4 in use · 1 spare');
    await expect(page.getByTestId('fax-fact-Pages included')).toHaveText('1,000 a line, each month');
    await expect(page.getByTestId('fax-fact-Most pages in one fax')).toHaveText('100');
  });

  test('from four fifths there is a warning, before any page costs money', async ({ page }) => {
    await openUsage(page);
    const ada = usageLine(page, FAX_LINE);
    await expect(ada.getByTestId('fax-usage-used')).toHaveText('850 of 1,000 included pages used');
    await expect(ada.getByTestId('fax-usage-warning')).toHaveText('150 pages left this month before pages are charged.');
    await expect(ada.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '85');
    await expect(ada.locator('.mcm-soa-bar-fill')).toHaveClass(/warm/);
    /* Nothing has been charged yet. */
    await expect(ada.getByTestId('fax-usage-beyond')).toHaveCount(0);
  });

  test('just under four fifths there is none', async ({ page }) => {
    await openUsage(page, { faxUsage: { ...USAGE, lines: [line(FAX_LINE, 'Ada Lovelace', 799, 201)] } });
    await expect(usageLine(page, FAX_LINE).getByTestId('fax-usage-used')).toHaveText('799 of 1,000 included pages used');
    await expect(usageLine(page, FAX_LINE).getByTestId('fax-usage-warning')).toHaveCount(0);
  });

  test('pages beyond the allowance are shown with what they cost', async ({ page }) => {
    await openUsage(page);
    const full = usageLine(page, FAX_LINE_2);
    await expect(full.getByTestId('fax-usage-used')).toHaveText('1,000 of 1,000 included pages used');
    await expect(full.getByTestId('fax-usage-warning')).toHaveText('All included pages are used. Further pages this month are charged per page.');
    await expect(full.getByTestId('fax-usage-beyond')).toHaveText('40 pages beyond the allowance · $0.28');
    await expect(full.locator('.mcm-soa-bar-fill')).toHaveClass(/hot/);
  });

  test('a line with no allowance says so in words - not "0 of 0", and no bar', async ({ page }) => {
    await openUsage(page, {
      faxLicence: { ...LICENCE, included_pages: null },
      faxUsage: {
        period: '2026-10',
        included_pages: null,
        lines: [line('+16146359495', 'Grace Hopper', 0, null, { faxes: 3, pages: 9, charged_pages: 9, cost: 0.063 })],
      },
    });
    const grace = usageLine(page, '+16146359495');
    await expect(grace.getByTestId('fax-usage-used')).toHaveText('No allowance set — every page is charged per page.');
    await expect(grace.getByRole('progressbar')).toHaveCount(0);
    await expect(grace).not.toContainText('0 of');
    await expect(grace.getByTestId('fax-usage-beyond')).toHaveText('9 pages charged · $0.063');
    await expect(page.getByTestId('fax-fact-Pages included')).toHaveText('No allowance set — every page is charged per page');
  });

  test('when usage cannot be read no figures are shown, and it says so', async ({ page }) => {
    await openUsage(page, { refuse: { '/api/fax/usage': refusal('Unavailable.', undefined, 500) } });
    await expect(page.getByTestId('fax-usage-unreadable')).toContainText('could not be read just now, so no figures are shown');
    await expect(page.getByTestId('fax-usage-line')).toHaveCount(0);
    await expect(page.getByTestId('fax-usage')).not.toContainText('0 of');
  });

  test('a company with no fax line is told so', async ({ page }) => {
    await openUsage(page, { numbers: [], faxUsage: { period: '2026-10', included_pages: 1000, lines: [] } });
    await expect(page.getByTestId('fax-usage-empty')).toHaveText('There are no fax lines on this account.');
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 360, height: 640 } });

    test('the section fits the page: no sideways scroll, every line inside the window', async ({ page }) => {
      await openUsage(page);
      await expect(page.getByTestId('fax-usage-line')).toHaveCount(4);
      expect(await sidewaysOverflow(page), 'the page scrolls sideways').toBe(0);
      const boxes = await page.getByTestId('fax-usage-line').evaluateAll((lines) =>
        lines.map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right };
        }),
      );
      for (const box of boxes) {
        expect(box.left).toBeGreaterThanOrEqual(-1);
        expect(box.right).toBeLessThanOrEqual(360 + 1);
      }
      /* The longest sentence on it wraps inside the card. */
      const warning = await usageLine(page, FAX_LINE_2).getByTestId('fax-usage-warning').boundingBox();
      expect(warning && warning.x >= 0 && warning.x + warning.width <= 360 + 1).toBe(true);
    });
  });
});

/* A fax line's own monthly cost is 0 on purpose - its licence carries the
   charge - and the numbers list under Billing printed that as "0.00 Free". */
test('Billing: a fax line in the numbers list is not called free', async ({ page }) => {
  await mockApi(page, { fax: {}, numbers: [LINES[0], VOICE_NUMBER_ROW], faxLicence: LICENCE, faxUsage: USAGE });
  await signedIn(page);
  await page.goto('/admin-settings/billing/resources');
  /* The tab, not the settings menu's section of the same name. */
  await page.locator('.ptabstrip').getByRole('button', { name: 'Numbers', exact: true }).click();

  const faxRow = page.locator('tbody tr', { hasText: '614' });
  await expect(faxRow.getByTestId('did-cost-fax')).toContainText('Billed with its fax licence');
  await expect(faxRow).not.toContainText('Free');
  await expect(faxRow).not.toContainText('0.00');
  /* A call number whose cost really is 0 is still shown as it was. */
  await expect(page.locator('tbody tr', { hasText: '213' })).toContainText('Free');
});

/* ----------------------------------------------------------------- composer */

/* Three pages, by its own page tree - the composer reads the count from here. */
const PDF = {
  name: 'contract.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 3/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'),
};

const openComposer = async (page: Page, options: MockOptions = {}): Promise<Recorder> => {
  const api = await mockApi(page, { fax: { threads: 2 }, faxLicence: LICENCE, faxUsage: USAGE, ...options });
  await signedIn(page);
  await page.goto('/inbox');
  await expect(page.getByText('Fax number')).toBeVisible();
  await page.locator('.mcm-col-head').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Send New Fax' }).click();
  await expect(page.getByText('New fax', { exact: true })).toBeVisible();
  return api;
};

const attach = async (page: Page) => {
  await page.locator('#fax-file-upload').setInputFiles(PDF);
  await expect(page.locator('.mcm-doc')).toContainText('3 pages');
};
const sendButton = (page: Page) => page.getByRole('button', { name: 'Send Fax' });
const usageWith = (remaining: number | null, included: number | null = 1000) => ({
  period: '2026-10',
  included_pages: included,
  lines: [line(FAX_LINE, 'Ada Lovelace', included === null ? 0 : included - (remaining ?? 0), remaining), line(FAX_LINE_2, 'Ada Lovelace', 0, included)],
});

test.describe('the composer', () => {
  test('says how many included pages the chosen line has left this month', async ({ page }) => {
    await openComposer(page);
    /* The composer opens on the first fax line, which has used 850 of 1,000. */
    await expect(page.locator('.mcm-addr').first()).toContainText(FAX_LINE);
    await expect(page.getByTestId('fax-allowance-line')).toHaveText('150 of 1,000 included pages left this month on this line.');
    /* Nothing is said about a fax that has no document yet. */
    await expect(page.getByTestId('fax-allowance-fax')).toHaveCount(0);
  });

  test('a fax inside the allowance says it costs nothing extra', async ({ page }) => {
    await openComposer(page);
    await page.getByLabel('Recipient').fill('+14155559000');
    await attach(page);
    await expect(page.getByTestId('fax-allowance-fax')).toHaveText('This fax is inside the allowance — nothing extra to pay.');
    await expect(sendButton(page)).toBeEnabled();
  });

  test('a fax partly beyond it says how many of its pages are charged per page', async ({ page }) => {
    await openComposer(page, { faxUsage: usageWith(2) });
    await expect(page.getByTestId('fax-allowance-line')).toHaveText('2 of 1,000 included pages left this month on this line.');
    await attach(page);
    await expect(page.getByTestId('fax-allowance-fax')).toHaveText('1 of its 3 pages is beyond the allowance, charged per page.');
  });

  test('with nothing left, every page is beyond it', async ({ page }) => {
    await openComposer(page, { faxUsage: usageWith(0) });
    await expect(page.getByTestId('fax-allowance-line')).toHaveText(
      'No included pages left this month on this line (1,000 a month) — pages are charged per page.',
    );
    await attach(page);
    await expect(page.getByTestId('fax-allowance-fax')).toHaveText('All 3 pages of this fax are beyond the allowance, charged per page.');
  });

  test('a line with no allowance says so in words', async ({ page }) => {
    await openComposer(page, { faxLicence: { ...LICENCE, included_pages: null }, faxUsage: usageWith(null, null) });
    await expect(page.getByTestId('fax-allowance-line')).toHaveText('No page allowance is set for this line — every page is charged per page.');
    await attach(page);
    await expect(page.getByTestId('fax-allowance-fax')).toHaveText('All 3 pages of this fax are charged per page.');
    await expect(page.getByTestId('fax-allowance')).not.toContainText('0 of');
  });

  test('a document over the most pages in one fax is refused in the composer, with the limit', async ({ page }) => {
    const api = await openComposer(page, { faxLicence: { ...LICENCE, max_pages_per_fax: 2 } });
    await page.getByLabel('Recipient').fill('+14155559000');
    await attach(page);

    await expect(page.getByTestId('fax-page-limit')).toHaveText(
      'This PDF has 3 pages. One fax can carry at most 2 pages, so this one cannot be sent. Split it and send it in parts.',
    );
    await expect(sendButton(page)).toBeDisabled();
    /* Nothing was uploaded and nothing was sent. */
    expect(api.count('/api/media/upload/url')).toBe(0);
    expect(api.count('/api/fax/send')).toBe(0);
  });

  test('with no page limit from the server, the composer applies none', async ({ page }) => {
    await openComposer(page, { faxLicence: { ...LICENCE, max_pages_per_fax: null } });
    await page.getByLabel('Recipient').fill('+14155559000');
    await attach(page);
    await expect(page.getByTestId('fax-page-limit')).toHaveCount(0);
    await expect(sendButton(page)).toBeEnabled();
  });

  test('after a send, what the server says it used and charged is the truth', async ({ page }) => {
    /* Two pages were left; the fax has three. The server took the two and
       charged the third, and says none are left. */
    const api = await openComposer(page, {
      faxUsage: usageWith(2),
      faxSendAllowance: { included_pages_used: 2, charged_pages: 1, allowance_remaining: 0 },
    });
    await page.getByLabel('Recipient').fill('+14155559000');
    await attach(page);
    await sendButton(page).click();

    await expect(
      page.getByText('Fax sent. 2 pages came from the allowance and 1 page was charged per page. No included pages are left on this line this month.'),
    ).toBeVisible();
    expect(api.count('/api/fax/send')).toBe(1);

    /* The next fax is told what is true now, not what was true before. */
    await page.locator('.mcm-col-head').getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Send New Fax' }).click();
    await expect(page.getByTestId('fax-allowance-line')).toHaveText(
      'No included pages left this month on this line (1,000 a month) — pages are charged per page.',
    );
  });

  test('"included pages could not be checked" keeps the composer open, with what the server said', async ({ page }) => {
    const said = "The fax was not sent: this line's included pages could not be checked. Nothing was charged. Please try again in a moment.";
    const api = await openComposer(page, { refuse: { '/api/fax/send': { status: 503, body: { success: false, message: said } } } });
    await page.getByLabel('Recipient').fill('+14155559000');
    await attach(page);
    await sendButton(page).click();
    /* (Said twice on screen, as every refused send is: once by the request
       layer and once by the composer.) */
    await expect(page.getByText(said).first()).toBeVisible();
    await expect(sendButton(page)).toBeVisible();
    await expect(page.getByText('Fax sent', { exact: false })).toHaveCount(0);

    /* Trying again is the same fax: the same key, so it cannot go twice. */
    await sendButton(page).click();
    await expect.poll(() => api.count('/api/fax/send')).toBe(2);
    const keys = api.calls.filter((call) => call.url.endsWith('/api/fax/send')).map((call) => call.body?.idempotency_key);
    expect(keys[0]).toBe(keys[1]);
  });

  /* A plan with no fax rates cannot send a fax; the server says so, and says
     that receiving is not affected (docs/FAX-ROUND-3.md, A6). */
  test('a plan with no fax rates: the server\'s sentence is shown, and the composer stays open', async ({ page }) => {
    const said = 'Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not affected.';
    const api = await openComposer(page, {
      refuse: { '/api/fax/send': { status: 422, body: { success: false, error: { message: said } } } },
    });
    await page.getByLabel('Recipient').fill('+14155559000');
    await attach(page);
    await sendButton(page).click();

    await expect(page.getByText(said).first()).toBeVisible();
    await expect.poll(() => api.count('/api/fax/send')).toBe(1);
    /* Nothing is said to have been sent, and the fax is still there. */
    await expect(page.getByText(/Fax sent/)).toHaveCount(0);
    await expect(sendButton(page)).toBeEnabled();
    await expect(page.getByLabel('Recipient')).toHaveValue('+14155559000');
    await expect(page.locator('.mcm-doc')).toBeVisible();
  });

  test('"Send again" says what the allowance means for that fax, not that it will be charged', async ({ page }) => {
    /* The failed fax has four pages and its line has 150 left: sending it
       again costs nothing, so the question must not promise a charge. */
    await mockApi(page, { fax: { threads: 2, faxesPerThread: 4, failedFax: true }, faxLicence: LICENCE, faxUsage: USAGE });
    await signedIn(page);
    await page.goto('/inbox');
    const failed = page.locator('.mcm-bub').last();
    await expect(failed).toContainText('Failed');
    await failed.getByRole('button', { name: 'Send again' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(
      'Send this fax to +14155551000 again? It has 4 pages. This fax is inside the allowance — nothing extra to pay.',
    );
    await expect(dialog).not.toContainText('will be charged');
  });

  test('when usage is not known the composer claims nothing about it', async ({ page }) => {
    await openComposer(page, { refuse: { '/api/fax/usage': refusal('Unavailable.', undefined, 500) } });
    await attach(page);
    await expect(page.getByTestId('fax-allowance')).toHaveCount(0);
    await expect(sendButton(page)).toBeVisible();
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 360, height: 640 } });

    test('the allowance and the page limit wrap inside the composer, and Send stays in the window', async ({ page }) => {
      await openComposer(page, { faxLicence: { ...LICENCE, max_pages_per_fax: 2 } });
      await expect(page.getByTestId('fax-allowance-line')).toBeVisible();
      await attach(page);
      await expect(page.getByTestId('fax-page-limit')).toBeVisible();
      expect(await sidewaysOverflow(page), 'the page scrolls sideways').toBe(0);
      const box = await page.getByTestId('fax-allowance').boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= 360 + 1).toBe(true);
      await expect(sendButton(page)).toBeInViewport();
    });
  });
});
