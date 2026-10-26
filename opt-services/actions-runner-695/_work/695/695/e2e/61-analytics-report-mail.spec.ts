import { readFileSync } from 'fs';
import { expect, test, type Page, type Request } from '@playwright/test';
import { COMPANY_UUID, TOKEN, VALID_OTP, mockApi, signedIn } from './support/api-mock';

/*
 * Scheduled report e-mails (MCM_REPORT_MAIL_V1, 26 Oct 2026; cases AN-SCH-3, AN-MK-20).
 *
 * The e-mail carries no call data: it links to
 *   /analytics/library/scheduled?file=<id>
 * and the signed-in page downloads the CSV through default-api's
 *   GET /api/media/<company>/reports/<id>.csv
 * (call reports permission, own company, the whole company's reach - the server
 * decides; these tests answer the way it does). Every answer here is the shape
 * the kit's route sends: the CSV with Content-Disposition, or
 * { success: false, error: { message } } with 403 / 404.
 */

test.use({ timezoneId: 'UTC', viewport: { width: 1366, height: 768 } });

const ID = '82e0e6b0-4034-4ba5-8ecd-cdcf8d4244af';
const LINK = `/analytics/library/scheduled?file=${ID}`;
const CSV = 'Date,From,To\n2026-10-25 09:14,+14155550123,Asha Rao\n';
const PLAN = {
  reports: { IS_SHOW: true, action: { view: true, sms: true, call: true, call_recording_listen: true } },
  monitoring: { IS_SHOW: true, action: { view: true, listen: true } },
  phone_system_action: { IS_SHOW: true, access: { QUEUE: true, DEPARTMENT: true, IVR: true }, action: { view: true } },
  campaign: { IS_SHOW: true, action: { view: true } },
  ai: { IS_SHOW: true, action: { view: true } },
  video: { IS_SHOW: true, action: { view: true } },
  omni_channel: { IS_SHOW: true, action: { view: true } },
};
const ok = (result: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: true, success: true, message: 'Success', data: { message: 'Success', result } }) });
const refusal = (status: number, message: string) => ({ status, contentType: 'application/json', body: JSON.stringify({ success: false, error: { message, service: 'MEDIA' } }) });

type FileAnswer = { status: number; body?: string; message?: string };

/** The media route as the kit installs it, and the requests that reached it. */
const mockReportFile = async (page: Page, answer: FileAnswer) => {
  const asked: Request[] = [];
  await page.route(/\/api\/media\/[^/]+\/reports\//, (route) => {
    asked.push(route.request());
    if (answer.status === 200) {
      return route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="scheduled-report-${ID.slice(0, 8)}.csv"`, 'Cache-Control': 'private, no-store' },
        body: answer.body ?? CSV,
      });
    }
    return route.fulfill(refusal(answer.status, answer.message || ''));
  });
  return asked;
};

const mockSchedules = (page: Page) =>
  page.route(/\/api\/tenant\/report\/schedules\//, (route) => {
    const action = new URL(route.request().url()).pathname.split('/').pop();
    if (action === 'types') return route.fulfill(ok([{ value: 'call-list', label: 'Call list' }]));
    return route.fulfill(ok([]));
  });

const open = async (page: Page, path: string, answer: FileAnswer, { theme }: { theme?: 'dark' } = {}) => {
  await mockApi(page, { planFeatures: PLAN });
  await mockSchedules(page);
  const asked = await mockReportFile(page, answer);
  if (theme) await page.addInitScript((t) => { try { localStorage.setItem('mcm-theme', t); } catch { /* none */ } }, theme);
  await signedIn(page);
  const download = answer.status === 200 ? page.waitForEvent('download') : null;
  await page.goto(path);
  return { asked, download };
};

const notice = (page: Page) => page.getByTestId('report-file-notice');

test('the e-mail link, signed in: the CSV downloads through the signed-in media route, with the session token', async ({ page }) => {
  const { asked, download } = await open(page, LINK, { status: 200 });
  const file = await download!;
  expect(file.suggestedFilename()).toBe(`scheduled-report-${ID.slice(0, 8)}.csv`);
  const path = await file.path();
  expect(readFileSync(path, 'utf8')).toBe(CSV);
  await expect(notice(page)).toContainText('Your scheduled report has downloaded as');
  await expect(notice(page)).toContainText('keep it somewhere safe');
  await expect(notice(page)).toHaveAttribute('role', 'status');
  expect(asked).toHaveLength(1);
  expect(new URL(asked[0].url()).pathname).toBe(`/api/media/${COMPANY_UUID}/reports/${ID}.csv`);
  expect(asked[0].headers().authorization).toBe(`Bearer ${TOKEN}`);
  /* the page itself still works under the notice */
  await expect(page.getByRole('tab', { name: /Scheduled reports/ })).toBeVisible();
  await expect(page.getByText('The e-mail carries no call details')).toBeVisible();

  /* again, on request */
  const again = page.waitForEvent('download');
  await notice(page).getByRole('button', { name: 'Download again' }).click();
  await again;
  expect(asked).toHaveLength(2);

  /* closing takes ?file= out of the address */
  await notice(page).getByRole('button', { name: 'Close this message' }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/analytics\/library\/scheduled$/);
});

test('a person who sees only part of the company is told so, and nothing downloads', async ({ page }) => {
  await open(page, LINK, { status: 403, message: "This report covers the whole company. Only people who can see all of the company's calls can open it." });
  await expect(notice(page)).toHaveAttribute('role', 'alert');
  await expect(notice(page)).toContainText('This report covers the whole company. Only people who can see all of the company’s calls can download it. Ask an administrator.');
  await expect(notice(page).getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('another company’s report: refused with plain words', async ({ page }) => {
  await open(page, LINK, { status: 403, message: 'That file does not belong to your company.' });
  await expect(notice(page)).toContainText('This report belongs to another company, so it cannot be opened from your account.');
});

test('no call reports permission: refused with plain words', async ({ page }) => {
  await open(page, LINK, { status: 403, message: 'You do not have permission' });
  await expect(notice(page)).toContainText('Your role cannot open scheduled reports. Ask an administrator for the call reports permission.');
});

test('a file that is gone says so', async ({ page }) => {
  await open(page, LINK, { status: 404, message: 'This report file is no longer available.' });
  await expect(notice(page)).toContainText('This report file is no longer available. The next scheduled send makes a new one.');
});

test('a server hiccup offers Try again, which asks once more', async ({ page }) => {
  const { asked } = await open(page, LINK, { status: 502, message: 'The report could not be fetched. Try again in a minute.' });
  await expect(notice(page)).toContainText('The report could not be downloaded just now. Try again in a minute.');
  await notice(page).getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => asked.length).toBe(2);
});

test('a link that is not a report id asks nothing of the server', async ({ page }) => {
  const { asked } = await open(page, '/analytics/library/scheduled?file=..%2F..%2Fsecret', { status: 404 });
  await expect(notice(page)).toContainText('This is not a link to a scheduled report.');
  await page.waitForTimeout(500);
  expect(asked).toHaveLength(0);
});

test('opened signed out: sign in, and the download still happens on the report page', async ({ page }) => {
  await mockApi(page, { planFeatures: PLAN });
  await mockSchedules(page);
  const asked = await mockReportFile(page, { status: 200 });
  await page.goto(LINK);
  await expect(page.getByPlaceholder('Enter Your Email')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('mcm.reportFileReturn'))).toContain(ID);
  await page.getByPlaceholder('Enter Your Email').fill('owner@example.invalid');
  await page.getByPlaceholder('Enter Your Password').fill('CorrectHorse1!');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByText('One Time Password (OTP) has been sent to')).toBeVisible();
  const download = page.waitForEvent('download', { timeout: 30_000 });
  const boxes = page.locator('input[type="tel"]');
  await boxes.first().click();
  await page.keyboard.type(VALID_OTP, { delay: 30 });
  await download;
  await expect(page).toHaveURL(new RegExp(`/analytics/library/scheduled\\?file=${ID}$`));
  await expect(notice(page)).toContainText('Your scheduled report has downloaded');
  expect(asked.length).toBeGreaterThanOrEqual(1);
  /* the remembered link is used once */
  expect(await page.evaluate(() => sessionStorage.getItem('mcm.reportFileReturn'))).toBeNull();
});

test('a plain sign-in with no report link still lands where it always did', async ({ page }) => {
  await mockApi(page, { planFeatures: PLAN });
  await page.goto('/');
  await page.getByPlaceholder('Enter Your Email').fill('owner@example.invalid');
  await page.getByPlaceholder('Enter Your Password').fill('CorrectHorse1!');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByText('One Time Password (OTP) has been sent to')).toBeVisible();
  await page.locator('input[type="tel"]').first().click();
  await page.keyboard.type(VALID_OTP, { delay: 30 });
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem('ucaas-public-token')), { timeout: 20_000 }).toBe(TOKEN);
  await expect(page).not.toHaveURL(/analytics\/library\/scheduled/);
});

for (const [size, theme] of [[{ width: 1366, height: 768 }, undefined], [{ width: 1365, height: 615 }, undefined], [{ width: 1365, height: 615 }, 'dark']] as const) {
  test(`the notice fits at ${size.width}x${size.height}${theme ? ', dark' : ''}`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, LINK, { status: 404, message: 'This report file is no longer available.' }, { theme });
    await expect(notice(page)).toBeVisible();
    const box = await notice(page).boundingBox();
    expect(box && box.y + box.height).toBeLessThan(size.height);
    const over = await page.evaluate(() => {
      const main = document.querySelector('.ab-main');
      return main ? main.scrollWidth - main.clientWidth : 0;
    });
    expect(over).toBeLessThanOrEqual(2);
    const close = notice(page).getByRole('button', { name: 'Close this message' });
    await expect(close).toBeInViewport();
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/report-mail-${size.width}x${size.height}${theme ? '-dark' : ''}.png` });
  });
}
