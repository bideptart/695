import { expect, test, type Page } from '@playwright/test';
import { PDFArray, PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream } from 'pdf-lib';
import { FAX_LINE, ME_UUID, mockApi, signedIn, type MockOptions, type Recorder } from './support/api-mock';

/*
 * The fax cover page - docs/FAX-ROUND-3.md, section D.
 *
 * "Add a cover page" in the composer puts a page in front of the attached PDF:
 * who the fax is to and from, the date, a subject, a short note and the number
 * of pages. It is made in the browser and uploaded as the first page of the
 * same document, so the server and the carrier see one PDF.
 *
 * What is checked is the document that was UPLOADED - read back here, page by
 * page - and the count that was SENT, because the cover is a page that is
 * charged for: it has to be in the page count, in the sentence about the
 * line's allowance, and inside the most pages one fax may carry.
 */

/* A real two-page PDF, each page saying which it is. */
const makePdf = async (pages: number) => {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i += 1) {
    document.addPage([612, 792]).drawText(`Original page ${i}`, { x: 72, y: 700, size: 14, font });
  }
  return { name: 'contract.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await document.save()) };
};

/* The portal's older fixture: a page tree that says three pages and holds none.
   The composer can count it; nothing can put a page into it. */
const HOLLOW = {
  name: 'hollow.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 3/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'),
};

/* The text drawn on one page of a PDF, read out of its content streams. */
const pageText = (document: PDFDocument, index: number) => {
  const contents = document.getPage(index).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => document.context.lookup(ref)) : [contents];
  let text = '';
  for (const stream of streams) {
    if (!(stream instanceof PDFRawStream)) continue;
    const operators = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
    for (const match of operators.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) text += `${Buffer.from(match[1], 'hex').toString('latin1')}\n`;
  }
  return text;
};

const LICENCE = { held: 2, included_pages: 1000, max_pages_per_fax: 100 };
const usage = (remaining: number) => ({
  period: '2026-10',
  included_pages: 1000,
  lines: [{ did_number: FAX_LINE, user_uuid: ME_UUID, user_name: 'Ada Lovelace', used: 1000 - remaining, remaining, faxes: 0, pages: 0, charged_pages: 0, cost: 0 }],
});

type Uploads = { bodies: Buffer[] };

const openComposer = async (page: Page, options: MockOptions = {}): Promise<{ api: Recorder; uploads: Uploads }> => {
  const api = await mockApi(page, { fax: { threads: 2 }, faxLicence: LICENCE, faxUsage: usage(1000), ...options });
  /* The document itself, as it was PUT to storage. */
  const uploads: Uploads = { bodies: [] };
  await page.route('https://upload.example.invalid/**', async (route) => {
    uploads.bodies.push(route.request().postDataBuffer() ?? Buffer.alloc(0));
    await route.fulfill({ status: 200, body: '' });
  });
  await signedIn(page);
  await page.goto('/inbox');
  await expect(page.getByText('Fax number')).toBeVisible();
  await newFax(page);
  return { api, uploads };
};

const newFax = async (page: Page) => {
  await page.locator('.mcm-col-head').getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Send New Fax' }).click();
  await expect(page.getByText('New fax', { exact: true })).toBeVisible();
};

const coverBox = (page: Page) => page.getByLabel('Add a cover page');
const sendButton = (page: Page) => page.getByRole('button', { name: 'Send Fax' });
const sends = (api: Recorder) => api.calls.filter((call) => call.url.endsWith('/api/fax/send'));
const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));

test.describe('the cover page', () => {
  test('is off by default, and without it the PDF is sent as it was attached', async ({ page }) => {
    const pdf = await makePdf(2);
    const { api, uploads } = await openComposer(page);
    await expect(coverBox(page)).not.toBeChecked();
    await expect(page.getByLabel('Subject', { exact: true })).toHaveCount(0);

    await page.getByLabel('Recipient').fill('+14155559000');
    await page.locator('#fax-file-upload').setInputFiles(pdf);
    await expect(page.getByTestId('fax-doc-pages')).toContainText('2 pages');
    await sendButton(page).click();
    await expect(page.getByText('Fax sent successfully')).toBeVisible();

    expect(sends(api)[0].body).toMatchObject({ pageCount: 2 });
    expect(uploads.bodies).toHaveLength(1);
    expect(uploads.bodies[0].equals(pdf.buffer), 'the document was changed on its way out').toBe(true);
  });

  test('goes in front of the PDF as its first page, and is counted in the pages sent', async ({ page }) => {
    const pdf = await makePdf(2);
    /* Two included pages are left, so the cover is the page that costs. */
    const { api, uploads } = await openComposer(page, { faxUsage: usage(2) });

    await page.getByLabel('Recipient').fill('+14155559000');
    await page.locator('#fax-file-upload').setInputFiles(pdf);
    await expect(page.getByTestId('fax-doc-pages')).toContainText('2 pages');
    await expect(page.getByTestId('fax-allowance-fax')).toHaveText('This fax is inside the allowance — nothing extra to pay.');

    await coverBox(page).check();
    await page.getByLabel('To (name)', { exact: true }).fill('Grace Hopper');
    await page.getByLabel('Subject', { exact: true }).fill('Signed contract');
    await page.getByLabel('Note', { exact: true }).fill('Please countersign and fax back.');

    /* The cover is a page: under the file name, and in the allowance sentence. */
    await expect(page.getByTestId('fax-doc-pages')).toContainText('2 pages + cover page = 3');
    await expect(page.getByTestId('fax-allowance-fax')).toHaveText('1 of its 3 pages is beyond the allowance, charged per page.');

    await sendButton(page).click();
    await expect(page.getByText(/^Fax sent/)).toBeVisible();

    /* What was sent: three pages. */
    expect(sends(api)).toHaveLength(1);
    expect(sends(api)[0].body).toMatchObject({ from: FAX_LINE, to: '+14155559000', pageCount: 3 });

    /* What was uploaded: one document, one page longer, the cover first. */
    expect(uploads.bodies).toHaveLength(1);
    const uploaded = await PDFDocument.load(uploads.bodies[0]);
    expect(uploaded.getPageCount()).toBe(3);

    const cover = pageText(uploaded, 0);
    expect(cover).toContain('FAX');
    expect(cover).toContain('Grace Hopper · +14155559000');
    expect(cover).toContain(`Ada Lovelace · ${FAX_LINE}`);
    expect(cover).toContain('Signed contract');
    expect(cover).toContain('3 pages, including this cover page');
    expect(cover).toContain('Please countersign and fax back.');
    /* Today's date, month as a word. */
    expect(cover).toMatch(new RegExp(`\\b${new Date().getFullYear()}\\b`));

    /* And the attached document is all there behind it, in order. */
    expect(pageText(uploaded, 1).trim()).toBe('Original page 1');
    expect(pageText(uploaded, 2).trim()).toBe('Original page 2');
  });

  test('counts towards the most pages one fax may carry', async ({ page }) => {
    const pdf = await makePdf(2);
    const { api, uploads } = await openComposer(page, { faxLicence: { ...LICENCE, max_pages_per_fax: 2 } });
    await page.getByLabel('Recipient').fill('+14155559000');
    await page.locator('#fax-file-upload').setInputFiles(pdf);
    await expect(page.getByTestId('fax-doc-pages')).toContainText('2 pages');
    /* Two pages is the limit, and is allowed. */
    await expect(page.getByTestId('fax-page-limit')).toHaveCount(0);
    await expect(sendButton(page)).toBeEnabled();

    await coverBox(page).check();
    await expect(page.getByTestId('fax-page-limit')).toHaveText(
      'With its cover page this fax has 3 pages. One fax can carry at most 2 pages, so this one cannot be sent. Send it without the cover page, or split it and send it in parts.',
    );
    await expect(sendButton(page)).toBeDisabled();

    /* Taking the cover off again makes it sendable. */
    await coverBox(page).uncheck();
    await expect(page.getByTestId('fax-page-limit')).toHaveCount(0);
    await expect(sendButton(page)).toBeEnabled();
    expect(uploads.bodies).toHaveLength(0);
    expect(api.count('/api/fax/send')).toBe(0);
  });

  test('a PDF a cover cannot be put on is not sent, and the composer says so', async ({ page }) => {
    const { api, uploads } = await openComposer(page);
    await page.getByLabel('Recipient').fill('+14155559000');
    await page.locator('#fax-file-upload').setInputFiles(HOLLOW);
    await expect(page.getByTestId('fax-doc-pages')).toContainText('3 pages');
    await coverBox(page).check();
    await sendButton(page).click();

    await expect(
      page.getByText('A cover page could not be added to this PDF, so nothing was sent. Send it without a cover page, or choose another PDF.'),
    ).toBeVisible();
    /* Nothing left the browser, and the fax is still there to send without one. */
    expect(uploads.bodies).toHaveLength(0);
    expect(api.count('/api/media/upload/url')).toBe(0);
    expect(api.count('/api/fax/send')).toBe(0);
    await expect(sendButton(page)).toBeEnabled();
    await expect(page.getByLabel('Recipient')).toHaveValue('+14155559000');
  });

  test('the choice is remembered for this person; what was typed is not kept anywhere', async ({ page }) => {
    await openComposer(page);
    await coverBox(page).check();
    await page.getByLabel('Subject', { exact: true }).fill('Patient record 4471');
    await page.getByLabel('Note', { exact: true }).fill('Confidential.');

    /* One flag, under this person's own key - and nothing of the text. */
    const stored = await page.evaluate(() =>
      JSON.stringify({ local: { ...window.localStorage }, session: { ...window.sessionStorage } }),
    );
    expect(JSON.parse(stored).local[`mcm.faxCoverPage.v1:${ME_UUID}`]).toBe('on');
    expect(stored).not.toContain('Patient record');
    expect(stored).not.toContain('Confidential');

    await page.reload();
    await expect(page.getByText('Fax number')).toBeVisible();
    await newFax(page);
    await expect(coverBox(page)).toBeChecked();
    /* The fields come back empty. */
    await expect(page.getByLabel('Subject', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Note', { exact: true })).toHaveValue('');

    await coverBox(page).uncheck();
    expect(await page.evaluate((key) => window.localStorage.getItem(key), `mcm.faxCoverPage.v1:${ME_UUID}`)).toBeNull();
  });

  test('letters that cannot be printed are said before sending', async ({ page }) => {
    await openComposer(page);
    await coverBox(page).check();
    await expect(page.getByTestId('fax-cover-unprintable')).toHaveCount(0);
    await page.getByLabel('To (name)', { exact: true }).fill('山田');
    await expect(page.getByTestId('fax-cover-unprintable')).toHaveText(
      'A cover page is printed in Western European letters only. These characters will be printed as "?": 山 田',
    );
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 360, height: 640 } });

    test('the option and its fields fit the composer, and Send stays in the window', async ({ page }) => {
      const pdf = await makePdf(2);
      await openComposer(page);
      await page.getByLabel('Recipient').fill('+14155559000');
      await page.locator('#fax-file-upload').setInputFiles(pdf);
      await coverBox(page).check();
      await page.getByLabel('Subject', { exact: true }).fill('A subject long enough that it has to stay inside the field it was typed into');
      await page.getByLabel('To (name)', { exact: true }).fill('山田');
      await expect(page.getByTestId('fax-doc-pages')).toContainText('2 pages + cover page = 3');

      expect(await sidewaysOverflow(page), 'the page scrolls sideways').toBe(0);
      for (const control of [coverBox(page), page.getByLabel('To (name)', { exact: true }), page.getByLabel('Subject', { exact: true }), page.getByLabel('Note', { exact: true }), page.getByTestId('fax-cover-unprintable')]) {
        await control.scrollIntoViewIfNeeded();
        const box = await control.boundingBox();
        expect(box && box.x >= 0 && box.x + box.width <= 360 + 1, 'a cover field is outside the window').toBe(true);
      }
      const send = await sendButton(page).boundingBox();
      expect(send && send.x >= 0 && send.x + send.width <= 360 + 1).toBe(true);
      await expect(sendButton(page)).toBeInViewport();
    });
  });
});
