import type { Page } from "@playwright/test";
import { expect, expectNothingEscaped, test } from "./support/session";
import { settle } from "./support/layout";

/*
 * Organisations › a row › Fax settings (Telnyx).
 *
 * What fax needs from the organisation's Telnyx account - the API key, the Fax
 * Application ID and the webhook public key - each with where to find it; the
 * two webhook addresses to paste into Telnyx, with Copy; a check that asks
 * Telnyx whether it all matches; and a save that sends only what changed.
 *
 * On a server without the update (apply-org-telnyx.sh) the drawer says so and
 * asks for what that server can save: the key and the ID, every time.
 */

const KEY = "KEY0" + "A1b2C3d4E5f6G7h8I9j0".repeat(2) + "_xYz-123456789012";
const PUBLIC_KEY = "tyR0eQpGu8kbPZ7nH1+xV0w2s4kqXbq7m3n9Lp2Zr0A=";

const rowOf = (page: Page, subDomain: string) => page.locator("tr", { hasText: subDomain });
const drawer = (page: Page) => page.getByTestId("fax-settings");
const save = (page: Page) => drawer(page).getByRole("button", { name: /^Save fax settings$|^Saving/ });

const openFax = async (page: Page, subDomain = "695.mycountrymobile.com") => {
  const row = rowOf(page, subDomain);
  await expect(row).toBeVisible();
  await row.getByRole("button").last().click();
  await page.getByText("Fax settings (Telnyx)", { exact: true }).click();
  await expect(drawer(page)).toBeVisible();
};

test.describe("Organisations: fax settings (Telnyx)", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("says fax is set up, what is saved, and the addresses to paste into Telnyx", async ({ page, office, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await office.open("/organisations");
    await openFax(page);
    await expect(drawer(page).getByTestId("fax-readiness")).toContainText("Fax is set up");
    await expect(drawer(page).getByTestId("fax-readiness")).toContainText("Webhook check: on");
    await expect(drawer(page)).toContainText("A key is saved, ending 1234");
    await expect(drawer(page).getByLabel("Fax Application ID")).toHaveValue("1293384261075731499");
    await expect(drawer(page)).toContainText("https://695api.example.test/api/fax/webhook/inbound");
    await expect(drawer(page)).toContainText("https://695api.example.test/api/fax/webhook/failover");
    await drawer(page).getByRole("button", { name: "Copy the webhook url" }).click();
    await expect(drawer(page).getByRole("button", { name: "Copy the webhook url" })).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("https://695api.example.test/api/fax/webhook/inbound");
    /* Every "where to find it" goes to Telnyx, in a new tab. */
    const links = drawer(page).getByRole("link", { name: "Where to find it" });
    await expect(links).toHaveCount(3);
    for (const href of await links.evaluateAll((all) => all.map((a) => [a.getAttribute("href"), a.getAttribute("target")]))) {
      expect(href[0]).toMatch(/^https:\/\/portal\.telnyx\.com\//);
      expect(href[1]).toBe("_blank");
    }
    /* Nothing typed: Save is off, and it says why. */
    await expect(save(page)).toBeDisabled();
    await expect(drawer(page).getByTestId("action-why")).toHaveText("Nothing has changed yet.");
    expectNothingEscaped(office);
  });

  test("the Fax Application ID alone can be changed: the key is not sent, the saved one is kept", async ({ page, office }) => {
    const api = await office.open("/organisations");
    await openFax(page);
    await drawer(page).getByLabel("Fax Application ID").fill("2222222222222222222");
    await save(page).click();
    await expect.poll(() => api.count("admin/organisation/add-telnyx-details")).toBe(1);
    expect(api.lastBody("admin/organisation/add-telnyx-details")).toEqual({ uuid: "e2e-org-with-stripe", telnyx_details: { telnyx_fax_connection_id: "2222222222222222222" } });
    await expect(page.getByText("Fax settings saved.")).toBeVisible();
    await expect(drawer(page).getByLabel("Fax Application ID")).toHaveValue("2222222222222222222");
    expectNothingEscaped(office);
  });

  test("a value that cannot be right is refused before it is sent, with the reason", async ({ page, office }) => {
    const api = await office.open("/organisations");
    await openFax(page);
    await drawer(page).getByLabel("Telnyx API key (v2)").fill("https://portal.telnyx.com/#/app/api-keys");
    await expect(drawer(page).getByText("That is a web address, not an API key.").first()).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await drawer(page).getByLabel("Telnyx API key (v2)").fill(KEY);
    await drawer(page).getByLabel("Webhook public key").fill(KEY);
    await expect(drawer(page).getByText("That is an API key. The webhook public key is a different value.").first()).toBeVisible();
    await drawer(page).getByLabel("Webhook public key").fill(PUBLIC_KEY);
    await expect(save(page)).toBeEnabled();
    await save(page).click();
    await expect.poll(() => api.count("admin/organisation/add-telnyx-details")).toBe(1);
    expect(api.lastBody("admin/organisation/add-telnyx-details")).toEqual({
      uuid: "e2e-org-with-stripe",
      telnyx_details: { telnyx_api_key: KEY, telnyx_fax_connection_id: "1293384261075731499", telnyx_public_key: PUBLIC_KEY },
    });
    expect(api.unmocked).toEqual([]);
  });

  test("Check with Telnyx: everything matches", async ({ page, office }) => {
    const api = await office.open("/organisations");
    await openFax(page);
    await drawer(page).getByRole("button", { name: "Check with Telnyx" }).click();
    await expect(drawer(page).getByTestId("fax-check-result")).toContainText("everything matches");
    await expect(drawer(page).getByTestId("fax-check-result")).toContainText("695 fax");
    expect(api.lastBody("admin/organisation/telnyx-check")).toEqual({ uuid: "e2e-org-with-stripe" });
    expectNothingEscaped(office);
  });

  test("Check with Telnyx: an app pointed at the old address is called out", async ({ page, office }) => {
    await office.open("/organisations", { telnyxCheck: "legacy-url" });
    await openFax(page);
    await drawer(page).getByRole("button", { name: "Check with Telnyx" }).click();
    const result = drawer(page).getByTestId("fax-check-result");
    await expect(result).toContainText("something needs fixing");
    await expect(result).toContainText("old address");
    await expect(result).toContainText("/api/fax/webhook/inbound");
  });

  test("Check with Telnyx: a refused key says so", async ({ page, office }) => {
    await office.open("/organisations", { telnyxCheck: "bad-key" });
    await openFax(page);
    await drawer(page).getByRole("button", { name: "Check with Telnyx" }).click();
    await expect(drawer(page).getByTestId("fax-check-result")).toContainText("Refused by Telnyx");
  });

  test("an organisation with nothing yet: not set up, what is missing, and the key is required", async ({ page, office }) => {
    const api = await office.open("/organisations", { noServerTelnyxKey: true });
    await openFax(page, "new.example.test");
    await expect(drawer(page).getByTestId("fax-readiness")).toContainText("Fax is not set up");
    await expect(drawer(page).getByTestId("fax-readiness")).toContainText("the Telnyx API key, the Fax Application ID, a webhook public key");
    await expect(drawer(page)).toContainText("The server has none, so this one is needed.");
    await expect(drawer(page).getByRole("button", { name: "Check with Telnyx" })).toBeDisabled();
    await drawer(page).getByLabel("Fax Application ID").fill("3333333333");
    await expect(drawer(page).getByTestId("action-why")).toHaveText("Fax needs the Telnyx API key.");
    await drawer(page).getByLabel("Telnyx API key (v2)").fill(KEY);
    await save(page).click();
    await expect.poll(() => api.count("admin/organisation/add-telnyx-details")).toBe(1);
    await expect(drawer(page).getByTestId("fax-readiness")).toContainText("Missing: a webhook public key");
  });

  test("a server without the update: said in words, and the key is asked for every time", async ({ page, office }) => {
    const api = await office.open("/organisations", { serverWithoutAdditions: true });
    office.allowConsole(/status of 404/);
    await openFax(page);
    await expect(drawer(page).getByTestId("fax-needs-update")).toContainText("apply-org-telnyx.sh");
    await expect(drawer(page).getByLabel("Webhook public key")).toBeDisabled();
    await expect(drawer(page).getByRole("button", { name: "Check with Telnyx" })).toBeDisabled();
    await drawer(page).getByLabel("Fax Application ID").fill("2222222222222222222");
    await expect(drawer(page).getByTestId("action-why")).toContainText("the API key must be typed again");
    await drawer(page).getByLabel("Telnyx API key (v2)").fill(KEY);
    await save(page).click();
    await expect.poll(() => api.count("admin/organisation/add-telnyx-details")).toBe(1);
    expect(api.lastBody("admin/organisation/add-telnyx-details")).toEqual({ uuid: "e2e-org-with-stripe", telnyx_details: { telnyx_api_key: KEY, telnyx_fax_connection_id: "2222222222222222222" } });
    await expect(page.getByText("Fax settings saved.")).toBeVisible();
  });

  for (const size of [
    { width: 390, height: 664 },
    { width: 1366, height: 625 },
    { width: 1280, height: 600 },
    { width: 1920, height: 940 },
  ]) {
    test(`at ${size.width}x${size.height}: Save and Cancel stay in sight, nothing sideways`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await office.open("/organisations");
      await openFax(page);
      await settle(page, 200);
      await expect(save(page)).toBeInViewport({ ratio: 1 });
      await expect(drawer(page).getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      const overflow = await drawer(page).evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
