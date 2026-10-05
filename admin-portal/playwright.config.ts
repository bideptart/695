import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

/*
 * Browser tests for the back office (the provider's administrator portal).
 *
 * One project, `mocked`, and it is the only way these tests run: a production
 * build of the application - made by e2e/build.mjs with the env file written
 * for the tests, every host in it made up - is served locally by
 * `vite preview`, and EVERY request the application makes is answered by
 * e2e/support/api-mock.ts. A request the mock has not been taught is aborted,
 * written down and fails the test; nothing is ever sent to a real server, and
 * nobody signs in (e2e/support/session.ts starts each test as an
 * administrator with made-up values).
 *
 * There is deliberately no `live` project here. The back office can change
 * every company's plan, price and status; a test that signs in to a real one
 * is not something to leave lying around behind an environment variable.
 *
 * What a run can be told:
 *   E2E_DIST    the build to serve (default e2e/.build/dist). Point it at a
 *               build of somebody's work in progress to try the specs on it.
 *   E2E_SHOTS   where the full-page screenshots go, one per screen per width
 *               (default e2e/.artifacts/screens).
 *   E2E_FIXME   "run" turns every test.fixme in the specs into a real test -
 *               that is how a build that claims to have the fix is checked.
 *   E2E_PORT    the preview port (default 4173).
 */
const PREVIEW_PORT = Number(process.env.E2E_PORT || 4173);
const PREVIEW_URL = `http://localhost:${PREVIEW_PORT}`;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(process.env.E2E_DIST || path.join(HERE, "e2e", ".build", "dist"));

export default defineConfig({
  testDir: "e2e",
  outputDir: process.env.E2E_OUTPUT || "e2e/.artifacts/test-results",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["github"], ["list"]] : [["list"]],
  timeout: 90_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: PREVIEW_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    /* A control that is not there fails in fifteen seconds, not at the end of
       the test: on a build that lacks a screen, ninety seconds a test adds up. */
    actionTimeout: 15_000,
    /* The header prints today's date in IST and the screens print dates in the
       browser's zone; pinned so a screenshot taken at 23:50 UTC is not a
       different picture from one taken at 00:10. */
    timezoneId: "UTC",
    locale: "en-US",
  },
  projects: [
    {
      name: "mocked",
      testMatch: /.*\.spec\.ts$/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: process.env.E2E_NO_SERVER
    ? undefined
    : {
        command: `npx vite preview --outDir "${DIST}" --host localhost --port ${PREVIEW_PORT} --strictPort`,
        url: PREVIEW_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
