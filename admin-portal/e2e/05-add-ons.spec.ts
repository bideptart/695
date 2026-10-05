import { ADDON, PLAN } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { chooseFromMenu, drawer, expect, saysAnywhere, test, type Office } from "./support/session";
import { answer as answerOnce, followLink, pressLogo, refuseAll, signOut, stillSignedIn } from "./support/leaving";

/*
 * Add-ons (docs/BACK-OFFICE-PLANS.md, section B): the list, and the form.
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
 * and no setting on the other six plans. The server answers an add-on's price
 * as a string ("7.2500") and a stored own price likewise ("5.6000").
 *
 * The same settings are also set from the plan's side (04) and in the grid (06).
 */

type Page = import("@playwright/test").Page;
type Loc = ReturnType<Page["locator"]>;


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
  test("on how many plans it is included, sold at its own price and not sold", async ({ page, office }) => {
    await openList(page, office);
    const fax = addonEntry(page, "Paper-free fax");
    await expect(fax).toContainText(/1 included/);
    await expect(fax).toContainText(/1 own price/);
    await expect(fax).toContainText(/1 not sold/);

    await expect(addonEntry(page, "Call notes")).toContainText(/2 included/);
    await expect(addonEntry(page, "Live wallboard")).toContainText(/1 not sold/);
  });

  test("whether it is on sale, and why not", async ({ page, office }) => {
    await openList(page, office);
    await expect(addonEntry(page, "Paper-free fax")).toContainText("On sale");
    const brand = addonEntry(page, "Texting brand registration");
    await expect(brand).not.toContainText("On sale");
    await expect(brand).toContainText("Not sold here");
    /* Why not is the badge's tooltip on the compact row (a39c2a7d); it was printed under the badge. */
    expect(await saysAnywhere(brand)).toContain("Registered on the Numbers page.");
    await expect(addonEntry(page, "Launch bundle 2024")).toContainText("Deactivated");
  });

  test("warns when it can be bought and does nothing - and only then", async ({ page, office }) => {
    await openList(page, office);
    await expect(addonEntry(page, "Live wallboard").getByRole("alert")).toContainText(/can be bought and does nothing/i);
    /* It does something, or it is not sold from the Add-ons page at all: no warning. */
    await expect(addonEntry(page, "Paper-free fax").getByRole("alert")).toHaveCount(0);
    await expect(addonEntry(page, "Call notes").getByRole("alert")).toHaveCount(0);
    await expect(addonEntry(page, "Texting brand registration").getByRole("alert")).toHaveCount(0);
    /* (A deactivated add-on that would do nothing cannot be bought today. Whether it
       is warned about before somebody activates it is the screen's to decide.) */
  });

  test("its price, and its one-off fee", async ({ page, office }) => {
    await openList(page, office);
    await expect(addonEntry(page, "Paper-free fax")).toContainText("$7.25");
    await expect(addonEntry(page, "International calling pool")).toContainText("$13.80");
    await expect(addonEntry(page, "International calling pool")).toContainText("$4.50");
  });

  test("a server without the additions: nothing is claimed about what an add-on does", async ({ page, office }) => {
    await openList(page, office, { serverWithoutAdditions: true });
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText(/does nothing/i);
    await expect(addonEntry(page, "Paper-free fax")).toContainText(/1 included/);
  });

  test("deactivating says what it will do before it does it", async ({ page, office }) => {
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
  test("lists ALL plans, grouped by product line", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    for (const plan of ALL_PLANS) await expect(planRow(form, plan), plan).toBeVisible();

    const group = (label: string) => form.getByRole("region", { name: label, exact: true });
    await expect(group("Business phone").getByRole("listitem")).toHaveCount(4);
    await expect(group("Support").getByRole("listitem")).toHaveCount(2);
    await expect(group("Sell").getByRole("listitem")).toHaveCount(2);
    await expect(group("Contact centre").getByRole("listitem")).toHaveCount(1);
  });

  test("each row carries the plan's own badges", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    await expect(planRow(form, "Business Starter")).toContainText("Active");
    await expect(planRow(form, "Business Starter")).toContainText("On the pricing page");
    await expect(planRow(form, "Business Legacy 2024")).toContainText("Deactivated");
    await expect(planRow(form, "Business Legacy 2024")).toContainText("Not shown");
    await expect(planRow(form, "Business Partner")).toContainText(/hidden/i);
  });

  test("on the fax add-on a plan without a fax rate card is marked: cannot send fax", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    await expect(planRow(form, "Business Partner")).toContainText(/cannot send fax/i);
    await expect(planRow(form, "Business Starter")).not.toContainText(/cannot send fax/i);
  });

  test("on another add-on that plan is not marked so", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Call notes");
    await expect(planRow(form, "Business Partner")).toBeVisible();
    await expect(planRow(form, "Business Partner")).not.toContainText(/cannot send fax/i);
  });

  test("opens on what is stored: the three-way choice and the own price", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    await expect(choice(form, "Business Starter", "Add-on")).toBeChecked();
    await expect(ownPrice(form, "Business Starter")).toHaveValue(/^5\.60?$/);
    await expect(choice(form, "Business Professional", "Included")).toBeChecked();
    await expect(choice(form, "Business Partner", "Not sold")).toBeChecked();
    /* A plan with no setting is sold the add-on at its own price: Add-on, and no price of its own. */
    await expect(choice(form, "Sell Essentials", "Add-on")).toBeChecked();
    await expect(ownPrice(form, "Sell Essentials")).toHaveValue("");
  });

  test("an unchanged table saves unchanged", async ({ page, office }) => {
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

  test("a change to one plan is sent with every other setting as it was", async ({ page, office }) => {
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

  test("a deactivated plan can be given a setting too", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await choose(form, "Business Legacy 2024", "Not sold");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(sentSettings(api.lastBody("admin/addon/upsert"))).toEqual(sorted([...STORED, { plan_uuid: PLAN.BIZ_LEGACY, state: "NOT_AVAILABLE", override_price: null }]));
  });

  test("a whole product line can be set at once", async ({ page, office }) => {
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

  test("the whole table can be set at once", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "International calling pool");
    await form.getByRole("combobox", { name: /every plan/i }).selectOption({ label: "Included" });
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    const sent = sentSettings(api.lastBody("admin/addon/upsert"));
    expect(sent).toHaveLength(9);
    expect(sent.every((setting) => setting.state === "INCLUDED" && setting.override_price === null)).toBe(true);
  });

  test("an own price that is not a price stops the save and says so", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await ownPrice(form, "Sell Essentials").fill("six");
    await saveButton(form).click();
    await expect(planRow(form, "Sell Essentials").getByRole("alert")).toBeVisible();
    await page.waitForTimeout(300);
    expect(api.count("admin/addon/upsert")).toBe(0);
  });
});

test.describe("Add-on form - it cannot be saved before everything has loaded", () => {
  test("while the plan list is loading: Save is not offered and nothing is sent", async ({ page, office }) => {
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

  test("while the add-on's own stored settings are loading: the same", async ({ page, office }) => {
    const api = await openList(page, office);
    /* The form reads the add-on's settings again when it opens; hold that answer. */
    const held = await office.remock({ slow: { "admin/addon/list": 3500 } });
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
  });

  test("when the plan list fails: it says so, offers to try again, and still cannot be saved", async ({ page, office }) => {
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

test.describe("Add-on form - leaving with a change unsaved asks first", () => {
  /* New with a39c2a7d: the form asks on every way out of it, and saving does not ask. */
  const answer = (page: Page, accept: boolean) => {
    const asked: string[] = [];
    page.once("dialog", (dialog) => {
      asked.push(dialog.message());
      void (accept ? dialog.accept() : dialog.dismiss());
    });
    return asked;
  };
  const changeOne = async (page: Page, office: Office) => {
    const opened = await openForm(page, office, "Paper-free fax");
    await choose(opened.form, "Sell Essentials", "Included");
    return opened;
  };

  test("Cancel asks; No keeps the form and the change", async ({ page, office }) => {
    const { api, form } = await changeOne(page, office);
    const asked = answer(page, false);
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toMatch(/not saved.*per-plan settings/i);
    await expect(choice(form, "Sell Essentials", "Included")).toBeChecked();
    expect(api.count("admin/addon/upsert")).toBe(0);
  });

  test("a navigation link followed by the keyboard asks; No stays, Yes leaves and sends nothing", async ({ page, office }) => {
    const { api, form } = await changeOne(page, office);
    const link = page.locator("aside").getByRole("link", { name: "Companies", exact: true });
    let asked = answer(page, false);
    await link.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => asked.length).toBe(1);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/add-ons$/);
    await expect(choice(form, "Sell Essentials", "Included")).toBeChecked();

    asked = answer(page, true);
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/companies$/);
    expect(asked).toHaveLength(1);
    await expect(drawer(page)).toHaveCount(0);
    expect(api.count("admin/addon/upsert")).toBe(0);
  });

  test("an unchanged form closes without asking, and saving does not ask", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await expect(planRow(form, "Business Partner")).toBeVisible();
    let asked = 0;
    page.on("dialog", (dialog) => {
      asked += 1;
      void dialog.dismiss();
    });
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toBe(0);

    await chooseFromMenu(page, addonEntry(page, "Paper-free fax"), "Edit");
    await choose(drawer(page), "Sell Essentials", "Included");
    await saveButton(drawer(page)).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toBe(0);
  });
});

test.describe("Add-on form - its own fields are guarded as its per-plan table is", () => {
  /* The name, the price, the fee and what the add-on grants: a change to any
     of them asks on every way out, as a changed per-plan setting does. */
  const nameBox = (form: Loc) => form.getByLabel("Name").first();
  const changeName = async (page: Page, office: Office) => {
    const opened = await openForm(page, office, "Paper-free fax");
    await expect(planRow(opened.form, "Business Partner")).toBeVisible();
    await nameBox(opened.form).fill("Paper-free fax line");
    return opened;
  };
  const QUESTION = /Changes to this add-on are not saved \(its details\)/;

  test("a navigation link followed by the keyboard asks; No keeps the form and what was typed", async ({ page, office }) => {
    const { api, form } = await changeName(page, office);
    const asked = answerOnce(page, false);
    await followLink(page, "Companies");
    await expect.poll(() => asked.length, "the browser was asked before leaving").toBe(1);
    expect(asked[0]).toMatch(QUESTION);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/add-ons$/);
    await expect(nameBox(form)).toHaveValue("Paper-free fax line");
    expect(api.count("admin/addon/upsert")).toBe(0);
  });

  test("a navigation link followed by the keyboard asks; Yes leaves, closes the form and sends nothing", async ({ page, office }) => {
    const { api } = await changeName(page, office);
    const asked = answerOnce(page, true);
    await followLink(page, "Companies");
    await expect(page).toHaveURL(/\/companies$/);
    expect(asked).toHaveLength(1);
    await expect(drawer(page)).toHaveCount(0);
    expect(api.count("admin/addon/upsert")).toBe(0);
  });

  test("the browser's Back button asks; No keeps the screen, the form and what was typed", async ({ page, office }) => {
    await office.open("/companies");
    await page.locator("aside").getByRole("link", { name: "Add-ons", exact: true }).click();
    await expect(addonEntry(page, "Paper-free fax")).toBeVisible();
    await chooseFromMenu(page, addonEntry(page, "Paper-free fax"), "Edit");
    const form = drawer(page);
    await expect(planRow(form, "Business Partner")).toBeVisible();
    await nameBox(form).fill("Paper-free fax line");
    const asked = answerOnce(page, false);
    await page.goBack();
    await expect.poll(() => asked.length, "the browser was asked before leaving").toBe(1);
    expect(asked[0]).toMatch(QUESTION);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/add-ons$/);
    await expect(nameBox(form)).toHaveValue("Paper-free fax line");
  });

  test("sign-out and the logo ask; No signs nobody out and keeps the form", async ({ page, office }) => {
    const { form } = await changeName(page, office);
    const asked = refuseAll(page);
    await signOut(page);
    await expect.poll(() => asked.length, "the browser was asked before signing out").toBe(1);
    await page.keyboard.press("Escape");
    await pressLogo(page);
    await expect.poll(() => asked.length, "the browser was asked before leaving by the logo").toBe(2);
    expect(asked.every((question) => QUESTION.test(question))).toBe(true);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/add-ons$/);
    expect(await stillSignedIn(page)).toBe(true);
    await expect(nameBox(form)).toHaveValue("Paper-free fax line");
  });

  test("the drawer's own close button asks; No keeps the form", async ({ page, office }) => {
    const { form } = await changeName(page, office);
    const asked = answerOnce(page, false);
    await form.locator("xpath=./button").first().click();
    await expect.poll(() => asked.length).toBe(1);
    await expect(nameBox(form)).toHaveValue("Paper-free fax line");
  });

  test("a changed price and a changed grant are changes too, and each is named in the question", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    await expect(planRow(form, "Business Partner")).toBeVisible();
    const asked = refuseAll(page);
    await form.getByLabel(/^Price, per month/).fill("8");
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toMatch(/its details/);
    await form.getByLabel(/^Price, per month/).fill("7.25");
    await form.getByRole("group", { name: /pages included/i }).getByRole("radio", { name: /not set/i }).check();
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => asked.length).toBe(2);
    expect(asked[1]).toMatch(/what it grants/);
    expect(asked[1]).not.toMatch(/its details/);
  });

  test("a name typed and put back as it was asks nothing", async ({ page, office }) => {
    const { form } = await changeName(page, office);
    await nameBox(form).fill("Paper-free fax");
    const asked = refuseAll(page);
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toEqual([]);
  });

  test("saving a changed name does not ask, and nothing is asked afterwards", async ({ page, office }) => {
    const { api, form } = await changeName(page, office);
    const asked = refuseAll(page);
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(api.lastBody("admin/addon/upsert")).toMatchObject({ name: "Paper-free fax line" });
    await expect(drawer(page)).toHaveCount(0);
    await followLink(page, "Companies");
    await expect(page).toHaveURL(/\/companies$/);
    expect(asked).toEqual([]);
  });
});

test.describe("Add-on form - grants", () => {
  const figure = (form: Loc, label: RegExp) => form.getByRole("group", { name: label });

  test("the fax figures are named fields, opened on what is stored", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Paper-free fax");
    const included = figure(form, /pages included/i);
    const most = figure(form, /most pages in one fax/i);
    /* Stored as 0: it is set, to 0 - that is not the same as not set. */
    await expect(included.getByRole("radio", { name: /set to/i })).toBeChecked();
    await expect(included.getByRole("textbox")).toHaveValue("0");
    await expect(most.getByRole("textbox")).toHaveValue("40");
  });

  test("Not set is a choice of its own, and is sent as no figure - not as 0", async ({ page, office }) => {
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

  test("a figure typed into a named field is what is sent", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await figure(form, /pages included/i).getByRole("textbox").fill("75");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(api.lastBody("admin/addon/upsert")!.grants).toEqual({ fax_included_pages: 75, fax_max_pages_per_fax: 40 });
  });

  test("an add-on with no figures sends none", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Call notes");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(api.lastBody("admin/addon/upsert")!.grants).toBeNull();
  });

  test("the raw JSON is kept under Advanced, and says what is wrong with it", async ({ page, office }) => {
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
  test("the position can be set, and is sent", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Call notes");
    const position = form.getByRole("textbox", { name: /position/i });
    await expect(position).toHaveValue("2");
    await position.fill("7");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(api.lastBody("admin/addon/upsert")).toMatchObject({ uuid: ADDON.CALL_NOTES, sort_order: 7 });
  });
});

test.describe("Add-on form - a new add-on", () => {
  test("starts empty, checks what is typed, and posts exactly that", async ({ page, office }) => {
    const api = await openList(page, office);
    await page.getByRole("main").getByRole("button", { name: "Add add-on" }).click();
    const form = drawer(page);
    await expect(form.getByLabel("Key", { exact: true })).toHaveValue("");
    /* No price is put into the box for anybody. */
    await expect(form.getByLabel(/^Price/)).toHaveValue("");
    await expect(saveButton(form)).toBeEnabled();
    await saveButton(form).click();
    await expect(form.getByText("Key is required.")).toBeVisible();
    await expect(form.getByText("Name is required.")).toBeVisible();
    await expect(form.getByText(/Price is required/)).toBeVisible();
    expect(api.count("admin/addon/upsert")).toBe(0);

    await form.getByLabel("Key", { exact: true }).fill("desk-phones");
    await form.getByLabel("Name", { exact: true }).fill("Desk phone rental");
    await form.getByLabel(/^Price/).fill("6.45");
    await form.getByLabel("Charged").selectOption("device");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    const sent = api.lastBody("admin/addon/upsert")!;
    expect(sent).toMatchObject({ addon_key: "desk-phones", name: "Desk phone rental", price: 6.45, per: "device", purchasable: true, status: "A", plan_overrides: [], grants: null });
    expect(sent).not.toHaveProperty("uuid");
  });
});

test.describe("Add-on form - figures as the server sends them", () => {
  test("a price that arrives as \"7.2500\" is shown as 7.25 and goes back as the number 7.25", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Paper-free fax");
    await expect(form.getByLabel(/^Price/)).toHaveValue(/^7\.25(00)?$/);
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    const sent = api.lastBody("admin/addon/upsert")!;
    expect(sent.price).toBe(7.25);
    expect(sent.purchasable).toBe(true);
    /* A stored own price of "5.6000" goes back as 5.6. */
    expect((sent.plan_overrides as Setting[]).find((entry) => entry.plan_uuid === PLAN.BIZ_STARTER)).toEqual({ plan_uuid: PLAN.BIZ_STARTER, state: "ADD_ON", override_price: 5.6 });
  });

  test("an add-on that is not sold here opens that way, with its sentence, and goes back so", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Texting brand registration");
    await expect(form.getByRole("radio", { name: /sold somewhere else/ })).toBeChecked();
    await expect(form.getByLabel(/sentence shown/i)).toHaveValue("Registered on the Numbers page.");
    await saveButton(form).click();
    await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
    expect(api.lastBody("admin/addon/upsert")).toMatchObject({ uuid: ADDON.COMPLIANCE, purchasable: false, reason: "Registered on the Numbers page." });
  });
});

test.describe("Add-ons - at every width", () => {
  test("the list: the page never scrolls sideways and nothing is cut off", async ({ page, office }, testInfo) => {
    await openList(page, office);
    await atEveryWidth(page, office, testInfo, "add-ons list (new)", {
      clipped: "assert",
      check: async () => {
        await expect(addonEntry(page, "Live wallboard")).toContainText(/does nothing/i);
      },
    });
  });

  test("the form with its per-plan table: the same, and Save stays in the window", async ({ page, office }, testInfo) => {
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
});
