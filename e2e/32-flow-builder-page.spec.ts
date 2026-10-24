import { expect, test } from '@playwright/test';
import { FAX_NUMBER_ROW, UNROUTED_NUMBER_ROW, VOICE_NUMBER_ROW, mockApi, signedIn } from './support/api-mock';

/*
 * Phone System › Flow Builder.
 *
 * One list of the call numbers with where their calls go and whether the
 * flow is finished; "Open flow" opens Update Forwarding on its Call Flow tab.
 * Fax lines take no calls, so they are not listed.
 */

const NUMBER_ACTIONS = { set_forwarding: true, update_forwarding: true, remove_forwarding: true, release: true };

test('the list says where each number goes and opens its flow', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 625 });
  const routed = {
    ...VOICE_NUMBER_ROW,
    forward_call_actions: JSON.stringify({
      condition: {
        operational_hours: {
          type: 'weekly',
          closed_hour_action: { type: 'VOICEMAIL', value: '1002', type_label: 'Send to Voicemail', value_label: 'Grace Hopper (1002)' },
          regional: { timezone: { label: 'America/Los_Angeles', value: 'America/Los_Angeles' }, time_format: 12, country_code: { label: 'United States', value: 'US' }, country: { label: 'United States', value: 'United States' } },
        },
      },
      call_handling: { business_hours: { type: 'QUEUE', value: 'queue-1', name: 'Front desk', label: 'Front desk' } },
    }),
  };
  await mockApi(page, { fax: {}, numberActions: NUMBER_ACTIONS, numbers: [FAX_NUMBER_ROW, routed, UNROUTED_NUMBER_ROW] });
  await page.route('**/api/tenant/forwarding-action/type', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { result: { rows: [], total: 0 } } }) }),
  );
  await signedIn(page);
  await page.goto('/admin-settings/phone/flow-builder');
  await expect(page.getByRole('heading', { name: 'Flow Builder' })).toBeVisible();

  const list = page.getByTestId('flow-builder-list');
  await expect(list.locator('tbody tr', { hasText: 'Main DID' })).toContainText('Forward to Call Queue: Front desk');
  await expect(list.locator('tbody tr', { hasText: 'Main DID' })).toContainText('closed → Send to Voicemail');
  await expect(page.getByTestId(`flow-state-${VOICE_NUMBER_ROW.uuid}`)).toHaveText('Complete');
  await expect(page.getByTestId(`flow-state-${UNROUTED_NUMBER_ROW.uuid}`)).toHaveText('Not routed');
  await expect(list.locator('tbody tr', { hasText: FAX_NUMBER_ROW.did_number.slice(-4) })).toHaveCount(0);

  await page.getByTestId(`open-flow-${VOICE_NUMBER_ROW.uuid}`).click();
  await expect(page.getByRole('tab', { name: 'Call Flow', exact: true })).toHaveAttribute('data-state', 'active');
  await expect(page.getByTestId('flow-step-dest:open')).toContainText('Front desk');
  await expect(page.getByTestId('flow-step-hours')).toContainText('Closed');
});

test('the sidebar lists Flow Builder under Phone System', async ({ page }) => {
  await mockApi(page, { fax: {}, numberActions: NUMBER_ACTIONS, numbers: [VOICE_NUMBER_ROW] });
  await signedIn(page);
  await page.goto('/admin-settings/phone/flow-builder');
  /* Sidebar children are clickable rows, not anchors. */
  const item = page.locator('.mcm-adminnav').getByText('Flow Builder', { exact: true });
  await item.scrollIntoViewIfNeeded();
  await expect(item).toBeVisible();
  await page.locator('.mcm-adminnav').getByText('IVR Menus', { exact: true }).scrollIntoViewIfNeeded();
  await expect(page.locator('.mcm-adminnav').getByText('IVR Menus', { exact: true })).toBeVisible();
});
