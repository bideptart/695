import { expect, test, type Page } from '@playwright/test';
import { mockApi, signedIn } from './support/api-mock';

/*
 * Numbers › Identities & addresses, kept on 695 (owner's decision, 20 Oct 2026).
 *
 * The person fills the form and attaches documents; nothing goes to the number
 * supplier. The document types come from 695 itself, so "Add New" works; the
 * identity shows "Waiting for review", and an admin marks it Verified or
 * Rejected - a rejection needs a reason, which is shown with it. A saved
 * document opens through the signed-in API, never a public link.
 */

const envelope = (result: unknown) => ({ success: true, data: { message: 'ok', result } });
const PERSONAL = [{ id: 'passport', name: 'Passport' }, { id: 'national_id', name: 'National ID card' }];
const SUPPORTING = [{ id: 'utility_bill', name: 'Utility bill', attributes: { name: 'Utility bill' } }];

const IDENTITIES = [
  {
    uuid: 'i-1', identity_id: 'id-1', identity_type: 'Personal', status_identity: 'pending',
    identity: { firstname: 'Sam', lastname: 'Lee', prefix: '+1', phone: '4155550100' },
    address_count: 0, proof_count: 1,
    identity_proof: [{ uuid: 'p-1', filename: 'f1.pdf', proof_type_id: 'passport' }], identity_supporting_document: [],
  },
  {
    uuid: 'i-2', identity_id: 'id-2', identity_type: 'Personal', status_identity: 'rejected',
    identity: { firstname: 'Kim', lastname: 'Ray', _review: { status: 'rejected', note: 'The passport has expired' } },
    address_count: 0, proof_count: 1, identity_proof: [], identity_supporting_document: [],
  },
];

const open = async (page: Page) => {
  await page.setViewportSize({ width: 1366, height: 625 });
  await mockApi(page, { fax: {} });
  const sent: { url: string; body: any }[] = [];
  const json = (route: any, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/identity/list', (route) =>
    json(route, envelope({ rows: IDENTITIES, total: IDENTITIES.length, totalPages: 1, count: IDENTITIES.length })),
  );
  await page.route('**/api/identity/proof/types', (route) => json(route, envelope({ rows: PERSONAL })));
  await page.route('**/api/identity/supporting/document/templates', (route) => json(route, envelope({ rows: SUPPORTING })));
  await page.route('**/api/identity/requirements', (route) => json(route, envelope({ rows: {} })));
  await page.route('**/api/identity/review', (route) => {
    sent.push({ url: '/api/identity/review', body: route.request().postDataJSON() });
    return json(route, envelope({ rows: {} }));
  });
  await page.route('**/api/identity/document/*', (route) => {
    sent.push({ url: new URL(route.request().url()).pathname, body: route.request().headers()['authorization'] || '' });
    return route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4' });
  });
  await signedIn(page);
  await page.goto('/admin-settings/numbers/identities');
  return sent;
};

test('each identity says where its review stands, and a rejection says why', async ({ page }) => {
  await open(page);
  const rowOf = (name: string) => page.locator('tbody tr', { hasText: name });
  await expect(rowOf('Sam Lee').getByTestId('identity-review-status')).toHaveText('Waiting for review');
  await expect(rowOf('Kim Ray').getByTestId('identity-review-status')).toHaveText('Rejected');
  await expect(rowOf('Kim Ray')).toContainText('The passport has expired');
});

test('an admin verifies, or rejects only with a reason', async ({ page }) => {
  const sent = await open(page);
  const row = page.locator('tbody tr', { hasText: 'Sam Lee' });
  await row.getByRole('button', { name: 'Verify' }).click();
  await expect.poll(() => sent.filter((s) => s.url === '/api/identity/review').length).toBe(1);
  expect(sent[0].body).toEqual({ identity_id: 'id-1', status: 'approved' });

  await row.getByRole('button', { name: 'Reject' }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Reject' });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/Why\?/).fill('Photo is not readable');
  await confirm.click();
  await expect.poll(() => sent.filter((s) => s.url === '/api/identity/review').length).toBe(2);
  expect(sent[1].body).toEqual({ identity_id: 'id-1', status: 'rejected', note: 'Photo is not readable' });
});

test('the form offers 695\'s own document types, Add New works, and the review is explained', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Add identity' }).first().click();
  await expect(page.getByTestId('identity-review-note')).toContainText('An admin of your company reviews them');
  await expect(page.getByText('could not be loaded', { exact: false })).toHaveCount(0);
  const addNew = page.getByRole('button', { name: 'Add New' });
  await expect(addNew.first()).toBeEnabled();
  await expect(addNew.last()).toBeEnabled();
  await addNew.last().click();
  const docType = page.locator('.custom-react-select__control').last();
  await docType.scrollIntoViewIfNeeded();
  await docType.click();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('option', { name: 'Utility bill' })).toBeVisible();
  /* no template file exists, so no Download is offered */
  await page.getByRole('option', { name: 'Utility bill' }).click();
  await expect(page.getByRole('button', { name: 'Download' })).toHaveCount(0);
});

test('a saved document opens through the signed-in API', async ({ page, context }) => {
  const sent = await open(page);
  await page.locator('tbody tr', { hasText: 'Sam Lee' }).locator('div.cursor-pointer.rounded-full').first().click();
  const popup = context.waitForEvent('page');
  await page.getByRole('button', { name: 'View' }).first().click();
  await popup;
  await expect.poll(() => sent.find((s) => s.url === '/api/identity/document/p-1')?.body || '').toMatch(/^Bearer /);
});
