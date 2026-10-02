import { ADDON, ADDONS, PLAN, inOrder, storedSettings, type Setting } from "./support/api-mock";
import type { MockOptions } from "./support/api-mock";
import { chooseFromMenu, drawer, expect, refusalOf, test, type Office } from "./support/session";

/*
 * The plan form's "This plan's add-ons": how THIS plan sells every add-on of
 * the catalogue - Add-on (at the add-on's own price, or the plan's own),
 * Included, or Not sold - set in place, from the plan's side.
 *
 * There is no server call for one plan's setting. A setting belongs to its
 * add-on and is saved with the add-on's own upsert, which REPLACES the
 * add-on's whole set of per-plan settings. So what is asserted here is the
 * request, not the screen:
 *   - one request per changed row, and none for a row nobody touched;
 *   - each carries the whole add-on as it is stored, with ONLY this plan's
 *     entry changed - every other plan's setting goes back as it was;
 *   - the plan's id goes in exactly as the plan list gave it (Business
 *     Professional and Support Essentials have ids that are not GUIDs);
 *   - a row the server refuses says the server's sentence and keeps its
 *     change, and the other rows are saved;
 *   - leaving with a change unsaved asks first.
 *
 * "Add-on" with no own price is not a setting at all - it is what a plan with
 * no row gets - so choosing it takes the plan's entry out.
 */

type Page = import("@playwright/test").Page;
type Form = ReturnType<typeof drawer>;
type Api = Awaited<ReturnType<Office["open"]>>;
type Choice = "Add-on" | "Included" | "Not sold";

const planEntry = (page: Page, name: string) =>
  page
    .getByRole("main")
    .locator("tbody tr:visible, li:visible")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();

const openForm = async (page: Page, office: Office, name: string, options: MockOptions = {}) => {
  const api = await office.open("/plans", options);
  await expect(planEntry(page, name)).toBeVisible();
  await chooseFromMenu(page, planEntry(page, name), "Edit");
  const form = drawer(page);
  await expect(form.locator('input[name="plan_name"]')).toHaveValue(name);
  return { api, form };
};

const section = (form: Form) => form.locator("section").filter({ has: form.page().getByRole("heading", { name: /add-ons/i }) }).first();
/* One add-on in the section, however it is laid out: a table row or a list item. */
const addon = (form: Form, name: string) => section(form).locator("tr, li").filter({ hasText: name }).first();
const loaded = async (form: Form) => expect(addon(form, "Paper-free fax").getByRole("radio").first()).toBeAttached();

/** Make a choice the way a person does: by the word on the row. */
const choose = async (form: Form, name: string, choice: Choice) => {
  await addon(form, name).scrollIntoViewIfNeeded();
  await addon(form, name).locator("label").filter({ hasText: new RegExp(`^${choice}$`) }).first().click();
  await expect(addon(form, name).getByRole("radio", { name: choice, exact: true })).toBeChecked();
};
const ownPrice = (form: Form, name: string) => addon(form, name).getByRole("textbox", { name: /own price/i });
const saveSettings = (form: Form) => section(form).getByRole("button", { name: /^Save \d+ add-on setting|^Save add-on settings|^Saving/ });

const upserts = (api: Api) => api.calls.filter((call) => call.path === "admin/addon/upsert");
const stored = (uuid: string) => ADDONS.find((row) => row.uuid === uuid)!;

/** A request that is "the whole add-on as stored, with this plan's entry changed". */
const expectWholeAddon = (body: Record<string, unknown> | null, uuid: string, plan: string, entry: Setting | null) => {
  const row = stored(uuid);
  expect(body, `the request for ${row.name}`).toMatchObject({
    uuid,
    addon_key: row.addon_key,
    name: row.name,
    price: Number(row.price),
    per: row.per,
    purchasable: Number(row.purchasable) === 1,
    status: row.status,
    sort_order: row.sort_order,
    grants: row.grants,
  });
  const others = storedSettings(uuid).filter((setting) => setting.plan_uuid !== plan);
  expect(inOrder(body!.plan_overrides as Setting[]), `the per-plan settings sent for ${row.name}`).toEqual(inOrder(entry ? [...others, entry] : others));
};

test.describe("This plan's add-ons - what the section says", () => {
  test("the state and price of each add-on on this plan", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    await loaded(form);
    /* Starter has its own price for fax; everything else is at the add-on's own. */
    await expect(addon(form, "Paper-free fax").getByRole("radio", { name: "Add-on", exact: true })).toBeChecked();
    await expect(addon(form, "Paper-free fax")).toContainText("$5.60");
    await expect(ownPrice(form, "Paper-free fax")).toHaveValue(/^5\.60?(00)?$/);
    await expect(addon(form, "Call notes")).toContainText("$11.00");
    await expect(addon(form, "International calling pool")).toContainText("$13.80");
    await expect(addon(form, "Texting brand registration")).toContainText(/not sold here/i);
    /* Every add-on of the catalogue is here, the deactivated one too, marked. */
    await expect(addon(form, "Launch bundle 2024")).toContainText(/deactivated/i);
    await expect(section(form).locator("li, tbody tr").filter({ has: page.getByRole("radiogroup") })).toHaveCount(ADDONS.length);
  });

  test("Included and Not sold where the plan is set so", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Sell Essentials");
    await loaded(form);
    await expect(addon(form, "Call notes").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
    await expect(addon(form, "Live wallboard").getByRole("radio", { name: "Not sold", exact: true })).toBeChecked();
    await expect(addon(form, "Paper-free fax").getByRole("radio", { name: "Add-on", exact: true })).toBeChecked();
  });

  test("a stored Add-on setting is told from no setting at all", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    await loaded(form);
    const fax = (await addon(form, "Paper-free fax").innerText()).replace(/\s+/g, " ");
    const notes = (await addon(form, "Call notes").innerText()).replace(/\s+/g, " ");
    expect(fax).toMatch(/set to add-on.*own price/i);
    expect(notes).toMatch(/no setting/i);
    expect(notes).not.toMatch(/set to add-on/i);
  });

  test("on a plan with no fax rate card the fax add-on is marked: cannot send fax", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Sell Essentials");
    await loaded(form);
    await expect(addon(form, "Paper-free fax")).not.toContainText(/cannot send fax/i);
    const second = await openForm(page, office, "Business Partner");
    await loaded(second.form);
    /* Partner is set to Not sold; set to anything else it says the plan cannot send one. */
    await choose(second.form, "Paper-free fax", "Included");
    await expect(addon(second.form, "Paper-free fax")).toContainText(/cannot send fax/i);
  });

  test("has a way to the Add-ons page", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    await loaded(form);
    await section(form).getByRole("button", { name: /add-ons page/i }).click();
    await expect(page).toHaveURL(/\/add-ons$/);
  });

  test("a new plan has nothing to set yet, and says so", async ({ page, office }) => {
    await office.open("/plans");
    await expect(planEntry(page, "Business Starter")).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Add plan", exact: true }).click();
    const form = drawer(page);
    await expect(section(form)).toContainText(/save the plan first/i);
    await expect(section(form).getByRole("radio")).toHaveCount(0);
  });

  test("a server without the additions: the section still reads the settings from the add-on list", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter", { serverWithoutAdditions: true });
    await loaded(form);
    await expect(ownPrice(form, "Paper-free fax")).toHaveValue(/^5\.60?(00)?$/);
  });
});

test.describe("This plan's add-ons - what is sent", () => {
  test("nothing changed: nothing can be saved, and saving the plan sends no add-on", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Starter");
    await loaded(form);
    await expect(saveSettings(form)).toBeDisabled();
    await form.getByRole("button", { name: "Update plan" }).click();
    await expect.poll(() => api.count("admin/plan/create")).toBe(1);
    const sent = api.lastBody("admin/plan/create")!;
    expect(sent).not.toHaveProperty("addons");
    expect(sent).not.toHaveProperty("plan_overrides");
    expect(upserts(api)).toEqual([]);
  });

  test("every add-on can be given every state: one request a changed row, the whole add-on with only this plan's entry changed", async ({ page, office }) => {
    /* Business Professional: the plan most companies are on, with an id that is not a GUID. */
    const { api, form } = await openForm(page, office, "Business Professional");
    await loaded(form);
    await choose(form, "Paper-free fax", "Not sold"); // was Included
    await choose(form, "Call notes", "Included"); // had no setting
    await ownPrice(form, "International calling pool").fill("9.5"); // Add-on, at this plan's own price
    await choose(form, "Live wallboard", "Not sold");
    await choose(form, "Texting brand registration", "Included");
    await ownPrice(form, "Launch bundle 2024").fill("1.25");

    await expect(saveSettings(form)).toHaveText(/Save 6 add-on settings/);
    expect(upserts(api)).toEqual([]);
    await saveSettings(form).click();
    await expect.poll(() => upserts(api).length).toBe(6);
    await expect(section(form)).toContainText(/6 saved/);

    const sent = Object.fromEntries(upserts(api).map((call) => [String(call.body?.uuid), call.body]));
    expect(Object.keys(sent).sort()).toEqual(Object.values(ADDON).slice().sort());
    const plan = "a7c0e1d2-f3g4-5678-h9j0-12345678wxyz";
    expect(plan).toBe(PLAN.BIZ_PRO);
    expectWholeAddon(sent[ADDON.FAX], ADDON.FAX, plan, { plan_uuid: plan, state: "NOT_AVAILABLE", override_price: null });
    expectWholeAddon(sent[ADDON.CALL_NOTES], ADDON.CALL_NOTES, plan, { plan_uuid: plan, state: "INCLUDED", override_price: null });
    expectWholeAddon(sent[ADDON.INTL_POOL], ADDON.INTL_POOL, plan, { plan_uuid: plan, state: "ADD_ON", override_price: 9.5 });
    expectWholeAddon(sent[ADDON.WALLBOARD], ADDON.WALLBOARD, plan, { plan_uuid: plan, state: "NOT_AVAILABLE", override_price: null });
    expectWholeAddon(sent[ADDON.COMPLIANCE], ADDON.COMPLIANCE, plan, { plan_uuid: plan, state: "INCLUDED", override_price: null });
    expectWholeAddon(sent[ADDON.OLD_BUNDLE], ADDON.OLD_BUNDLE, plan, { plan_uuid: plan, state: "ADD_ON", override_price: 1.25 });

    /* Saved: nothing is left to save, and the rows show what is now stored. */
    await expect(saveSettings(form)).toBeDisabled();
    await expect(addon(form, "Paper-free fax").getByRole("radio", { name: "Not sold", exact: true })).toBeChecked();
  });

  test("only the rows that were changed are sent", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Support Essentials");
    await loaded(form);
    await choose(form, "Live wallboard", "Included");
    await expect(saveSettings(form)).toHaveText(/Save 1 add-on setting$/);
    await saveSettings(form).click();
    await expect.poll(() => upserts(api).length).toBe(1);
    await page.waitForTimeout(400);
    expect(upserts(api)).toHaveLength(1);
    expectWholeAddon(upserts(api)[0].body, ADDON.WALLBOARD, PLAN.CX_ESSENTIALS, { plan_uuid: PLAN.CX_ESSENTIALS, state: "INCLUDED", override_price: null });
  });

  test("Add-on with no own price is no setting: the plan's entry is taken out, the others stay", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Professional");
    await loaded(form);
    await choose(form, "Paper-free fax", "Add-on"); // was Included; no own price typed
    await saveSettings(form).click();
    await expect.poll(() => upserts(api).length).toBe(1);
    expectWholeAddon(upserts(api)[0].body, ADDON.FAX, PLAN.BIZ_PRO, null);
    /* Starter's own price and Partner's Not sold went back as they were. */
    expect(inOrder(upserts(api)[0].body!.plan_overrides as Setting[])).toEqual(
      inOrder([
        { plan_uuid: PLAN.BIZ_STARTER, state: "ADD_ON", override_price: 5.6 },
        { plan_uuid: PLAN.BIZ_PARTNER, state: "NOT_AVAILABLE", override_price: null },
      ]),
    );
  });

  test("a deactivated plan and a hidden plan can be set like any other", async ({ page, office }) => {
    const legacy = await openForm(page, office, "Business Legacy 2024");
    await loaded(legacy.form);
    await choose(legacy.form, "Call notes", "Not sold");
    await saveSettings(legacy.form).click();
    await expect.poll(() => upserts(legacy.api).length).toBe(1);
    expectWholeAddon(upserts(legacy.api)[0].body, ADDON.CALL_NOTES, PLAN.BIZ_LEGACY, { plan_uuid: PLAN.BIZ_LEGACY, state: "NOT_AVAILABLE", override_price: null });

    const partner = await openForm(page, office, "Business Partner");
    await loaded(partner.form);
    await choose(partner.form, "Call notes", "Included");
    await saveSettings(partner.form).click();
    await expect.poll(() => upserts(partner.api).length).toBe(1);
    expectWholeAddon(upserts(partner.api)[0].body, ADDON.CALL_NOTES, PLAN.BIZ_PARTNER, { plan_uuid: PLAN.BIZ_PARTNER, state: "INCLUDED", override_price: null });
  });

  test("an own price that is not a price cannot be saved, and says so on its row", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Sell Enterprise");
    await loaded(form);
    await ownPrice(form, "Call notes").fill("eleven");
    await expect(addon(form, "Call notes").getByRole("alert")).toBeVisible();
    await expect(saveSettings(form)).toBeDisabled();
    expect(upserts(api)).toEqual([]);
  });

  test("Undo and Discard put a row back to what is stored, and then there is nothing to send", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Professional");
    await loaded(form);
    await choose(form, "Paper-free fax", "Not sold");
    await choose(form, "Call notes", "Included");
    await addon(form, "Paper-free fax").getByRole("button", { name: "Undo" }).click();
    await expect(addon(form, "Paper-free fax").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
    await expect(saveSettings(form)).toHaveText(/Save 1 add-on setting$/);
    await section(form).getByRole("button", { name: "Discard" }).click();
    await expect(saveSettings(form)).toBeDisabled();
    expect(upserts(api)).toEqual([]);
  });
});

test.describe("This plan's add-ons - when the server refuses a row", () => {
  test("the refused row says the server's sentence and keeps its change; the others are saved", async ({ page, office }) => {
    const said = "This add-on cannot be included on a plan that has companies on it.";
    office.allowConsole(/status of 422/);
    const { api, form } = await openForm(page, office, "Business Professional", {
      refuseIf: (call) => (call.path === "admin/addon/upsert" && call.body?.uuid === ADDON.CALL_NOTES ? refusalOf(said) : null),
    });
    await loaded(form);
    await choose(form, "Paper-free fax", "Not sold");
    await choose(form, "Call notes", "Included");
    await choose(form, "Live wallboard", "Not sold");
    await saveSettings(form).click();
    await expect.poll(() => upserts(api).length).toBe(3);

    /* The refused one: the server's own sentence, on its row, and the change still there. */
    await expect(addon(form, "Call notes").getByRole("alert")).toContainText(said);
    await expect(addon(form, "Call notes").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
    await expect(addon(form, "Call notes")).toContainText(/not saved/i);
    /* The other two were saved. */
    await expect(addon(form, "Paper-free fax")).toContainText(/^.*Saved:/);
    await expect(addon(form, "Live wallboard")).toContainText(/Saved:/);
    await expect(addon(form, "Paper-free fax").getByRole("alert")).toHaveCount(0);
    await expect(section(form)).toContainText(/2 saved, 1 refused/);
    /* One row is still to be saved, and only it. */
    await expect(saveSettings(form)).toHaveText(/Save 1 add-on setting$/);
  });
});

test.describe("This plan's add-ons - nothing is sent before everything has loaded", () => {
  test("while the add-ons and their settings are loading there is nothing to choose and nothing to save", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Starter", { slow: { "admin/addon/list": 3000 } });
    await expect(section(form)).toContainText(/loading/i);
    await expect(section(form).getByRole("radio")).toHaveCount(0);
    await expect(saveSettings(form)).toHaveCount(0);
    expect(upserts(api)).toEqual([]);
    /* Then they arrive. */
    await loaded(form);
    await expect(saveSettings(form)).toBeDisabled();
  });

  test("when the add-ons cannot be read the section says so, with a way to try again - and the plan itself can still be saved", async ({ page, office }) => {
    office.allowConsole(/status of 500/);
    const { api, form } = await openForm(page, office, "Business Starter", { fails: ["admin/addon/list"] });
    await expect(section(form).getByRole("alert")).toContainText(/could not be loaded/i);
    await expect(section(form).getByRole("button", { name: /try again/i })).toBeVisible();
    await expect(section(form).getByRole("radio")).toHaveCount(0);
    await form.getByRole("button", { name: "Update plan" }).click();
    await expect.poll(() => api.count("admin/plan/create")).toBe(1);
    expect(upserts(api)).toEqual([]);
  });
});

test.describe("This plan's add-ons - leaving with a change unsaved asks first", () => {
  const changeOne = async (page: Page, office: Office) => {
    const opened = await openForm(page, office, "Business Starter");
    await loaded(opened.form);
    await choose(opened.form, "Call notes", "Included");
    return opened;
  };
  /* Answer the browser's own question once, and keep what it asked. */
  const answer = (page: Page, accept: boolean) => {
    const asked: string[] = [];
    page.once("dialog", (dialog) => {
      asked.push(dialog.message());
      void (accept ? dialog.accept() : dialog.dismiss());
    });
    return asked;
  };

  test("Cancel asks; No keeps the form and the change", async ({ page, office }) => {
    const { api, form } = await changeOne(page, office);
    const asked = answer(page, false);
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toMatch(/1 add-on setting.*not saved/i);
    await expect(form.getByRole("button", { name: "Update plan" })).toBeVisible();
    await expect(addon(form, "Call notes").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
    expect(upserts(api)).toEqual([]);
  });

  test("Cancel asks; Yes closes the form and sends nothing", async ({ page, office }) => {
    const { api } = await changeOne(page, office);
    const asked = answer(page, true);
    await drawer(page).getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => asked.length).toBe(1);
    await expect(drawer(page)).toHaveCount(0);
    expect(upserts(api)).toEqual([]);
  });

  test("the drawer's own close button asks too", async ({ page, office }) => {
    /* Wide enough that the close button is clear of the navigation (13-drawers pins where it is not). */
    await page.setViewportSize({ width: 1600, height: 900 });
    const { form } = await changeOne(page, office);
    const asked = answer(page, false);
    await form.locator("xpath=./button").first().click();
    await expect.poll(() => asked.length).toBe(1);
    await expect(form.getByRole("button", { name: "Update plan" })).toBeVisible();
  });

  test("saving the plan itself asks too, because it closes the form", async ({ page, office }) => {
    const { api, form } = await changeOne(page, office);
    const asked = answer(page, false);
    await form.getByRole("button", { name: "Update plan" }).click();
    await expect.poll(() => asked.length).toBe(1);
    await page.waitForTimeout(300);
    expect(api.count("admin/plan/create")).toBe(0);
    await expect(addon(form, "Call notes").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
  });

  test("with nothing changed nothing is asked", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    await loaded(form);
    let asked = 0;
    page.on("dialog", (dialog) => {
      asked += 1;
      void dialog.dismiss();
    });
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toBe(0);
  });

  test("while the form is open the navigation cannot be clicked: the form's backdrop lies over it", async ({ page, office }) => {
    /* Since 2213ea71 the plan form opens above the navigation, over a backdrop: the mouse cannot reach a navigation link. */
    await page.setViewportSize({ width: 1600, height: 900 });
    await changeOne(page, office);
    const link = page.locator("aside").getByRole("link", { name: "Companies", exact: true });
    const onTop = await link.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return Boolean(top && (top === el || el.contains(top)));
    });
    expect(onTop, "the Companies link is the top element at its own centre").toBe(false);
  });

  /* The two below were pending until a39c2a7d: the plan form had no route
     blocker and the navigation closed the drawer without asking. Under the
     backdrop a navigation link is followed by the keyboard. */
  const byKeyboard = async (page: Page, name: string) => {
    await page.locator("aside").getByRole("link", { name, exact: true }).focus();
    await page.keyboard.press("Enter");
  };

  test("going to another screen by the keyboard asks; No keeps the form and the change", async ({ page, office }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    const { api, form } = await changeOne(page, office);
    const asked = answer(page, false);
    await byKeyboard(page, "Companies");
    await expect.poll(() => asked.length, "the browser was asked before leaving").toBe(1);
    expect(asked[0]).toMatch(/1 add-on setting.*not saved/i);
    await page.waitForTimeout(300);
    await expect(form.getByRole("button", { name: "Update plan" })).toBeVisible();
    await expect(addon(form, "Call notes").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
    await expect(page).toHaveURL(/\/plans$/);
    expect(upserts(api)).toEqual([]);
  });

  test("going to another screen by the keyboard asks; Yes leaves, closes the form and sends nothing", async ({ page, office }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    const { api } = await changeOne(page, office);
    const asked = answer(page, true);
    await byKeyboard(page, "Companies");
    await expect(page).toHaveURL(/\/companies$/);
    expect(asked).toHaveLength(1);
    await expect(drawer(page)).toHaveCount(0);
    expect(upserts(api)).toEqual([]);
  });

  test("the browser's Back button asks; No keeps the screen, the form and the change", async ({ page, office }) => {
    /* Arrive at Plans from another screen, so that Back is a change of screen and not a page load. */
    await office.open("/companies");
    await page.locator("aside").getByRole("link", { name: "Plans", exact: true }).click();
    await expect(planEntry(page, "Business Starter")).toBeVisible();
    await chooseFromMenu(page, planEntry(page, "Business Starter"), "Edit");
    const form = drawer(page);
    await loaded(form);
    await choose(form, "Call notes", "Included");
    const asked = answer(page, false);
    await page.goBack();
    await expect.poll(() => asked.length, "the browser was asked before leaving").toBe(1);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/plans$/);
    await expect(addon(form, "Call notes").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
    await expect(planEntry(page, "Business Starter")).toBeAttached();
  });
});
