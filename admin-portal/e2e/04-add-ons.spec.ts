import { ADDON, PLAN } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { because, chooseAction, chooseRowAction, drawer, expect, inputUnder, pending, rowWith, test } from "./support/session";

/*
 * Add-ons - the list and the form as they are today (ffa400d5), and the two
 * defects of the form that docs/BACK-OFFICE-PLANS.md names, pinned as pending
 * tests for the CORRECT behaviour:
 *
 *   - saving an add-on before the plan list has loaded deletes every per-plan
 *     setting it had (the server replaces the whole set with what it is sent,
 *     and the form builds its rows from the plan list);
 *   - grants are a line of raw JSON, and a line that does not parse makes
 *     Save do nothing and say nothing.
 *
 * What the form is meant to become - a table of all plans, named grant
 * fields - is in 12-add-ons-what-they-must-do.spec.ts.
 */

type Page = import("@playwright/test").Page;
const table = (page: Page) => page.getByRole("main").locator("table").first();

const openEdit = async (page: Page, name: string) => {
  await expect(table(page).locator("tbody tr")).toHaveCount(6);
  await chooseRowAction(rowWith(table(page), name), "Edit");
  const form = drawer(page);
  await expect(inputUnder(form, "Name")).toHaveValue(name);
  return form;
};

const STORED_FAX_SETTINGS = [
  { plan_uuid: PLAN.BIZ_STARTER, state: "ADD_ON", override_price: 5.6 },
  { plan_uuid: PLAN.BIZ_PRO, state: "INCLUDED", override_price: null },
  { plan_uuid: PLAN.BIZ_PARTNER, state: "NOT_AVAILABLE", override_price: null },
];

test.describe("Add-ons list (today)", () => {
  test("lists every add-on with its key, price, unit, whether it is sold and its status", async ({ page, office }) => {
    await office.open("/add-ons");
    const fax = rowWith(table(page), "Paper-free fax");
    await expect(fax).toContainText("fax");
    await expect(fax).toContainText("$7.25");
    await expect(fax).toContainText("number");
    await expect(fax).toContainText("Yes");
    await expect(fax).toContainText("1 plan free · 1 plan blocked");
    await expect(fax).toContainText("Active");

    await expect(rowWith(table(page), "International calling pool")).toContainText("$13.80 + $4.50 set-up");
    await expect(rowWith(table(page), "International calling pool")).toContainText("Every plan, as an add-on");
    await expect(rowWith(table(page), "Texting brand registration")).toContainText("No - Registered on the Numbers page.");
    await expect(rowWith(table(page), "Launch bundle 2024")).toContainText("Inactive");
  });

  test("Deactivate and Activate change the add-on's status on the server", async ({ page, office }) => {
    const api = await office.open("/add-ons");
    await chooseRowAction(rowWith(table(page), "Live wallboard"), "Deactivate");
    await expect.poll(() => api.count("admin/addon/change-status")).toBe(1);
    expect(api.to("admin/addon/change-status")[0]).toMatchObject({ method: "PUT", path: `admin/addon/change-status/${ADDON.WALLBOARD}/D` });
    await expect(rowWith(table(page), "Live wallboard")).toContainText("Inactive");
  });

  test("Delete asks first, says the add-on is deactivated rather than removed, and then asks the server", async ({ page, office }) => {
    const api = await office.open("/add-ons");
    await chooseRowAction(rowWith(table(page), "Call notes"), "Delete");
    await expect(page.getByText(/Deactivate "Call notes"\? It stops appearing/)).toBeVisible();
    expect(api.count("admin/addon/delete")).toBe(0);
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect.poll(() => api.count("admin/addon/delete")).toBe(1);
    expect(api.to("admin/addon/delete")[0].path).toBe(`admin/addon/delete/${ADDON.CALL_NOTES}`);
  });

  test("no add-ons, and a server that fails, are both said", async ({ page, office }) => {
    await office.open("/add-ons", { empty: true });
    await expect(page.getByText("No Result Found!")).toBeVisible();

    office.allowConsole(/status of 500/);
    await office.open("/add-ons", { fails: true });
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Unable to load this data right now.");
  });

  test("at phone, tablet, laptop and wide widths the page never scrolls sideways", async ({ page, office }, testInfo) => {
    await office.open("/add-ons");
    await expect(table(page).locator("tbody tr")).toHaveCount(6);
    await atEveryWidth(page, office, testInfo, "add-ons list", { clipped: "record" });
  });
});

test.describe("Add-on form (today)", () => {
  test("Edit opens the add-on with its own values and its stored per-plan settings", async ({ page, office }) => {
    await office.open("/add-ons");
    const form = await openEdit(page, "Paper-free fax");
    await expect(inputUnder(form, "Key")).toHaveValue("fax");
    await expect(inputUnder(form, "Key")).toBeDisabled();
    await expect(inputUnder(form, "Price")).toHaveValue("7.25");
    /* The three plans it has a setting for, once the plan list has arrived. */
    await expect(form.getByText("Business phone · Starter · Business Starter")).toBeVisible();
    await expect(form.getByText("Business phone · Professional · Business Professional")).toBeVisible();
    await expect(form.getByText("Business phone · Partner · Business Partner")).toBeVisible();
    await expect(form.getByPlaceholder("Base price")).toHaveValue("5.6");
  });

  test("an unchanged add-on saves its per-plan settings as they were stored", async ({ page, office }) => {
    const api = await office.open("/add-ons");
    const form = await openEdit(page, "Paper-free fax");
    await expect(form.getByText("Business phone · Partner · Business Partner")).toBeVisible();
    await form.getByRole("button", { name: "Update", exact: true }).click();

    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    const sent = api.lastBody("admin/addon/upsert")!;
    expect(sent).toMatchObject({
      uuid: ADDON.FAX,
      addon_key: "fax",
      name: "Paper-free fax",
      price: 7.25,
      per: "number",
      purchasable: true,
      status: "A",
      sort_order: 1,
      grants: { fax_included_pages: 0, fax_max_pages_per_fax: 40 },
    });
    expect(sent.plan_overrides).toEqual(STORED_FAX_SETTINGS);
  });

  test("a new add-on: the key and name are checked, and what is typed is what is posted", async ({ page, office }) => {
    const api = await office.open("/add-ons");
    await page.getByRole("button", { name: "Add add-on" }).click();
    const form = drawer(page);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form.getByText("Key is required")).toBeVisible();
    await expect(form.getByText("Name is required")).toBeVisible();
    expect(api.count("admin/addon/upsert")).toBe(0);

    await inputUnder(form, "Key").fill("desk-phones");
    await inputUnder(form, "Name").fill("Desk phone rental");
    await inputUnder(form, "Price").fill("6.45");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(api.lastBody("admin/addon/upsert")).toMatchObject({ addon_key: "desk-phones", name: "Desk phone rental", price: 6.45, per: "seat", plan_overrides: [], grants: null });
    expect(api.lastBody("admin/addon/upsert")).not.toHaveProperty("uuid");
  });

  pending(
    "an add-on cannot be saved before the plan list has loaded, and its per-plan settings survive",
    because(
      "ffa400d5: the form builds its override rows from the plan list. Saved while that list is still loading it posts plan_overrides: [] and the server, which replaces the whole set, deletes all three stored settings.",
    ),
    async ({ page, office }) => {
      /* Written to hold on today's list and form and on the ones that replace them. */
      const api = await office.open("/add-ons", { slowPlans: 4000 });
      await chooseAction(page, "Paper-free fax", "Edit");
      const form = drawer(page);
      const save = form.getByRole("button", { name: /^(Update|Save|Waiting)/ }).last();
      await expect(save).toBeVisible();

      /* The plan list has been asked for and has not answered. */
      expect(api.count("admin/plan/list")).toBeGreaterThan(0);
      /* Either Save cannot be pressed, or pressing it sends nothing. */
      if (await save.isEnabled()) await save.click();
      await page.waitForTimeout(500);
      expect(api.count("admin/addon/upsert"), "posted while the plan list was still loading").toBe(0);

      /* Once the plans are in, the untouched form posts what was stored. */
      await expect(save).toBeEnabled({ timeout: 10_000 });
      await save.click();
      await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
      const sent = (api.lastBody("admin/addon/upsert")!.plan_overrides as typeof STORED_FAX_SETTINGS).slice().sort((a, b) => a.plan_uuid.localeCompare(b.plan_uuid));
      expect(sent).toEqual(STORED_FAX_SETTINGS.slice().sort((a, b) => a.plan_uuid.localeCompare(b.plan_uuid)));
    },
  );

  pending(
    "grants that are not valid JSON stop the save and say what is wrong",
    because("ffa400d5: onSubmit returns silently when JSON.parse throws - Update does nothing and no message is shown."),
    async ({ page, office }) => {
      const api = await office.open("/add-ons");
      await chooseAction(page, "International calling pool", "Edit");
      const form = drawer(page);
      /* Wherever the raw JSON lives: today a text input, later a box under Advanced. */
      const raw = form.locator('textarea, input[placeholder*="intl_pool_minutes"]').last();
      await expect(raw).toHaveValue(/intl_pool_minutes/);
      await raw.fill('{"intl_pool_minutes": 2000,}');
      const save = form.getByRole("button", { name: /^(Update|Save)/ }).last();
      if (await save.isEnabled()) await save.click();
      await expect(form.getByText(/not valid JSON|cannot be saved|must be/i).first()).toBeVisible();
      expect(api.count("admin/addon/upsert")).toBe(0);
    },
  );

  test("with the form open the page never scrolls sideways, at any width", async ({ page, office }, testInfo) => {
    await office.open("/add-ons");
    const form = await openEdit(page, "Paper-free fax");
    await expect(form.getByText("Business phone · Partner · Business Partner")).toBeVisible();
    await atEveryWidth(page, office, testInfo, "add-on form", {
      clipped: "record",
      within: "#drawer-example.translate-x-0",
      check: async () => {
        await expect(form.getByRole("button", { name: "Update", exact: true })).toBeInViewport();
      },
    });
  });
});
