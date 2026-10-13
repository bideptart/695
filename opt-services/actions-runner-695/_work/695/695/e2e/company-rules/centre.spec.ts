import { test, expect, type Page } from '@playwright/test';
import { mockApi, signedIn } from '../support/api-mock';

/* Policies, Break reasons, Campaign timers and Alerts, after the owner's
   prototype (12 Oct 2026). Payload parity is the point: every body asserted
   here was captured from the sections' OLD Save buttons on 2a236139 and must
   not change now that the header's Save settings sends them. */

const SAVE = '/api/tenant/user/company-settings/save';
const ALERT_SAVE = '/api/tenant/queue-alerts/save';

const RULE = {
  id: 'qa_1',
  name: 'Slow answers',
  metric: 'asa_seconds',
  operator: '>',
  threshold: 60,
  window_minutes: 15,
  queue_uuids: ['q1'],
  min_calls: 3,
  recipients: { mode: 'custom', emails: ['lead@example.com'], phones: [] },
  channel: { email: true, sms: false },
  webhook_url: null,
  enabled: true,
};

const saveSettings = (page: Page) => page.getByRole('button', { name: 'Save settings' }).click();
const unsaved = (page: Page) => page.getByRole('button', { name: /Unsaved changes/ });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
});

test.describe('Policies', () => {
  test('saves the same company_policies body the old Save sent', async ({ page }) => {
    const api = await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/policies');

    await expect(page.getByRole('button', { name: 'Save settings' })).toBeDisabled();
    await page.getByRole('switch', { name: 'Admins can play anyone’s calls' }).click();
    await page.getByLabel('Minimum PIN length').fill('6');
    await expect(unsaved(page)).toBeVisible();

    /* Turning admins' access off is one of the prototype's risks: asked first. */
    await saveSettings(page);
    const ask = page.getByRole('dialog', { name: 'Check before you save' });
    await expect(ask).toContainText('Admins can no longer play other people’s calls');
    await ask.getByRole('button', { name: 'Save anyway' }).click();

    await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBe(1);
    expect(api.lastBody(SAVE)).toMatchObject({
      section: 'company_policies',
      settings: {
        version: 1,
        default_language: 'en-US',
        voicemail: { min_pin_length: 6, max_message_minutes: 3, transcription_default: false },
        call_recording: {
          mode: 'off',
          announcement_to_caller: true,
          announcement_scope: 'all',
          announcement_text: '',
          announcement_file: null,
          announcement_file_text: null,
        },
        default_country: null,
        recording_access: { own: true, admins_all: false },
        data_retention: {
          call_recordings: { mode: 'indefinite', days: null },
          voicemails: { mode: 'indefinite', days: null },
        },
        international_calling: { new_user_default: 'blocked' },
      },
    });
    await expect(page.getByText(/All changes saved/)).toBeVisible();
    await expect(unsaved(page)).toHaveCount(0);
  });

  test('cancelling the risk question sends nothing', async ({ page }) => {
    const api = await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/policies');
    await page.getByRole('switch', { name: 'Announce recording to callers' }).click();
    await expect(page.getByText('Callers will not be told')).toBeVisible();
    await saveSettings(page);
    await page
      .getByRole('dialog', { name: 'Check before you save' })
      .getByRole('button', { name: 'Cancel' })
      .click();
    expect(api.count(SAVE)).toBe(0);
    await expect(unsaved(page)).toBeVisible();
  });

  test('a ready-made wording fills the box; a bad PIN length blocks saving', async ({ page }) => {
    const api = await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/policies');

    await page.getByRole('button', { name: /^Option 1/ }).click();
    await expect(page.getByLabel('Announcement wording')).toHaveValue(
      'This call may be recorded or transcribed by us, or by a third party acting on our behalf.',
    );
    await page.getByLabel('Minimum PIN length').fill('2');
    await expect(page.getByText('Enter a whole number between 4 and 10')).toBeVisible();
    await saveSettings(page);
    expect(api.count(SAVE)).toBe(0);

    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(page.getByLabel('Minimum PIN length')).toHaveValue('4');
    await expect(page.getByLabel('Announcement wording')).toHaveValue('');
  });

  test('retention keeps up to 3650 days, as the nightly sweep does', async ({ page }) => {
    const api = await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/policies');
    await page.getByLabel('Call recordings', { exact: true }).selectOption('days');
    await page.locator('#pol-retention_recordings-days').fill('3651');
    await expect(page.getByText(/between 1 and 3650/)).toBeVisible();
    await page.locator('#pol-retention_recordings-days').fill('400');
    await saveSettings(page);
    await page
      .getByRole('dialog', { name: 'Check before you save' })
      .getByRole('button', { name: 'Save anyway' })
      .click();
    await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBe(1);
    expect(api.lastBody(SAVE)).toMatchObject({
      section: 'company_policies',
      settings: { data_retention: { call_recordings: { mode: 'days', days: 400 } } },
    });
  });
});

test.describe('Break reasons', () => {
  test('activity codes: inline switch and the add dialog save the old body', async ({ page }) => {
    const api = await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/break-reasons');

    await page.getByRole('switch', { name: 'Paid — Lunch' }).click();
    await page.getByRole('button', { name: 'Add reason' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a reason' });
    await dialog.getByLabel('Name').fill('Break');
    await dialog.getByRole('button', { name: 'Add reason' }).click();
    await expect(dialog.getByText('“Break” is already a reason.')).toBeVisible();
    await dialog.getByLabel('Name').fill('Training');
    await dialog.getByRole('button', { name: 'Add reason' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('row', { name: /Training/ })).toBeVisible();

    await saveSettings(page);
    await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBe(1);
    expect(api.lastBody(SAVE)).toEqual({
      section: 'break_reasons',
      settings: {
        schema_version: 1,
        reasons: [
          {
            id: 'break',
            name: 'Break',
            category: 'break',
            paid: true,
            counts_as_work: false,
            shrinkage: 'planned',
            agent_may_pick: true,
            limit_minutes: 15,
            max_per_day: null,
            built_in: true,
          },
          {
            id: 'lunch',
            name: 'Lunch',
            category: 'meal',
            paid: true,
            counts_as_work: false,
            shrinkage: 'planned',
            agent_may_pick: true,
            limit_minutes: 30,
            max_per_day: 1,
            built_in: true,
          },
          {
            id: 'busy',
            name: 'Busy',
            category: 'off_queue_work',
            paid: true,
            counts_as_work: true,
            shrinkage: null,
            agent_may_pick: true,
            limit_minutes: null,
            max_per_day: null,
            built_in: true,
          },
          {
            id: 'training',
            name: 'Training',
            limit_minutes: 15,
            max_per_day: null,
            built_in: false,
            category: 'break',
            paid: true,
            counts_as_work: false,
            shrinkage: 'planned',
            agent_may_pick: true,
          },
        ],
      },
    });
  });

  test('search, filter, delete with confirm, and built-ins cannot be deleted', async ({ page }) => {
    const api = await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/break-reasons');

    await expect(page.getByRole('button', { name: 'Delete Lunch' })).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Filter by category' }).selectOption('meal');
    await expect(page.getByRole('row', { name: /Lunch/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Busy/ })).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Filter by category' }).selectOption('all');
    await page.getByRole('searchbox', { name: 'Search activity codes' }).fill('zzz');
    await expect(page.getByText('No codes match')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search activity codes' }).fill('');

    await page.getByRole('button', { name: 'Add reason' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a reason' });
    await dialog.getByLabel('Name').fill('Coaching');
    await dialog.getByLabel('Allowance').fill('999');
    await dialog.getByRole('button', { name: 'Add reason' }).click();
    await expect(dialog.getByText('Enter 1–240 minutes, or leave it empty.')).toBeVisible();
    await dialog.getByLabel('Allowance').fill('20');
    await dialog.getByRole('button', { name: 'Add reason' }).click();

    await page.getByRole('button', { name: 'Delete Coaching' }).click();
    await page
      .getByRole('dialog', { name: 'Delete “Coaching”?' })
      .getByRole('button', { name: 'Delete reason' })
      .click();
    await expect(page.getByRole('row', { name: /Coaching/ })).toHaveCount(0);
    /* Back to what was loaded: nothing to save. */
    await expect(page.getByRole('button', { name: 'Save settings' })).toBeDisabled();
    expect(api.count(SAVE)).toBe(0);
  });

  test('lost connection saves the queue section; out of range blocks; reset', async ({ page }) => {
    const api = await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/break-reasons');

    const grace = page.getByLabel('Grace period');
    await grace.fill('5');
    await expect(page.getByText(/whole number of seconds from 15 to 86400/)).toBeVisible();
    await saveSettings(page);
    expect(api.count(SAVE)).toBe(0);

    await grace.fill('120');
    await expect(page.getByText('120 seconds = 2 minutes')).toBeVisible();
    await saveSettings(page);
    await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBe(1);
    expect(api.lastBody(SAVE)).toEqual({
      section: 'queue',
      settings: { disconnect_grace_seconds: 120 },
    });

    await page.getByRole('button', { name: 'Reset to 60 seconds' }).click();
    await expect(grace).toHaveValue('60');
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(grace).toHaveValue('120');
  });
});

test.describe('Campaign timers', () => {
  test('defaults save the campaign_timers body; a bad number blocks', async ({ page }) => {
    const api = await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/campaign-timers');

    const preview = page.getByLabel('Preview time (seconds)');
    await preview.fill('5');
    await expect(page.getByText('Preview time must be 10 to 300 seconds.')).toBeVisible();
    await saveSettings(page);
    expect(api.count(SAVE)).toBe(0);

    await preview.fill('45');
    await expect(unsaved(page)).toBeVisible();
    await saveSettings(page);
    await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBe(1);
    expect(api.lastBody(SAVE)).toEqual({
      section: 'campaign_timers',
      settings: {
        schema_version: 1,
        preview_time: 45,
        wrapup_time: 30,
        wrapup_mode: 'MANDATORY_TIMEOUT',
        wait_after_call: 0,
        contact_retry: 15,
      },
    });
  });

  test('campaign limits save the queue section body', async ({ page }) => {
    const api = await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/campaign-timers');

    await page.getByLabel('Line ceiling per campaign').fill('150');
    await page.getByLabel('Lines for all campaigns together').fill('300');
    await expect(page.getByText('No cap on calls to one person')).toBeVisible();
    await page.getByRole('switch', { name: 'Limit calls to one person' }).click();
    await page.getByLabel('Most calls').fill('3');
    await page.getByLabel('Per', { exact: true }).selectOption('week');
    await saveSettings(page);
    await expect.poll(() => api.count(SAVE), { timeout: 15_000 }).toBe(1);
    expect(api.lastBody(SAVE)).toEqual({
      section: 'queue',
      settings: {
        campaign_max_lines: 150,
        campaign_total_lines: 300,
        cross_campaign_attempt_cap: 3,
        cross_campaign_attempt_window: 'week',
      },
    });
  });

  test('total below the ceiling warns; discard restores', async ({ page }) => {
    await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/campaign-timers');
    await page.getByLabel('Lines for all campaigns together').fill('50');
    await expect(page.getByText('Total is below one campaign’s ceiling')).toBeVisible();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(page.getByLabel('Lines for all campaigns together')).toHaveValue('');
  });
});

test.describe('Alerts', () => {
  const withRule = async (page: Page) => {
    await page.route('**/api/tenant/queue-alerts/rules', (r) =>
      r.fulfill({ json: { status: true, data: { result: { rules: [RULE], version: 4 } } } }),
    );
    await page.route('**/api/call-queue/list', (r) =>
      r.fulfill({
        json: {
          status: true,
          data: {
            result: {
              rows: [
                { _id: 'q1', name: 'Sales' },
                { _id: 'q2', name: 'Support' },
              ],
              total: 2,
            },
          },
        },
      }),
    );
    await page.route('**/api/tenant/queue-alerts/history', (r) =>
      r.fulfill({
        json: {
          status: true,
          data: {
            result: {
              rows: [
                {
                  uuid: 'e1',
                  rule_id: 'qa_1',
                  rule_name: 'Slow answers',
                  metric: 'asa_seconds',
                  operator: '>',
                  threshold: 60,
                  window_minutes: 15,
                  queue_names: ['Sales'],
                  status: 'breached',
                  value: 75,
                  value_text: '75 seconds',
                  offered: 9,
                  evaluated_at: new Date(Date.now() - 20 * 60_000).toISOString(),
                  recipients: ['lead@example.com'],
                  channel: { email: true, sms: false },
                  email_sent: 1,
                  sms_sent: 0,
                  delivery_error: null,
                  message: '',
                },
                {
                  uuid: 'e2',
                  rule_id: 'qa_1',
                  rule_name: 'Slow answers',
                  metric: 'asa_seconds',
                  operator: '>',
                  threshold: 60,
                  window_minutes: 15,
                  queue_names: ['Support'],
                  status: 'breached',
                  value: 90,
                  value_text: '90 seconds',
                  offered: 4,
                  evaluated_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
                  recipients: [],
                  channel: { email: true, sms: false },
                  email_sent: 0,
                  sms_sent: 0,
                  delivery_error: 'No recipients',
                  message: '',
                },
              ],
            },
          },
        },
      }),
    );
  };

  test('switching a rule off saves the same rules body with its version', async ({ page }) => {
    const api = await mockApi(page);
    await withRule(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/alerts');

    await expect(page.getByText('1 of 2')).toBeVisible(); // queues covered
    await page.getByRole('switch', { name: 'Disable Slow answers' }).click();
    await saveSettings(page);
    await expect.poll(() => api.count(ALERT_SAVE), { timeout: 15_000 }).toBe(1);
    expect(api.lastBody(ALERT_SAVE)).toEqual({ rules: [{ ...RULE, enabled: false }], version: 4 });
  });

  test('a rule added in the builder saves the old body', async ({ page }) => {
    const api = await mockApi(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/alerts');

    await expect(
      page.locator('[data-setting="alert-rules"]').getByText('No rules yet'),
    ).toBeVisible();
    await expect(page.getByText('Nothing has fired yet')).toBeVisible();
    await page.getByRole('button', { name: 'Add rule' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add alert rule' });
    await expect(
      dialog.getByText('Service level drops below 80% over the last 15 minutes').first(),
    ).toBeVisible();
    await expect(dialog.getByRole('switch', { name: 'Webhook' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Add rule' }).click();
    await expect(dialog).toBeHidden();

    await saveSettings(page);
    await expect.poll(() => api.count(ALERT_SAVE), { timeout: 15_000 }).toBe(1);
    const body = api.lastBody(ALERT_SAVE) as any;
    expect(body.version).toBeUndefined();
    expect(body.rules).toHaveLength(1);
    expect(body.rules[0]).toMatchObject({
      name: '',
      metric: 'service_level_percent',
      operator: '<',
      threshold: 80,
      window_minutes: 15,
      queue_uuids: [],
      min_calls: 1,
      recipients: { mode: 'admins', emails: [], phones: [] },
      channel: { email: true, sms: false },
      webhook_url: null,
      enabled: true,
    });
    expect(body.rules[0].id).toMatch(/^qa_/);
  });

  test('the builder refuses a rule nobody would hear; details drawer; recent alerts filter', async ({
    page,
  }) => {
    const api = await mockApi(page);
    await withRule(page);
    await signedIn(page);
    await page.goto('/admin-settings/company/alerts');

    await page.getByRole('button', { name: 'Edit Slow answers' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit alert rule' });
    await dialog.getByRole('switch', { name: 'Email' }).click();
    await dialog.getByRole('button', { name: 'Save rule' }).click();
    await expect(dialog.getByText('Turn on email or text, or both.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page
      .getByRole('dialog', { name: 'Discard this rule?' })
      .getByRole('button', { name: 'Discard' })
      .click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Save settings' })).toBeDisabled();

    await page.getByRole('button', { name: 'Slow answers', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Slow answers' });
    await expect(drawer.getByText('3 calls in the window')).toBeVisible();
    await expect(drawer.getByText('lead@example.com')).toBeVisible();
    await expect(drawer.getByText(/Not delivered · Support/)).toBeVisible();
    await drawer.getByRole('button', { name: 'Close' }).click();

    const recent = page.locator('[data-setting="recent-alerts"]');
    await expect(
      recent.getByRole('row', { name: /Sales/ }).filter({ hasText: 'Sent' }),
    ).toBeVisible();
    await recent.getByRole('combobox', { name: 'Filter by status' }).selectOption('failed');
    await expect(recent.getByRole('cell', { name: 'Support' })).toBeVisible();
    await expect(recent.getByRole('cell', { name: 'Sales', exact: true })).toHaveCount(0);
    expect(api.count(ALERT_SAVE)).toBe(0);
  });
});
