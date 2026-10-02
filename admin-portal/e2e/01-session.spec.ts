import { COMPANY, ORG_UUID, TOKEN } from "./support/api-mock";
import { expect, signedOutState, test } from "./support/session";

/*
 * The harness itself, before any screen is trusted to it.
 *
 * Three things every other spec leans on:
 *   - a test starts signed in, with nobody having signed in;
 *   - the application's requests carry the made-up token and organisation, to
 *     the made-up host, and are answered by the mock;
 *   - a request the mock was never taught is aborted and written down - and a
 *     visitor who is NOT signed in is sent to the sign-in page without one
 *     request being made.
 */

test.describe("the session the tests start with", () => {
  test("a private screen opens without a sign-in, and its requests carry the made-up session", async ({ page, office }) => {
    const sent: { url: string; authorization: string | null; org: string | null }[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/") && request.method() !== "OPTIONS") {
        sent.push({ url: request.url(), authorization: request.headers().authorization ?? null, org: request.headers()["x-org-id"] ?? null });
      }
    });

    const api = await office.open("/add-ons");
    /* The layout's own header names the screen: nobody was sent to the sign-in page. */
    await expect(page.getByRole("banner").getByRole("heading", { name: "Add-ons" })).toBeVisible();
    await expect(page).toHaveURL(/\/add-ons$/);
    await expect.poll(() => api.count("admin/addon/list")).toBeGreaterThan(0);

    expect(sent.length).toBeGreaterThan(0);
    for (const request of sent) {
      expect(request.url.startsWith("https://api.test.invalid/api/"), `${request.url} is not the made-up API`).toBe(true);
      expect(request.authorization).toBe(`Bearer ${TOKEN}`);
      expect(request.org).toBe(ORG_UUID);
    }
  });

  test("a request nobody taught the mock is aborted and written down", async ({ page, office }) => {
    const api = await office.open("/add-ons");
    await expect(page.getByRole("banner").getByRole("heading", { name: "Add-ons" })).toBeVisible();
    await expect.poll(() => api.count("admin/addon/list")).toBeGreaterThan(0);

    const outcome = await page.evaluate(async () => {
      try {
        await fetch("https://api.test.invalid/api/admin/nobody/taught-this", { method: "POST", body: "{}" });
        return "answered";
      } catch {
        return "aborted";
      }
    });
    expect(outcome).toBe("aborted");
    expect(office.api.unmocked).toEqual([{ method: "POST", url: "https://api.test.invalid/api/admin/nobody/taught-this" }]);

    const elsewhere = await page.evaluate(async () => {
      try {
        await fetch("https://somewhere-real.example.com/collect");
        return "answered";
      } catch {
        return "aborted";
      }
    });
    expect(elsewhere).toBe("aborted");
    expect(office.api.unmocked).toHaveLength(2);

    /* This test asked for both on purpose; the fixture would fail it otherwise. */
    office.api.unmocked.length = 0;
    office.allowConsole(/Failed to load resource|ERR_BLOCKED_BY_CLIENT|ERR_FAILED/);
  });

  test("a company's own screens, which sit outside the main layout, open under the same session", async ({ page, office }) => {
    /* The guard reads the organisation from storage on every route. */
    await office.open(`/company-info/${COMPANY.ACME}/plan-details`);
    await expect(page).toHaveURL(new RegExp(`/company-info/${COMPANY.ACME}/plan-details$`));
    await expect(page.getByText("Acme Dental Group").first()).toBeVisible();
  });
});

test.describe("a visitor who is not signed in", () => {
  test.use({ storageState: signedOutState });

  test("is sent to the sign-in page, and no API request is made", async ({ page, office }) => {
    await office.open("/plans");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('input[type="password"]')).toBeVisible();
    expect(office.api.calls).toEqual([]);
  });
});
