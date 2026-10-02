import { PLAN } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { because, chooseAction, chooseRowAction, drawer, expect, inputUnder, pending, rowWith, selectUnder, test } from "./support/session";

/*
 * The plan form (Add plan / Update plan) as it is today, and the one defect
 * of it that this file pins as a pending test: a plan on the Support ladder
 * (`product_line` CX) opens as "Business phone" and is saved as one, because
 * CX is missing from the form's options. docs/BACK-OFFICE-PLANS.md, "And
 * several things the screens do are wrong".
 *
 * The form's new fields (included minutes, texts, MMS, sold by sales only,
 * the plan's add-ons) are in 11-plan-form-what-it-must-do.spec.ts.
 */

const table = (page: import("@playwright/test").Page) => page.getByRole("main").locator("table").first();

const openEdit = async (page: import("@playwright/test").Page, planName: string) => {
  await expect(table(page).locator("tbody tr")).toHaveCount(9);
  await chooseRowAction(rowWith(table(page), planName), "Edit");
  const form = drawer(page);
  await expect(form.getByRole("button", { name: "Update plan" })).toBeVisible();
  /* The form fills in once the five rate-card lists have answered. */
  await expect(inputUnder(form, "Plan name")).toHaveValue(planName);
  return form;
};

test.describe("Plan form (today)", () => {
  test("Add opens an empty form; saving it empty says what is wrong and posts nothing", async ({ page, office }) => {
    const api = await office.open("/plans");
    await page.getByRole("main").getByRole("button", { name: "Add", exact: true }).click();
    const form = drawer(page);
    await expect(form.getByRole("heading", { name: "Add Plan" })).toBeVisible();
    for (const section of ["Product and tier", "Basics", "Pricing page", "Seats and numbers", "Storage", "Rate cards", "Plan includes", "Countries", "Features"]) {
      await expect(form.getByRole("heading", { name: section, exact: true })).toBeVisible();
    }
    /* The rate-card selects are fed by five list requests. */
    await expect.poll(() => api.count("admin/rate/list")).toBe(5);

    await form.getByRole("button", { name: "Save plan" }).click();
    await expect(form.getByRole("alert").first()).toContainText(/fields? needs? attention|fields need attention/);
    await expect(form.getByText(/to fix before this can be saved/)).toBeVisible();
    expect(api.count("admin/plan/create")).toBe(0);
  });

  test("Edit opens a plan with its own values", async ({ page, office }) => {
    await office.open("/plans");
    const form = await openEdit(page, "Business Starter");
    await expect(selectUnder(form, "Product")).toContainText("Business phone");
    await expect(inputUnder(form, "Tier name")).toHaveValue("Starter");
    await expect(inputUnder(form, "Licences")).toHaveValue("25");
    await expect(inputUnder(form, "Numbers included")).toHaveValue("1");
    await expect(inputUnder(form, "Storage included (GB)")).toHaveValue("10");
    await expect(selectUnder(form, "SMS")).toContainText("North America texts 2026");
    await expect(form.getByText("Fax on")).toBeVisible();
  });

  test("an unchanged plan saves as it was loaded", async ({ page, office }) => {
    const api = await office.open("/plans");
    const form = await openEdit(page, "Business Starter");
    await form.getByRole("button", { name: "Update plan" }).click();

    await expect.poll(() => api.count("admin/plan/create")).toBe(1);
    const sent = api.lastBody("admin/plan/create")!;
    expect(sent).toMatchObject({
      uuid: PLAN.BIZ_STARTER,
      plan_name: "Business Starter",
      product_line: "BUSINESS",
      tier: "Starter",
      tier_rank: 1,
      billing_model: "PER_SEAT",
      licenses: 25,
      status: "A",
      show_on_pricing: 1,
      is_trial: 0,
      trial_period: 0,
      did_count: 1,
      outbound_ratecard_uuid: "rc-call-na",
      sms_rate_card_uuid: "rc-sms-na",
      mms_rate_card_uuid: "rc-mms-na",
      fax_rate_card_uuid: "rc-fax-na",
    });
    const monthly = (sent.cost as { type: string; original_price: number }[]).find((row) => row.type === "MONTHLY");
    expect(monthly?.original_price).toBe(17.35);
    const yearly = (sent.cost as { type: string; discount_price: number; discount_enabled: boolean }[]).find((row) => row.type === "YEARLY");
    expect(yearly).toMatchObject({ discount_price: 166.56, discount_enabled: true });
    /* The drawer closes and the list is read again. */
    await expect(drawer(page)).toHaveCount(0);
  });

  pending(
    "a Support plan keeps its product line when it is opened and saved",
    because("ffa400d5: CX is missing from the form's product options and its schema, so a Support plan opens as Business phone and Update plan posts product_line BUSINESS. Fixed in the plans work in progress (lib/planForm.ts)."),
    async ({ page, office }) => {
      /* Written to hold on today's list and on the one that replaces it. */
      const api = await office.open("/plans");
      await chooseAction(page, "Support Essentials", "Edit");
      const form = drawer(page);
      await expect(form.getByRole("button", { name: "Update plan" })).toBeVisible();
      await expect(form.locator('input[name="plan_name"]')).toHaveValue("Support Essentials");
      const product = form.locator("section#product").getByRole("button").first();
      await expect(product).toContainText("Support");
      await expect(product).not.toContainText("Business phone");
      await form.getByRole("button", { name: "Update plan" }).click();
      await expect.poll(() => api.count("admin/plan/create")).toBe(1);
      expect(api.lastBody("admin/plan/create")).toMatchObject({ uuid: PLAN.CX_ESSENTIALS, product_line: "CX" });
    },
  );

  test("with the form open the page never scrolls sideways, at any width", async ({ page, office }, testInfo) => {
    await office.open("/plans");
    const form = await openEdit(page, "Business Professional");
    await atEveryWidth(page, office, testInfo, "plan form", {
      clipped: "record",
      within: "#drawer-example.translate-x-0",
      check: async () => {
        /* Save and Cancel are what the form is for: they must be in the window. */
        await expect(form.getByRole("button", { name: "Update plan" })).toBeInViewport();
        await expect(form.getByRole("button", { name: "Cancel" })).toBeInViewport();
      },
    });
  });
});
