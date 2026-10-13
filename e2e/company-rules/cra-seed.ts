import type { Page, Route } from '@playwright/test';

/* Realistic company settings for the Phone rules, Greetings and Ringing &
   voicemail checks. The shared mock answers the list with a near-empty record
   (no time zone), on which Phone rules cannot save at all, so these specs
   answer it themselves with a record shaped the way the section store keeps
   it. Saves fall through to the shared mock, which records them. */

const AT = '2026-10-01T09:00:00.000Z';

const day = (open: boolean) =>
  open
    ? { open: true, start: '09:00', end: '18:00', is_checked: false }
    : { open: false, start: '', end: '', is_checked: false };

export const SEED_SECTIONS = {
  greetings: {
    settings: {
      welcome_greeting: { enabled: false, label: '', value: '' },
      voicemail: { enabled: true, label: 'Company voicemail', value: 'company-voicemail.wav', override: false },
      ring_tone: { enabled: false, label: '', value: '' },
      on_hold_music: { enabled: false, label: '', value: '' },
    },
    version: 3,
    updated_at: AT,
  },
  operational_hours: {
    settings: {
      type: 'weekly',
      value: {
        monday: day(true),
        tuesday: day(true),
        wednesday: day(true),
        thursday: day(true),
        friday: day(true),
        saturday: day(false),
        sunday: day(false),
      },
      holidays: [],
      regional: {
        country: { label: 'United Kingdom', value: 'United Kingdom' },
        country_code: { label: 'United Kingdom (+44)', value: 'GB' },
        timezone: { label: 'Europe/London', value: 'Europe/London' },
        time_format: '12',
      },
      closed_hour_action: {
        type: 'VOICEMAIL',
        value: '1001',
        enabled: true,
        personal: true,
        type_label: 'Send to Voicemail',
        value_label: '',
      },
    },
    version: 2,
    updated_at: AT,
  },
  recording: {
    settings: {
      automatic: {
        enabled: false,
        value: '',
        label: '',
        recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3',
      },
      on_demand: {
        enabled: false,
        recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3',
        recording_Off: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3',
      },
    },
    version: 2,
    updated_at: AT,
  },
  display_number: {
    settings: {
      incoming: { label: 'Yes', value: true },
      masking: { type: 'N', label: 'None', value: '' },
      show_number_if_blocked: 'NO',
    },
    version: 1,
    updated_at: AT,
  },
  transcription: { settings: { enabled: false }, version: 1, updated_at: AT },
  ai_call_monitoring: { settings: { enabled: false }, version: 1, updated_at: AT },
  voicemail_pin: {
    settings: { value: '', users: [], voicemail_to_text: 'NO', override: false },
    version: 4,
    updated_at: AT,
  },
  company_ring_time: {
    settings: { version: 1, seconds: 30, apply_to_new_people: true },
    version: 5,
    updated_at: AT,
  },
  company_policies: {
    settings: {
      call_recording: { announcement_to_caller: true },
      voicemail: { max_message_minutes: 3, min_pin_length: 4 },
    },
    version: 1,
    updated_at: AT,
  },
};

export const SAVE = '/api/tenant/user/company-settings/save';

/** Answers the company settings list with the seed; records every save body. */
export async function seedCompany(page: Page) {
  const saves: { section: string; settings: any; version?: number }[] = [];
  await page.route('**/api/tenant/user/company-settings/list', (route: Route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: true, message: 'OK', data: { result: { sections: SEED_SECTIONS } } }),
    }),
  );
  await page.route('**/api/tenant/user/company-settings/save', (route: Route) => {
    try {
      saves.push(JSON.parse(route.request().postData() || 'null'));
    } catch {
      /* not JSON - leave it to the shared mock */
    }
    return route.fallback();
  });
  return saves;
}

/** The body sent for one section, the last time it was saved. */
export const bodyFor = (saves: { section: string }[], section: string) =>
  [...saves].reverse().find((s) => s.section === section) as any;
