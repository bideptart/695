import { ADDON, PLAN } from "./support/api-mock";
import { atEveryWidth, outOfReach } from "./support/layout";
import { because, chooseFromMenu, drawer, expect, pending, test, type Office } from "./support/session";

/*
 * Add-ons - what the list and the form must do (docs/BACK-OFFICE-PLANS.md,
 * section B).
 *
 * The form's per-plan settings are the part with the most to lose: the server
 * REPLACES an add-on's whole set of per-plan settings with what it is sent, so
 * a form that sends less than it loaded deletes the difference. Every test of
 * the table therefore asserts the request body, not the screen.
 *
 * The fax add-on in the mock is stored with:
 *   Business Starter       Add-on, at the plan's own price of $5.60
 *   Business Professional  Included
 *   Business Partner       Not sold   (and Partner has no fax rate card)
 * and no setting on the other six plans.
 */

type Page = import("@playwright/test").Page;
type Loc = ReturnType<Page["locator"]>;

const NOT_MERGED = because("Not in ffa400d5. Section B of docs/BACK-OFFICE-PLANS.md; built in the plans work in progress, not merged yet.");

const STORED = [
  { plan_uuid: PLAN.BIZ_STARTER, state: "ADD_ON", override_price: 5.6 },
  { plan_uuid: PLAN.BIZ_PRO, state: "INCLUDED", override_price: null },
  { plan_uuid: PLAN.BIZ_PARTNER, state: "NOT_AVAILABLE", override_price: null },
];
type Setting = { plan_uuid: string; state: string; override_price: number | null };
const sorted = (settings: Setting[]) => settings.slice().sort((a, b) => a.plan_uuid.localeCompare(b.plan_uuid));
const sentSettings = (body: Record<string, unknown> | null) => sorted((body?.plan_overrides as Setting[]) || []);

const addonEntry = (page: Page, name: string) =>
  page
    .getByRole("main")
    .locator("tbody tr:visible, li:visible")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();

const openList = async (page: Page, office: Office, options = {}) => {
  const api = await office.open("/add-ons", options);
  await expect(addonEntry(page, "Paper-free fax")).toBeVisible();
  return api;
};

const openForm = async (page: Page, office: Office, name: string, options = {}) => {
  const api = await openList(page, office, options);
  await chooseFromMenu(page, addonEntry(page, name), "Edit");
  return { api, form: drawer(page) };
};

/** The row of one plan in the form's per-plan table. */
const planRow = (form: Loc, plan: string) => form.getByRole("listitem").filter({ hasText: plan }).first();
/** One of the three choices on a plan's row. */
const choice = (form: Loc, plan: string, name: "Add-on" | "Included" | "Not sold") => planRow(form, plan).getByRole("radio", { name, exact: true });
const ownPrice = (form: Loc, plan: string) => planRow(form, plan).getByRole("textbox", { name: /own price/i });
/** Make a choice the way a person does: by the word on the row. */
const choose = async (form: Loc, plan: string, name: "Add-on" | "Included" | "Not sold") => {
  await planRow(form, plan).scrollIntoViewIfNeeded();
  await planRow(form, plan).locator("label").filter({ hasText: new RegExp(`^${name}$`) }).first().click();
  await expect(choice(form, plan, name)).toBeChecked();
};
const saveButton = (form: Loc) => form.getByRole("button", { name: /^(Update|Save|Waiting)/ }).last();

const ALL_PLANS = [
  "Business Starter",
  "Business Professional",
  "Business Legacy 2024",
  "Business Partner",
  "Support Essentials",
  "Support Advanced",
  "Sell Essentials",
  "Sell Enterprise",
  "Contact Centre Classic",
];

test.describe("Add-ons list - what every add-on says", () => {
  pending("on how many plans it is included, sold at its own price and not sold", NOT_MERGED, async ({ page, office }) => {
    await openList(page, office);
    const fax = addonEntry(page, "Paper-free fax");
    await expect(fax).toContainText(/1 included/);
    await expect(fax).toContainText(/1 own price/);
    await expect(fax).toContainText(/1 not sold/);

    await expect(addonEntry(page, "Call notes")).toContainText(/2 included/);
    await expect(addonEntry(page, "Live wallboard")).toContainText(/1 not sold/);
  });

  pending("whether it is on sale, and why not", NOT_MERGED, async ({ page, office }) => {
    await openList(page, office);
    await expect(addonEntry(page, "Paper-free fax")).toContainText("On sale");
    const brand = addonEntry(page, "Texting brand registration");
    await expect(brand).not.toContainText("On sale");
    await expect(brand).toContainText("Registered on the Numbers page.");
    await expect(addonEntry(page, "Launch bundle 2024")).toContainText("Deactivated");
  });

  pending("warns when it can be bought and does nothing - and only then", NOT_MERGED, async ({ page, office }) => {
    await openList(page, office);
    await expect(addonEntry(page, "Live wallboard").getByRole("alert")).toContainText(/can be bought and does nothing/i);
    /* It does something, or it is not sold from the Add-ons page at all: no warning. */
    await expect(addonEntry(page, "Paper-free fax").getByRole("alert")).toHaveCount(0);
    await expect(addonEntry(page, "Call notes").getByRole("alert")).toHaveCount(0);
    await expect(addonEntry(page, "Texting brand registration").getByRole("alert")).toHaveCount(0);
    /* (A deactivated add-on that would do nothing cannot be bought today. Whether it
       is warned about before somebody activates it is the screen's to decide.) */
  });

  /* True of today's list as well, so it is not pending. */
  test("its price, and its one-off fee", async ({ page, office }) => {
    await openList(page, office);
    await expect(addonEntry(page, "Paper-free fax")).toContainText("$7.25");
    await expect(addonEntry(page, "International calling pool")).toContainText("$13.80");
    await expect(addonEntry(page, "International calling pool")).toContainText("$4.50");
  });

  pending("a server without the additions: nothing is claimed about what an add-on does", NOT_MERGED, async ({ page, office }) => {
    await openList(page, office, { serverWithoutAdditions: true });
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText(/does nothing/i);
    await expect(addonEntry(page, "Paper-free fax")).toContainText(/1 included/);
  });

  pending("deactivating says what it will do before it does it", NOT_MERGED, async ({ page, office }) => {
    const api = await openList(page, office);
    await chooseFromMenu(page, addonEntry(page, "Call notes"), "Deactivate");
    const notice = page.locator(".fixed.inset-0").filter({ hasText: /Deactivate "Call notes"\?/ }).last();
    await expect(notice).toBeVisible();
    /* What it does to the companies that hold it. */
    await expect(notice).toContainText(/hold|keep/i);
    expect(api.count("admin/addon/change-status")).toBe(0);
    await page.getByRole("button", { name: "Deactivate", exact: true }).click();
    await expect.poll(() => api.to("admin/addon/change-status").map((call) => call.path)).toEqual([`admin/addon/change-status/${ADDON.CALL_NOTES}/D`]);
  });
});

test.describe("Add-on form - the per-plan table", () => {
  pending("lists ALL plans, grouped by product line", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    for (const plan of ALL_PLANS) await expect(planRow(form, plan), plan).toBeVisible();

    const group = (label: string) => form.getByRole("region", { name: label, exact: true });
    await expect(group("Business phone").getByRole("listitem")).toHaveCount(4);
    await expect(group("Support").getByRole("listitem")).toHaveCount(2);
    await expect(group("Sell").getByRole("listitem")).toHaveCount(2);
    await expect(group("Contact centre").getByRole("listitem")).toHaveCount(1);
  });

  pending("each row carries the plan's own badges", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    await expect(planRow(form, "Business Starter")).toContainText("Active");
    await expect(planRow(form, "Business Starter")).toContainText("On the pricing page");
    await expect(planRow(form, "Business Legacy 2024")).toContainText("Deactivated");
    await expect(planRow(form, "Business Legacy 2024")).toContainText("Not shown");
    await expect(planRow(form, "Business Partner")).toContainText(/hidden/i);
  });

  pending("on the fax add-on a plan without a fax rate card is marked: cannot send fax", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    await expect(planRow(form, "Business Partner")).toContainText(/cannot send fax/i);
    await expect(planRow(form, "Business Starter")).not.toContainText(/cannot send fax/i);
  });

  pending("on another add-on that plan is not marked so", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Call notes");
    await expect(planRow(form, "Business Partner")).toBeVisible();
    await expect(planRow(form, "Business Partner")).not.toContainText(/cannot send fax/i);
  });

  pending("opens on what is stored: the three-way choice and the own price", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    await expect(choice(form, "Business Starter", "Add-on")).toBeChecked();
    await expect(ownPrice(form, "Business Starter")).toHaveValue(/^5\.60?$/);
    await expect(choice(form, "Business Professional", "Included")).toBeChecked();
    await expect(choice(form, "Business Partner", "Not sold")).toBeChecked();
    /* A plan with no setting is sold the add-on at its own price: Add-on, and no price of its own. */
    await expect(choice(form, "Sell Essentials", "Add-on")).toBeChecked();
    await expect(ownPrice(form, "Sell Essentials")).toHaveValue("");
  });

  pending("an unchanged table saves unchanged", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await expect(choice(form, "Business Partner", "Not sold")).toBeChecked();
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    const sent = api.lastBody("admin/addon/upsert")!;
    expect(sentSettings(sent)).toEqual(sorted(STORED));
    /* And the rest of the add-on goes back as it was loaded. */
    expect(sent).toMatchObject({ uuid: ADDON.FAX, addon_key: "fax", name: "Paper-free fax", per: "number", sort_order: 1, grants: { fax_included_pages: 0, fax_max_pages_per_fax: 40 } });
    expect(Number(sent.price)).toBe(7.25);
  });

  pending("a change to one plan is sent with every other setting as it was", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await choose(form, "Support Essentials", "Included");
    await ownPrice(form, "Sell Essentials").fill("6.10");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(sentSettings(api.lastBody("admin/addon/upsert"))).toEqual(
      sorted([
        ...STORED,
        { plan_uuid: PLAN.CX_ESSENTIALS, state: "INCLUDED", override_price: null },
        { plan_uuid: PLAN.SELL_ESSENTIALS, state: "ADD_ON", override_price: 6.1 },
      ]),
    );
  });

  pending("a deactivated plan can be given a setting too", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await choose(form, "Business Legacy 2024", "Not sold");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(sentSettings(api.lastBody("admin/addon/upsert"))).toEqual(sorted([...STORED, { plan_uuid: PLAN.BIZ_LEGACY, state: "NOT_AVAILABLE", override_price: null }]));
  });

  pending("a whole product line can be set at once", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Call notes");
    const sell = form.getByRole("region", { name: "Sell", exact: true });
    await sell.getByRole("combobox").first().selectOption({ label: "Not sold" });
    await expect(choice(form, "Sell Essentials", "Not sold")).toBeChecked();
    await expect(choice(form, "Sell Enterprise", "Not sold")).toBeChecked();
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(sentSettings(api.lastBody("admin/addon/upsert"))).toEqual(
      sorted([
        { plan_uuid: PLAN.CX_ESSENTIALS, state: "INCLUDED", override_price: null },
        { plan_uuid: PLAN.SELL_ESSENTIALS, state: "NOT_AVAILABLE", override_price: null },
        { plan_uuid: PLAN.SELL_ENTERPRISE, state: "NOT_AVAILABLE", override_price: null },
      ]),
    );
  });

  pending("the whole table can be set at once", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "International calling pool");
    await form.getByRole("combobox", { name: /every plan/i }).selectOption({ label: "Included" });
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    const sent = sentSettings(api.lastBody("admin/addon/upsert"));
    expect(sent).toHaveLength(9);
    expect(sent.every((setting) => setting.state === "INCLUDED" && setting.override_price === null)).toBe(true);
  });

  pending("an own price that is not a price stops the save and says so", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await ownPrice(form, "Sell Essentials").fill("six");
    await saveButton(form).click();
    await expect(planRow(form, "Sell Essentials").getByRole("alert")).toBeVisible();
    await page.waitForTimeout(300);
    expect(api.count("admin/addon/upsert")).toBe(0);
  });
});

test.describe("Add-on form - it cannot be saved before everything has loaded", () => {
  pending("while the plan list is loading: Save is not offered and nothing is sent", NOT_MERGED, async ({ page, office }) => {
    const api = await office.open("/add-ons", { slow: { "admin/addon/list": 0 }, slowPlans: 3500 });
    await expect(addonEntry(page, "Paper-free fax")).toBeVisible();
    await chooseFromMenu(page, addonEntry(page, "Paper-free fax"), "Edit");
    const form = drawer(page);
    const save = saveButton(form);
    await expect(save).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(form).toContainText(/plan/i);
    /* Not by pressing a button that is switched off, and not by submitting the form past it. */
    await form.locator("form").evaluate((el) => (el as HTMLFormElement).requestSubmit());
    await page.waitForTimeout(300);
    expect(api.count("admin/addon/upsert")).toBe(0);

    /* The plans arrive: Save is offered, and the untouched form sends what was stored. */
    await expect(save).toBeEnabled({ timeout: 10_000 });
    await save.click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(sentSettings(api.lastBody("admin/addon/upsert"))).toEqual(sorted(STORED));
  });

  pending("while the add-on's own stored settings are loading: the same", NOT_MERGED, async ({ page, office }) => {
    const api = await openList(page, office);
    /* The form reads the add-on's settings again when it opens; hold that answer. */
    await page.unrouteAll({ behavior: "ignoreErrors" });
    const { mockApi } = await import("./support/api-mock");
    const held = await mockApi(page, { slow: { "admin/addon/list": 3500 } });
    await chooseFromMenu(page, addonEntry(page, "Paper-free fax"), "Edit");
    const form = drawer(page);
    await page.waitForTimeout(600);
    const save = saveButton(form);
    if (await save.count()) {
      await expect(save).toBeDisabled();
      await form.locator("form").evaluate((el) => (el as HTMLFormElement).requestSubmit());
    }
    await page.waitForTimeout(300);
    expect(held.count("admin/addon/upsert") + api.count("admin/addon/upsert")).toBe(0);
    await expect(saveButton(form)).toBeEnabled({ timeout: 10_000 });
    await saveButton(form).click();
    await expect.poll(() => held.count("admin/addon/upsert")).toBe(1);
    expect(sentSettings(held.lastBody("admin/addon/upsert"))).toEqual(sorted(STORED));
    expect(held.unmocked).toEqual([]);
  });

  pending("when the plan list fails: it says so, offers to try again, and still cannot be saved", NOT_MERGED, async ({ page, office }) => {
    office.allowConsole(/status of 500/);
    const api = await office.open("/add-ons", { fails: ["admin/plan/list"] });
    await expect(addonEntry(page, "Paper-free fax")).toBeVisible();
    await chooseFromMenu(page, addonEntry(page, "Paper-free fax"), "Edit");
    const form = drawer(page);
    await expect(form.getByRole("alert").filter({ hasText: /plans/i }).first()).toBeVisible();
    await expect(saveButton(form)).toBeDisabled();
    expect(api.count("admin/addon/upsert")).toBe(0);
  });
});

test.describe("Add-on form - grants", () => {
  const figure = (form: Loc, label: RegExp) => form.getByRole("group", { name: label });

  pending("the fax figures are named fields, opened on what is stored", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    const included = figure(form, /pages included/i);
    const most = figure(form, /most pages in one fax/i);
    /* Stored as 0: it is set, to 0 - that is not the same as not set. */
    await expect(included.getByRole("radio", { name: /set to/i })).toBeChecked();
    await expect(included.getByRole("textbox")).toHaveValue("0");
    await expect(most.getByRole("textbox")).toHaveValue("40");
  });

  pending("Not set is a choice of its own, and is sent as no figure - not as 0", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await figure(form, /pages included/i).getByRole("radio", { name: /not set/i }).check();
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    const grants = api.lastBody("admin/addon/upsert")!.grants as Record<string, unknown>;
    expect(grants).toEqual({ fax_max_pages_per_fax: 40 });
    expect("fax_included_pages" in grants).toBe(false);
    /* The per-plan settings were not touched by it. */
    expect(sentSettings(api.lastBody("admin/addon/upsert"))).toEqual(sorted(STORED));
  });

  pending("a figure typed into a named field is what is sent", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await figure(form, /pages included/i).getByRole("textbox").fill("75");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(api.lastBody("admin/addon/upsert")!.grants).toEqual({ fax_included_pages: 75, fax_max_pages_per_fax: 40 });
  });

  pending("an add-on with no figures sends none", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Call notes");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(api.lastBody("admin/addon/upsert")!.grants).toBeNull();
  });

  pending("the raw JSON is kept under Advanced, and says what is wrong with it", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "International calling pool");
    const advanced = form.getByRole("region", { name: "Advanced" });
    const raw = advanced.getByRole("textbox", { name: /json/i });
    await expect(raw).toHaveValue(/"intl_pool_minutes":\s*2000/);
    await raw.fill('{"intl_pool_minutes": 2000,}');
    await expect(advanced.getByRole("alert")).toContainText(/not valid JSON/i);
    await saveButton(form).click();
    await page.waitForTimeout(300);
    expect(api.count("admin/addon/upsert")).toBe(0);

    await raw.fill('{"intl_pool_minutes": "many"}');
    await expect(advanced.getByRole("alert")).toContainText(/must be a number/i);

    await raw.fill('{"intl_pool_minutes": 2500}');
    await expect(advanced.getByRole("alert")).toHaveCount(0);
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(api.lastBody("admin/addon/upsert")!.grants).toEqual({ intl_pool_minutes: 2500 });
  });
});

test.describe("Add-on form - its place in the list", () => {
  pending("the position can be set, and is sent", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Call notes");
    const position = form.getByRole("textbox", { name: /position/i });
    await expect(position).toHaveValue("2");
    await position.fill("7");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(api.lastBody("admin/addon/upsert")).toMatchObject({ uuid: ADDON.CALL_NOTES, sort_order: 7 });
  });
});

test.describe("Add-ons - at every width", () => {
  pending("the list: the page never scrolls sideways and nothing is cut off", NOT_MERGED, async ({ page, office }, testInfo) => {
    await openList(page, office);
    await atEveryWidth(page, office, testInfo, "add-ons list (new)", {
      clipped: "assert",
      check: async () => {
        await expect(addonEntry(page, "Live wallboard")).toContainText(/does nothing/i);
      },
    });
  });

  pending("the form with its per-plan table: the same, and Save stays in the window", NOT_MERGED, async ({ page, office }, testInfo) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    await expect(planRow(form, "Business Partner")).toBeVisible();
    await atEveryWidth(page, office, testInfo, "add-on form (new)", {
      clipped: "assert",
      within: "#drawer-example.translate-x-0",
      check: async () => {
        await expect(saveButton(form)).toBeInViewport();
        await expect(choice(form, "Business Starter", "Add-on")).toBeChecked();
      },
    });
  });

  pending("on a small laptop (1100 wide, the navigation showing) the form is not under the navigation", NOT_MERGED, async ({ page, office }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    const { form } = await openForm(page, office, "Paper-free fax");
    await expect(planRow(form, "Business Partner")).toBeVisible();
    await expect(saveButton(form)).toBeInViewport();
    expect(await outOfReach(page, "#drawer-example.translate-x-0")).toEqual([]);
  });
});
