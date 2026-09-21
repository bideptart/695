import { defineConfig, devices } from '@playwright/test';

/*
 * Two projects, and the difference between them is the whole point.
 *
 * `mocked` is the one CI runs. It serves a real production build with
 * `vite preview` and answers every /api/ request from e2e/support/api-mock.ts,
 * whose shapes were read out of the frontend's own client and page code - never
 * from a live call. It needs no credentials, no network and no OTP.
 *
 * `live` is opt-in and skips itself when BASE_URL is not set. The real sign-in
 * sends a login OTP to every user since 18 Sep, and the admin portal is behind
 * Turnstile, so it reads E2E_EMAIL, E2E_PASSWORD and E2E_MASTER_OTP from the
 * environment. Without all four variables there is nothing it can honestly do,
 * so it does nothing.
 *
 * Preview is pinned to the hostname `localhost` deliberately: the login screen
 * skips the Turnstile widget on localhost (src/pages/login/index.tsx), and on
 * 127.0.0.1 it would not.
 */
const PREVIEW_PORT = Number(process.env.E2E_PORT || 4173);
const PREVIEW_URL = `http://localhost:${PREVIEW_PORT}`;
const LIVE_URL = process.env.BASE_URL;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    /* The softphone asks for microphone and camera on first load and puts a
       modal over the whole app until it is answered. Granting them up front is
       not a shortcut past a real dialog - it is what a signed-in person's
       browser already looks like. */
    permissions: ['microphone', 'camera'],
  },
  projects: [
    {
      name: 'mocked',
      // Everything except *.live.spec.ts, which belongs to the project below.
      // Without the exclusion the live file also ran here and skipped itself,
      // and would have RUN here the moment somebody exported BASE_URL.
      testMatch: /.*(?<!\.live)\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], baseURL: PREVIEW_URL },
    },
    {
      name: 'live',
      testMatch: /.*\.live\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: LIVE_URL || PREVIEW_URL },
    },
  ],
  webServer: process.env.E2E_NO_SERVER
    ? undefined
    : {
        command: `npx vite preview --host localhost --port ${PREVIEW_PORT} --strictPort`,
        url: PREVIEW_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
