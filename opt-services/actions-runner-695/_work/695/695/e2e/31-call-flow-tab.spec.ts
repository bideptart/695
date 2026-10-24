import { expect, test, type Page } from '@playwright/test';
import { FAX_NUMBER_ROW, UNROUTED_NUMBER_ROW, VOICE_NUMBER_ROW, mockApi, signedIn } from './support/api-mock';

/*
 * Numbers › Update Forwarding › Call Flow.
 *
 * The flow tab draws the forwarding form as steps and branches and writes the
 * same fields the other tabs write. So: a number routed to a queue shows
 * number → Business Hours → Forward to Call Queue; a caller-location rule
 * dragged in appears as a branch, and the destination chosen for it on the
 * canvas is what the Call Handling tab then shows in its own rule row.
 */

const NUMBER_ACTIONS = { set_forwarding: true, update_forwarding: true, remove_forwarding: true, release: true };

const openCallFlow = async (page: Page) => {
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
      call_handling: { business_hours: { type: 'QUEUE', value: 'queue-1', name: 'Front desk', label: 'Front desk' } },
    }),
  };
  await mockApi(page, { fax: {}, numberActions: NUMBER_ACTIONS, numbers: [FAX_NUMBER_ROW, configured, UNROUTED_NUMBER_ROW] });
  await page.route('**/api/tenant/forwarding-action/type', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { result: { rows: [], total: 0 } } }) }),
  );
  await signedIn(page);
  await page.goto('/admin-settings/numbers/all');
  await page.locator('tbody tr', { hasText: 'Main DID' }).getByRole('button', { name: 'Update Forwarding', exact: true }).click();
  await page.getByRole('tab', { name: 'Call Flow', exact: true }).click();
  await expect(page.getByTestId('call-flow-canvas')).toBeVisible();
};

test('the flow draws number → Business Hours → the saved queue', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 625 });
  await openCallFlow(page);
  await expect(page.getByTestId('flow-step-number')).toContainText('Main DID');
  await expect(page.getByTestId('flow-step-hours')).toContainText('All calls');
  const queue = page.getByTestId('flow-step-dest:open');
  await expect(queue).toContainText('Forward to Call Queue');
  await expect(queue).toContainText('Front desk');
  await expect(page.getByTestId('call-flow-open-count')).toHaveText('Every branch leads somewhere');
  /* Short laptop: the drawer's own buttons stay reachable under the canvas. */
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Prev', exact: true })).toBeVisible();
});

test('a caller-location rule drawn on the canvas is the rule Call Handling shows', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 625 });
  await openCallFlow(page);
  const canvas = page.getByTestId('call-flow-canvas');
  await page.getByTestId('flow-palette-geo').dragTo(canvas, { targetPosition: { x: 200, y: 250 } });
  await expect(page.getByTestId('flow-step-geo')).toContainText('Rule 1');
  await expect(page.getByTestId('call-flow-open-count')).toHaveText('1 open branch');
  await page.getByLabel('Rule 1 prefix').fill('1415');
  await expect(page.getByTestId('flow-step-geo')).toContainText('Starts with 1415');

  /* Drop a destination, then draw the line from the rule's branch to it. */
  await page.getByTestId('flow-palette-EXTENSION').dragTo(canvas, { targetPosition: { x: 330, y: 250 } });
  const from = page.getByTestId('flow-step-geo').locator('.react-flow__handle-right').first();
  const to = page.getByTestId('flow-step-new-1').locator('.react-flow__handle-left');
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error('handles not on screen');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
  const dest = page.getByTestId('flow-step-dest:geo:0');
  await expect(dest).toContainText('Forward to Extension');
  await expect(page.getByTestId('call-flow-open-count')).toHaveText('1 open branch');

  /* Pick the person on the step's own panel. */
  await page.locator('.call-flow-panel .custom-react-select__control').last().click();
  await page.getByRole('option', { name: /Ada Lovelace/ }).click();
  await expect(dest).toContainText('Ada Lovelace');
  await expect(page.getByTestId('call-flow-open-count')).toHaveText('Every branch leads somewhere');

  /* The Call Handling tab holds the same rule. */
  await page.getByRole('tab', { name: 'Call Handling', exact: true }).click();
  await expect(page.getByPlaceholder('e.g. 1415')).toHaveValue('1415');
  await expect(page.locator('.geo-routes')).toContainText('Ada Lovelace');
});
