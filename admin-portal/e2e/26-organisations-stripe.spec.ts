import { expect, test } from "./support/session";

/*
 * Organisations: a site's Stripe keys are reached from the list's row menu.
 *
 * The Stripe form used to live only on /upsert-organisation-setting, which no
 * menu links to. The row menu on /organisations now opens the same drawer,
 * and its save goes to the same endpoint with the row's own uuid.
 */

const rowOf = (page, subDomain: string) => page.locator("tr", { hasText: subDomain });

test.describe("Organisations: Stripe details from the row menu", () => {
  test("a site with keys offers Update, and the drawer saves to that site", async ({ page, office }) => {
    const api = await office.open("/organisations");
    const row = rowOf(page, "695.mycountrymobile.com");
    await expect(row).toBeVisible();

    await row.getByRole("button").last().click();
    await page.getByText("Update Stripe Details", { exact: true }).click();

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

  test("a site with no keys offers Add", async ({ page, office }) => {
    const api = await office.open("/organisations");
    const row = rowOf(page, "new.example.test");
    await expect(row).toBeVisible();

    await row.getByRole("button").last().click();
    await expect(page.getByText("Add Stripe Details", { exact: true })).toBeVisible();
    await expect(page.getByText("Update Stripe Details", { exact: true })).toHaveCount(0);
    expect(api.unmocked).toEqual([]);
  });
});
