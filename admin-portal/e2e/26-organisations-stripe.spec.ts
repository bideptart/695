import { expect, test } from "./support/session";

/*
 * Organisations: a site's Stripe keys are reached from the list's row menu.
 *
 * The Stripe form used to live only on /upsert-organisation-setting, which no
 * menu links to. The row menu on /organisations now opens Stripe settings:
 * the test and the live keys (e2e/28-payment-modes.spec.ts). On a server
 * without that update the same item opens the old single-set form, whose
 * save goes to the same endpoint with the row's own uuid - pinned here.
 */

const rowOf = (page, subDomain: string) => page.locator("tr", { hasText: subDomain });

test.describe("Organisations: Stripe details from the row menu", () => {
  test("on a server without the update: the old form, saving to that site", async ({ page, office }) => {
    const api = await office.open("/organisations", { serverWithoutAdditions: true });
    office.allowConsole(/status of 404/);
    const row = rowOf(page, "695.mycountrymobile.com");
    await expect(row).toBeVisible();

    await row.getByRole("button").last().click();
    await page.getByText("Stripe settings (test / live)", { exact: true }).click();

    await expect(page.getByTestId("stripe-needs-update")).toBeVisible();
    await expect(page.getByPlaceholder("Enter Stripe Publish Key")).toBeVisible();
    await page.getByPlaceholder("Enter Stripe Publish Key").fill("pk_test_e2e");
    await page.getByPlaceholder("Enter Stripe Secret Key").fill("sk_test_e2e");
    await page.getByPlaceholder("Enter Stripe Webhook Secret").fill("whsec_e2e");
    await page.getByRole("button", { name: "Save" }).click();

    await expect.poll(() => api.count("admin/organisation/add-stripe-details")).toBe(1);
    expect(api.lastBody("admin/organisation/add-stripe-details")).toMatchObject({
      uuid: "e2e-org-with-stripe",
      stripe_publish_key: "pk_test_e2e",
      stripe_secret_key: "sk_test_e2e",
      stripe_webhook_secret: "whsec_e2e",
    });
    await expect(page.getByText("Stripe details saved successfully")).toBeVisible();
    expect(api.unmocked).toEqual([]);
  });

  test("every site offers Stripe settings, and it opens on that site", async ({ page, office }) => {
    const api = await office.open("/organisations");
    const row = rowOf(page, "new.example.test");
    await expect(row).toBeVisible();

    await row.getByRole("button").last().click();
    await page.getByText("Stripe settings (test / live)", { exact: true }).click();
    await expect(page.getByTestId("stripe-settings")).toBeVisible();
    expect(api.lastBody("admin/stripe-modes/organisation")).toEqual({ uuid: "e2e-org-no-stripe" });
    expect(api.unmocked).toEqual([]);
  });
});
