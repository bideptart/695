import type { Page } from "@playwright/test";
import { expect, expectNothingEscaped, test } from "./support/session";
import { settle } from "./support/layout";

/*
 * Stripe test and live, per company.
 *
 * Organisations › a row › Stripe settings: the test keys and the live keys,
 * each refused before sending when they cannot be right (wrong mode, two
 * accounts, a web address), and checked with Stripe by the server; where to
 * find each value; the webhook URL and its events to copy; the mode new
 * companies start in, changed with the mode typed, a reason and the password.
 *
 * Settings › Payment mode (Stripe): every company with a Test or Live tag,
 * filters, and moving one or many - what it would mean first (cards after,
 * automatic top-up or extra storage without a card, a payment still in
 * progress at Stripe), then the confirmation, then what was done. The history.
 *
 * Companies: a Test or Live tag beside each company's status.
 */

const LIVE = { pk: "pk_live_51BBBBBBBBBBBBBBBlivekey", sk: "sk_live_51BBBBBBBBBBBBBBBlivesecret", wh: "whsec_live5678" };

const rowOf = (page: Page, subDomain: string) => page.locator("tr", { hasText: subDomain });
const settings = (page: Page) => page.getByTestId("stripe-settings");
const openSettings = async (page: Page) => {
  const row = rowOf(page, "695.mycountrymobile.com");
  await expect(row).toBeVisible();
  await row.getByRole("button").last().click();
  await page.getByText("Stripe settings (test / live)", { exact: true }).click();
  await expect(settings(page)).toBeVisible();
};
const modePage = (page: Page) => page.getByTestId("payment-modes");
const switcher = (page: Page) => page.getByTestId("switch-companies");

test.describe("Stripe settings on an organisation", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("the keys in use today are the test set; live is not set up; the default is test", async ({ page, office }) => {
    await office.open("/organisations");
    await openSettings(page);
    await expect(settings(page).getByTestId("default-mode")).toContainText("Test");
    await expect(settings(page).getByTestId("keys-status-test")).toContainText("The test keys are complete");
    await expect(settings(page).getByTestId("keys-status-test")).toContainText("the keys in use today");
    await settings(page).getByRole("tab", { name: /Live keys/ }).click();
    await expect(settings(page).getByTestId("keys-status-live")).toContainText("The live keys are not complete");
    await expect(settings(page).getByRole("link", { name: "Open live API keys" }).first()).toHaveAttribute("href", "https://dashboard.stripe.com/apikeys");
    await expect(settings(page).getByRole("link", { name: "Open live webhooks" })).toHaveAttribute("href", "https://dashboard.stripe.com/webhooks");
    await expect(settings(page).getByTestId("webhook-live")).toContainText("https://695api.example.test/api/payment/webhook/payment-status");
    await expect(settings(page).getByTestId("webhook-live")).toContainText("charge.dispute.funds_reinstated");
    expectNothingEscaped(office);
  });

  test("the 9 Oct mix-up cannot be saved: a test key in the live set, a web address as the secret", async ({ page, office }) => {
    const api = await office.open("/organisations");
    await openSettings(page);
    await settings(page).getByRole("tab", { name: /Live keys/ }).click();
    await settings(page).getByLabel("Publishable key").fill("pk_test_51AAAAAAAAAAAAAAAtestkey");
    await expect(settings(page).getByText("That is a test key. The live keys need pk_live_.")).toBeVisible();
    await settings(page).getByLabel("Publishable key").fill(LIVE.pk);
    await settings(page).getByLabel("Secret key").fill("sk_live_51CCCCCCCCCCCCCCCother");
    await settings(page).getByLabel("Its signing secret").fill("https://695api.example.test/api/payment/webhook/payment-status");
    await expect(settings(page).getByText(/web address/).first()).toBeVisible();
    await expect(settings(page).getByRole("button", { name: "Check and save live keys" })).toBeDisabled();
    await settings(page).getByLabel("Its signing secret").fill(LIVE.wh);
    await expect(settings(page).getByTestId("action-why")).toContainText("different Stripe accounts");
    expect(api.count("admin/stripe-modes/keys")).toBe(0);
  });

  test("a Stripe refusal is said beside the field; good live keys are saved, with what is missing at Stripe", async ({ page, office }) => {
    const api = await office.open("/organisations");
    office.allowConsole(/status of 422/);
    await openSettings(page);
    await settings(page).getByRole("tab", { name: /Live keys/ }).click();
    await settings(page).getByLabel("Publishable key").fill(LIVE.pk);
    await settings(page).getByLabel("Secret key").fill("sk_live_51BBBBBBBBBBBBBBBrevoked");
    await settings(page).getByLabel("Its signing secret").fill(LIVE.wh);
    await settings(page).getByRole("button", { name: "Check and save live keys" }).click();
    await expect(settings(page).getByText("Stripe refused the secret key. Copy it again from the API keys page, or roll it there.").first()).toBeVisible();
    await settings(page).getByLabel("Secret key").fill(LIVE.sk);
    await settings(page).getByRole("button", { name: "Check and save live keys" }).click();
    await expect(page.getByText("The live keys are saved.")).toBeVisible();
    expect(api.lastBody("admin/stripe-modes/keys")).toEqual({ uuid: "e2e-org-with-stripe", mode: "live", publish_key: LIVE.pk, secret_key: LIVE.sk, webhook_secret: LIVE.wh });
    await expect(settings(page).getByTestId("keys-status-live")).toContainText("The live keys are complete");
    await expect(settings(page).getByTestId("key-warnings")).toContainText("no live webhook");
  });

  test("making live the default: new companies only, with LIVE typed, a reason and the password", async ({ page, office }) => {
    const api = await office.open("/organisations", { stripe: { liveKeys: true } });
    await openSettings(page);
    const section = settings(page).getByTestId("default-mode");
    await section.getByRole("button", { name: "Make live the default…" }).click();
    await expect(section.getByTestId("default-why")).toHaveText("Type LIVE to confirm.");
    await section.getByLabel("Type LIVE to confirm").fill("live");
    await section.getByLabel(/Reason/).fill("Launch: new sign-ups pay for real");
    await expect(section.getByTestId("default-why")).toHaveText("Your password is needed again for this.");
    await section.getByLabel("Your password, again").fill("right password");
    await section.getByRole("button", { name: "Make live the default" }).click();
    await expect(page.getByText("New companies now start in live mode.")).toBeVisible();
    expect(api.lastBody("admin/stripe-modes/default")).toEqual({ uuid: "e2e-org-with-stripe", mode: "live", scope: "new", confirm: "live", reason: "Launch: new sign-ups pay for real", password: "right password" });
    await expect(section).toContainText("Live");
  });

  test("on a server without the update: the old form, said as that", async ({ page, office }) => {
    await office.open("/organisations", { serverWithoutAdditions: true });
    office.allowConsole(/status of 404/);
    const row = rowOf(page, "695.mycountrymobile.com");
    await row.getByRole("button").last().click();
    await page.getByText("Stripe settings (test / live)", { exact: true }).click();
    await expect(page.getByTestId("stripe-needs-update")).toContainText("apply-stripe-modes.sh");
  });
});

test.describe("Settings › Payment mode (Stripe)", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("the figures, and every company with its tag; Live and Test filters", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await office.open("/payment-modes", { stripe: { liveKeys: true } });
    await expect(modePage(page).getByRole("heading", { name: "Payment mode (Stripe)" })).toBeVisible();
    await expect(page.getByTestId("figure-default")).toContainText("Test");
    await expect(page.getByTestId("figure-keys")).toContainText("Live ready");
    const table = modePage(page).getByTestId("mode-table");
    await expect(table.locator("tbody tr").first()).toContainText("Test");
    await expect(table.locator("tbody tr").filter({ hasText: "Acme Dental Group" })).toContainText("automatic top-up on");
    await modePage(page).getByRole("tab", { name: "Live" }).click();
    await expect(modePage(page).getByText("No company matches")).toBeVisible();
    await expect(page.getByRole("link", { name: "Payment mode (Stripe)" }).first()).toBeAttached();
    expectNothingEscaped(office);
  });

  test("moving two companies to live: the preview, consent for extra storage, the guard, the result", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const api = await office.open("/payment-modes", { stripe: { liveKeys: true } });
    const table = modePage(page).getByTestId("mode-table");
    await table.getByRole("checkbox", { name: "Select Acme Dental Group" }).check();
    await table.getByRole("checkbox", { name: "Select Bolt Logistics" }).check();
    await page.getByTestId("selection-bar").getByRole("button", { name: "Move to live" }).click();
    await expect(switcher(page).getByTestId("switch-summary")).toContainText("2 to move to live");
    await expect(switcher(page)).toContainText("Automatic top-up is on");
    await expect(switcher(page)).toContainText("GB of extra storage");
    await expect(switcher(page).getByTestId("action-why")).toHaveText("Tick the box above to accept the warnings.");
    await switcher(page).getByRole("checkbox", { name: /read the warnings/ }).check();
    await switcher(page).getByLabel("Type LIVE to confirm").fill("LIVE");
    await switcher(page).getByLabel(/Reason/).fill("Both customers are ready to pay");
    await switcher(page).getByLabel("Your password, again").fill("right password");
    await switcher(page).getByRole("button", { name: "Move 2 to live" }).click();
    await expect(switcher(page).getByTestId("switch-results")).toContainText("2 of 2 switched to live.");
    const body = api.lastBody("admin/stripe-modes/switch");
    expect(body).toMatchObject({ mode: "live", confirm: "LIVE", reason: "Both customers are ready to pay", password: "right password", accept_warnings: true });
    expect((body.company_uuids as string[]).length).toBe(2);
    await switcher(page).getByRole("button", { name: "Close" }).click();
    await expect(table.locator("tbody tr").filter({ hasText: "Acme Dental Group" })).toContainText("Live");
    await expect(page.getByTestId("figure-live")).toContainText("2");
    await page.getByTestId("mode-history").locator("summary").click();
    await expect(page.getByTestId("mode-history")).toContainText("Company switched · Acme Dental Group · test → live");
  });

  test("a company with a payment in progress at Stripe is not moved, and says why", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await office.open("/payment-modes", { stripe: { liveKeys: true, inFlight: ["Acme Dental Group"] } });
    const table = modePage(page).getByTestId("mode-table");
    await table.locator("tbody tr").filter({ hasText: "Acme Dental Group" }).getByRole("button", { name: "Move to live" }).click();
    await expect(switcher(page)).toContainText("still processing");
    await expect(switcher(page).getByTestId("action-why")).toHaveText("None of these companies can be switched now.");
  });

  test("moving to test asks for no password", async ({ page, office }) => {
    await office.open("/payment-modes", { stripe: { liveKeys: true } });
    await page.setViewportSize({ width: 1440, height: 900 });
    const table = modePage(page).getByTestId("mode-table");
    await table.getByRole("checkbox", { name: "Select Cedar Support Co" }).check();
    await page.getByTestId("selection-bar").getByRole("button", { name: "Move to test" }).click();
    await expect(switcher(page)).toContainText("already in test");
    await expect(switcher(page).getByLabel("Your password, again")).toHaveCount(0);
  });

  test("on a server without the update: said in words", async ({ page, office }) => {
    await office.open("/payment-modes", { serverWithoutAdditions: true });
    office.allowConsole(/status of 404/);
    await expect(page.getByTestId("payment-modes-needs-update")).toContainText("apply-stripe-modes.sh");
  });

  for (const size of [
    { width: 390, height: 664 },
    { width: 768, height: 900 },
    { width: 1366, height: 625 },
    { width: 1920, height: 940 },
  ]) {
    test(`at ${size.width}x${size.height}: nothing sideways; the switch's buttons in sight`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await office.open("/payment-modes", { stripe: { liveKeys: true } });
      await expect(page.getByTestId(size.width < 1000 ? "mode-cards" : "mode-table")).toBeVisible();
      await settle(page, 200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await page.getByRole("button", { name: "Move to live" }).first().click();
      await expect(switcher(page).getByTestId("switch-summary")).toBeVisible();
      await expect(switcher(page).getByTestId("action-bar").getByRole("button", { name: /^Move / })).toBeInViewport({ ratio: 1 });
      await expect(switcher(page).getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
    });
  }
});

test.describe("Companies: a Test or Live tag", () => {
  test("beside each company's status, when the server says its mode", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await office.open("/companies", { stripeModeTags: true });
    const row = page.getByRole("main").locator("tbody tr").filter({ hasText: "Acme Dental Group" }).first();
    await expect(row.getByTestId("company-stripe-mode")).toHaveText("Test");
    await expect(row.getByTestId("company-status")).toBeVisible();
  });
});
