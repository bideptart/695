import { expect, test, type Page } from '@playwright/test';
import { FAX_NUMBER_ROW, UNROUTED_NUMBER_ROW, VOICE_NUMBER_ROW, mockApi, signedIn } from './support/api-mock';

/*
 * Numbers › Update Forwarding › Call Handling › Send to Voicemail.
 *
 * The list held only the people at the number's own location
 * (POST /api/tenant/forwarding-action/type with site_uuid). A colleague added
 * at another office never appeared, and the list said "No options" even though
 * the account had people. It now offers everybody at the company (the
 * company-scoped POST /api/user/list), the location's own people first.
 */

const NUMBER_ACTIONS = { set_forwarding: true, update_forwarding: true, remove_forwarding: true, release: true };

const openForwarding = async (page: Page) => {
  /* The location's own list comes back empty, as on the account in the report. */
  /* A number already set up: regional settings saved, as the Next button needs. */
  const configured = {
    ...VOICE_NUMBER_ROW,
    forward_call_actions: JSON.stringify({
      condition: {
        operational_hours: {
          type: '24_hours',
          regional: {
            timezone: { label: 'America/Los_Angeles', value: 'America/Los_Angeles' },
            time_format: 12,
            country_code: { label: 'United States', value: 'US' },
            country: { label: 'United States', value: 'United States' },
          },
        },
      },
      call_handling: { business_hours: { type: 'QUEUE', value: 'queue-1', name: 'Front desk' } },
    }),
  };
  await mockApi(page, { fax: {}, numberActions: NUMBER_ACTIONS, numbers: [FAX_NUMBER_ROW, configured, UNROUTED_NUMBER_ROW] });
  await page.route('**/api/tenant/forwarding-action/type', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { result: { rows: [], total: 0 } } }),
    }),
  );
  await signedIn(page);
  await page.goto('/admin-settings/numbers/all');
  await page.locator('tbody tr', { hasText: 'Main DID' }).getByRole('button', { name: 'Update Forwarding', exact: true }).click();
  /* The drawer is a stepper: DID Info, Settings & Permissions, Call Handling. */
  for (let step = 0; step < 4; step += 1) {
    if (await page.getByText('Send to Voicemail', { exact: true }).isVisible()) break;
    await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await expect(page.getByText('Send to Voicemail', { exact: true })).toBeVisible();
};

test('Send to Voicemail offers the people on the account, not "No options"', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 625 });
  await openForwarding(page);
  await page.getByText('Send to Voicemail', { exact: true }).click();
  await page.locator('.custom-react-select__control').last().click();
  await expect(page.getByText('No options')).toHaveCount(0);
  await expect(page.getByRole('option', { name: /Ada Lovelace/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Grace Hopper/ })).toBeVisible();
});
