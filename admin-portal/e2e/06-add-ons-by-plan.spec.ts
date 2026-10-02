import { ADDON, ADDONS, PLAN, PLANS, inOrder, storedSettings, type MockOptions, type Setting } from "./support/api-mock";
import { atEveryWidth, settle } from "./support/layout";
import { expect, refusalOf, test, type Office } from "./support/session";

/*
 * Add-ons by plan: one grid - every plan down the side, grouped by product
 * line; every add-on across the top - that shows and sets how each plan sells
 * each add-on.
 *
 * As everywhere these settings are set, there is no server call for one cell:
 * a cell is saved with its add-on's own upsert, which REPLACES the add-on's
 * whole set of per-plan settings. So the tests hold the requests:
 *   - one request per changed cell, none for a grid nobody touched;
 *   - each is the whole add-on as stored, with only that plan's entry changed
 *     (and, for a second cell of the same add-on, what the first one left);
 *   - a plan's id goes in exactly as the plan list gave it - the two plans
 *     whose ids are not GUIDs, a deactivated plan and a hidden one included;
 *   - a refused cell says the server's sentence and keeps its change, and
 *     the others are saved;
 *   - nothing can be edited until the plans, the add-ons and their settings
 *     have all been read; leaving with a change unsaved asks first.
 *
 * The grid scrolls inside its own box, both ways, under a header row and
 * beside a first column that stay put - measured here while it scrolls.
 */

type Page = import("@playwright/test").Page;
type Api = Awaited<ReturnType<Office["open"]>>;
type Choice = "Add-on" | "Included" | "Not sold";

const grid = (page: Page) => page.getByRole("main").getByRole("table", { name: /how each plan sells each add-on/i });
/** The box the grid scrolls in. */
const box = (page: Page) => grid(page).locator("xpath=..");
const control = (page: Page, plan: string, addon: string) => grid(page).getByRole("radiogroup", { name: `How ${plan} sells ${addon}`, exact: true });
const cell = (page: Page, plan: string, addon: string) => control(page, plan, addon).locator("xpath=ancestor::td[1]");
const planRow = (page: Page, plan: string) => grid(page).getByRole("row").filter({ has: page.getByRole("rowheader").filter({ hasText: plan }) }).first();

const openGrid = async (page: Page, office: Office, options: MockOptions = {}) => {
  const api = await office.open("/add-ons", options);
  await page.getByRole("main").getByRole("tab", { name: "Add-ons by plan" }).click();
  return api;
};
const loaded = async (page: Page) => expect(control(page, "Business Starter", "Paper-free fax")).toBeVisible();

const choose = async (page: Page, plan: string, addon: string, choice: Choice) => {
  await control(page, plan, addon).scrollIntoViewIfNeeded();
  await control(page, plan, addon).locator("label").filter({ hasText: new RegExp(`^${choice}$`) }).click();
  await expect(control(page, plan, addon).getByRole("radio", { name: choice, exact: true })).toBeChecked();
};
const ownPrice = (page: Page, plan: string, addon: string) => cell(page, plan, addon).getByRole("textbox");
const saveButton = (page: Page) => page.getByRole("main").getByRole("button", { name: /^Save \d+ changes?$|^Save changes$|^Saving/ });
const upserts = (api: Api) => api.calls.filter((call) => call.path === "admin/addon/upsert");
const stored = (uuid: string) => ADDONS.find((row) => row.uuid === uuid)!;

/** The settings a request carries, against what is stored with some entries changed (null takes one out). */
const expectSettings = (body: Record<string, unknown> | null, uuid: string, changes: Record<string, Setting | null>) => {
  const kept = storedSettings(uuid).filter((setting) => !(setting.plan_uuid in changes));
  const changed = Object.values(changes).filter((entry): entry is Setting => entry !== null);
  expect(inOrder(body!.plan_overrides as Setting[]), `the per-plan settings sent for ${stored(uuid).name}`).toEqual(inOrder([...kept, ...changed]));
  /* And it is the add-on as it is stored. */
  expect(body).toMatchObject({ uuid, addon_key: stored(uuid).addon_key, name: stored(uuid).name, price: Number(stored(uuid).price), per: stored(uuid).per, status: stored(uuid).status, grants: stored(uuid).grants });
};

test.describe("Add-ons by plan - what the grid shows", () => {
  test("every plan is a row, grouped by product line; every add-on is a column", async ({ page, office }) => {
    await openGrid(page, office);
    await loaded(page);
    for (const plan of PLANS) await expect(planRow(page, String(plan.plan_name)), String(plan.plan_name)).toBeVisible();
    for (const addon of ADDONS) await expect(grid(page).getByRole("columnheader").filter({ hasText: String(addon.name) })).toHaveCount(1);
    await expect(grid(page).getByRole("radiogroup")).toHaveCount(PLANS.length * ADDONS.length);
    for (const line of ["Business phone", "Sell", "Support", "Contact centre"]) {
      await expect(grid(page).locator("th[scope='colgroup']").filter({ hasText: line }).first()).toBeVisible();
    }
  });

  test("a row carries the plan's badges and how many companies are on it - deactivated and hidden plans too", async ({ page, office }) => {
    await openGrid(page, office);
    await loaded(page);
    await expect(planRow(page, "Business Professional").getByRole("rowheader")).toContainText("Active");
    await expect(planRow(page, "Business Professional").getByRole("rowheader")).toContainText(/2 companies/);
    await expect(planRow(page, "Business Legacy 2024").getByRole("rowheader")).toContainText("Deactivated");
    await expect(planRow(page, "Business Partner").getByRole("rowheader")).toContainText(/hidden/i);
  });

  test("a column says whether the add-on is on sale, and warns when it can be bought and does nothing", async ({ page, office }) => {
    await openGrid(page, office);
    await loaded(page);
    const column = (name: string) => grid(page).getByRole("columnheader").filter({ hasText: name });
    await expect(column("Paper-free fax")).toContainText("On sale");
    await expect(column("Paper-free fax")).toContainText("$7.25");
    await expect(column("Live wallboard")).toContainText(/can be bought and does nothing/i);
    await expect(column("Texting brand registration")).toContainText(/not on sale/i);
    await expect(column("Launch bundle 2024")).toContainText(/deactivated/i);
  });

  test("a cell says what is stored: included, the plan's own price, not sold", async ({ page, office }) => {
    await openGrid(page, office);
    await loaded(page);
    await expect(control(page, "Business Professional", "Paper-free fax").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
    await expect(control(page, "Business Partner", "Paper-free fax").getByRole("radio", { name: "Not sold", exact: true })).toBeChecked();
    await expect(control(page, "Business Starter", "Paper-free fax").getByRole("radio", { name: "Add-on", exact: true })).toBeChecked();
    await expect(cell(page, "Business Starter", "Paper-free fax")).toContainText("$5.60");
    await expect(ownPrice(page, "Business Starter", "Paper-free fax")).toHaveValue(/^5\.60?(00)?$/);
  });

  test("no setting is shown differently from a stored Add-on setting", async ({ page, office }) => {
    await openGrid(page, office);
    await loaded(page);
    /* Call notes has no row for Starter; the wallboard has one that says Add-on with no price of its own. */
    const none = (await cell(page, "Business Starter", "Call notes").innerText()).replace(/\s+/g, " ");
    const setToAddon = (await cell(page, "Business Starter", "Live wallboard").innerText()).replace(/\s+/g, " ");
    expect(none).toMatch(/no setting/i);
    expect(none).not.toMatch(/set to add-on/i);
    expect(setToAddon).toMatch(/set to add-on/i);
    expect(setToAddon).not.toMatch(/no setting/i);
    /* Both sell at the add-on's own price, and both say that price. */
    expect(none).toContain("$11.00");
    expect(setToAddon).toContain("$19.90");
  });

  test("on the fax add-on a plan with no fax rate card is marked: cannot send fax", async ({ page, office }) => {
    await openGrid(page, office);
    await loaded(page);
    await choose(page, "Business Partner", "Paper-free fax", "Included");
    await expect(cell(page, "Business Partner", "Paper-free fax")).toContainText(/cannot send fax/i);
    await expect(cell(page, "Business Starter", "Paper-free fax")).not.toContainText(/cannot send fax/i);
  });

  test("the filters narrow the rows: a product line, active plans only, plans with companies only, a name", async ({ page, office }) => {
    const api = await openGrid(page, office);
    await loaded(page);
    const before = api.calls.length;
    await page.getByRole("main").getByRole("combobox", { name: "Product line" }).selectOption({ label: "Support" });
    await expect(planRow(page, "Support Essentials")).toBeVisible();
    await expect(planRow(page, "Business Starter")).toHaveCount(0);
    await page.getByRole("main").getByRole("combobox", { name: "Product line" }).selectOption({ index: 0 });

    await page.getByRole("main").getByRole("checkbox", { name: "Active plans only" }).check();
    await expect(planRow(page, "Business Legacy 2024")).toHaveCount(0);
    await page.getByRole("main").getByRole("checkbox", { name: "Active plans only" }).uncheck();

    await page.getByRole("main").getByRole("checkbox", { name: /with companies only/i }).check();
    await expect(planRow(page, "Business Professional")).toBeVisible();
    await expect(planRow(page, "Business Starter")).toHaveCount(0);
    await page.getByRole("main").getByRole("checkbox", { name: /with companies only/i }).uncheck();

    await page.getByRole("main").getByRole("searchbox").fill("enterprise");
    await expect(planRow(page, "Sell Enterprise")).toBeVisible();
    await expect(planRow(page, "Sell Essentials")).toHaveCount(0);
    /* The filters work on what was read: the server is not asked again. */
    expect(api.calls.length).toBe(before);
  });

  test("a server without the additions: the grid works, and does not offer a filter it cannot answer", async ({ page, office }) => {
    await openGrid(page, office, { serverWithoutAdditions: true });
    await loaded(page);
    await expect(control(page, "Business Professional", "Paper-free fax").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
    await expect(page.getByRole("main").getByRole("checkbox", { name: /with companies only/i })).toBeDisabled();
    await expect(planRow(page, "Business Professional").getByRole("rowheader")).not.toContainText(/compan/i);
  });
});

test.describe("Add-ons by plan - what is sent", () => {
  test("an unchanged grid sends nothing, and offers nothing to save", async ({ page, office }) => {
    const api = await openGrid(page, office);
    await loaded(page);
    await expect(saveButton(page)).toBeDisabled();
    await expect(page.getByRole("main")).toContainText(/nothing is changed/i);
    await page.waitForTimeout(500);
    expect(upserts(api)).toEqual([]);
  });

  test("every state, on every kind of plan: one request a changed cell, the whole add-on with only that plan's entry changed", async ({ page, office }) => {
    const api = await openGrid(page, office);
    await loaded(page);
    /* A plan whose id is not a GUID (the one most companies are on): no setting -> Included. */
    await choose(page, "Business Professional", "Call notes", "Included");
    /* The other plan whose id is not a GUID: no setting -> Not sold. */
    await choose(page, "Support Essentials", "Paper-free fax", "Not sold");
    /* A deactivated plan: no setting -> Add-on at its own price. */
    await ownPrice(page, "Business Legacy 2024", "International calling pool").fill("8.4");
    /* A hidden plan: no setting -> Included. */
    await choose(page, "Business Partner", "Live wallboard", "Included");
    /* Included -> Add-on with no price of its own: no setting. */
    await choose(page, "Sell Essentials", "Call notes", "Add-on");
    /* The plan's own price -> Included. */
    await choose(page, "Business Starter", "Paper-free fax", "Included");

    await expect(saveButton(page)).toHaveText("Save 6 changes");
    expect(upserts(api)).toEqual([]);
    await saveButton(page).click();
    await expect.poll(() => upserts(api).length).toBe(6);
    await expect(page.getByRole("main")).toContainText(/6 saved/);
    await page.waitForTimeout(400);
    expect(upserts(api)).toHaveLength(6);

    const byAddon = (uuid: string) => upserts(api).filter((call) => call.body?.uuid === uuid).map((call) => call.body);
    /* The ids, to the letter. */
    expect(PLAN.BIZ_PRO).toBe("a7c0e1d2-f3g4-5678-h9j0-12345678wxyz");
    expect(PLAN.CX_ESSENTIALS).toBe("k1m2n3p4-q5r6-7890-s1t2-uvw345678xyz");

    /* The fax add-on had two cells changed: two requests, the second carrying what the first left. */
    const fax = byAddon(ADDON.FAX);
    expect(fax).toHaveLength(2);
    expectSettings(fax[1], ADDON.FAX, {
      [PLAN.CX_ESSENTIALS]: { plan_uuid: PLAN.CX_ESSENTIALS, state: "NOT_AVAILABLE", override_price: null },
      [PLAN.BIZ_STARTER]: { plan_uuid: PLAN.BIZ_STARTER, state: "INCLUDED", override_price: null },
    });
    const firstFax = fax[0]!.plan_overrides as Setting[];
    const changedInFirst = [PLAN.CX_ESSENTIALS, PLAN.BIZ_STARTER].filter((plan) => {
      const sent = firstFax.find((entry) => entry.plan_uuid === plan) ?? null;
      const was = storedSettings(ADDON.FAX).find((entry) => entry.plan_uuid === plan) ?? null;
      return JSON.stringify(sent) !== JSON.stringify(was);
    });
    expect(changedInFirst, "the first fax request changes one plan's entry, not two").toHaveLength(1);

    /* So had Call notes. */
    const notes = byAddon(ADDON.CALL_NOTES);
    expect(notes).toHaveLength(2);
    expectSettings(notes[1], ADDON.CALL_NOTES, {
      [PLAN.BIZ_PRO]: { plan_uuid: PLAN.BIZ_PRO, state: "INCLUDED", override_price: null },
      [PLAN.SELL_ESSENTIALS]: null,
    });

    expect(byAddon(ADDON.INTL_POOL)).toHaveLength(1);
    expectSettings(byAddon(ADDON.INTL_POOL)[0], ADDON.INTL_POOL, { [PLAN.BIZ_LEGACY]: { plan_uuid: PLAN.BIZ_LEGACY, state: "ADD_ON", override_price: 8.4 } });
    expect(byAddon(ADDON.WALLBOARD)).toHaveLength(1);
    expectSettings(byAddon(ADDON.WALLBOARD)[0], ADDON.WALLBOARD, { [PLAN.BIZ_PARTNER]: { plan_uuid: PLAN.BIZ_PARTNER, state: "INCLUDED", override_price: null } });
    /* Nothing was sent for the add-ons nobody touched. */
    expect(byAddon(ADDON.COMPLIANCE)).toEqual([]);
    expect(byAddon(ADDON.OLD_BUNDLE)).toEqual([]);

    /* Saved: the grid shows what is now stored and has nothing left to save. */
    await expect(saveButton(page)).toBeDisabled();
    await expect(control(page, "Business Professional", "Call notes").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
  });

  test("one changed cell is one request, and the other plans' settings go back as they were", async ({ page, office }) => {
    const api = await openGrid(page, office);
    await loaded(page);
    await choose(page, "Business Professional", "Paper-free fax", "Not sold");
    await expect(saveButton(page)).toHaveText("Save 1 change");
    await saveButton(page).click();
    await expect.poll(() => upserts(api).length).toBe(1);
    expectSettings(upserts(api)[0].body, ADDON.FAX, { [PLAN.BIZ_PRO]: { plan_uuid: PLAN.BIZ_PRO, state: "NOT_AVAILABLE", override_price: null } });
    expect(inOrder(upserts(api)[0].body!.plan_overrides as Setting[])).toEqual(
      inOrder([
        { plan_uuid: PLAN.BIZ_STARTER, state: "ADD_ON", override_price: 5.6 },
        { plan_uuid: PLAN.BIZ_PRO, state: "NOT_AVAILABLE", override_price: null },
        { plan_uuid: PLAN.BIZ_PARTNER, state: "NOT_AVAILABLE", override_price: null },
      ]),
    );
  });

  test("each of the three states can be reached from each of the others, on one cell", async ({ page, office }) => {
    const api = await openGrid(page, office);
    await loaded(page);
    const steps: [Choice, Setting | null][] = [
      ["Included", { plan_uuid: PLAN.CC_CLASSIC, state: "INCLUDED", override_price: null }],
      ["Not sold", { plan_uuid: PLAN.CC_CLASSIC, state: "NOT_AVAILABLE", override_price: null }],
      ["Add-on", null],
      ["Not sold", { plan_uuid: PLAN.CC_CLASSIC, state: "NOT_AVAILABLE", override_price: null }],
      ["Included", { plan_uuid: PLAN.CC_CLASSIC, state: "INCLUDED", override_price: null }],
      ["Add-on", null],
    ];
    for (const [index, [choice, entry]] of steps.entries()) {
      await choose(page, "Contact Centre Classic", "Call notes", choice);
      await saveButton(page).click();
      await expect.poll(() => upserts(api).length, `after choosing ${choice}`).toBe(index + 1);
      const sent = (upserts(api)[index].body!.plan_overrides as Setting[]).find((setting) => setting.plan_uuid === PLAN.CC_CLASSIC) ?? null;
      expect(sent, `step ${index + 1}: ${choice}`).toEqual(entry);
      await expect(saveButton(page)).toBeDisabled();
    }
  });

  test("an own price that is not a price cannot be saved, and says so in its cell", async ({ page, office }) => {
    const api = await openGrid(page, office);
    await loaded(page);
    await ownPrice(page, "Sell Enterprise", "Call notes").fill("twelve");
    await expect(cell(page, "Sell Enterprise", "Call notes").getByRole("alert")).toBeVisible();
    await expect(saveButton(page)).toBeDisabled();
    expect(upserts(api)).toEqual([]);
  });

  test("Undo and Discard changes put cells back; then there is nothing to send", async ({ page, office }) => {
    const api = await openGrid(page, office);
    await loaded(page);
    await choose(page, "Business Starter", "Call notes", "Included");
    await choose(page, "Sell Enterprise", "Paper-free fax", "Not sold");
    await cell(page, "Business Starter", "Call notes").getByRole("button", { name: "Undo" }).click();
    await expect(saveButton(page)).toHaveText("Save 1 change");
    await page.getByRole("main").getByRole("button", { name: "Discard changes" }).click();
    await expect(saveButton(page)).toBeDisabled();
    await expect(control(page, "Sell Enterprise", "Paper-free fax").getByRole("radio", { name: "Add-on", exact: true })).toBeChecked();
    expect(upserts(api)).toEqual([]);
  });

  test("a change on a plan the filters are hiding is still counted, said, and saved", async ({ page, office }) => {
    const api = await openGrid(page, office);
    await loaded(page);
    await choose(page, "Business Legacy 2024", "Call notes", "Not sold");
    await page.getByRole("main").getByRole("checkbox", { name: "Active plans only" }).check();
    await expect(page.getByRole("main")).toContainText(/1 cell changed and not saved \(1 on plans the filters are hiding\)/);
    await saveButton(page).click();
    await expect.poll(() => upserts(api).length).toBe(1);
    expectSettings(upserts(api)[0].body, ADDON.CALL_NOTES, { [PLAN.BIZ_LEGACY]: { plan_uuid: PLAN.BIZ_LEGACY, state: "NOT_AVAILABLE", override_price: null } });
  });
});

test.describe("Add-ons by plan - when the server refuses a cell", () => {
  test("the refused cell says the server's sentence and keeps its change; the others are saved", async ({ page, office }) => {
    const said = "A fax licence cannot be included on a plan that has no fax rate card.";
    office.allowConsole(/status of 422/);
    const api = await openGrid(page, office, {
      refuseIf: (call) => (call.path === "admin/addon/upsert" && call.body?.uuid === ADDON.FAX ? refusalOf(said) : null),
    });
    await loaded(page);
    await choose(page, "Business Partner", "Paper-free fax", "Included");
    await choose(page, "Business Professional", "Call notes", "Included");
    await choose(page, "Support Essentials", "Live wallboard", "Not sold");
    await saveButton(page).click();
    await expect.poll(() => upserts(api).length).toBe(3);

    await expect(cell(page, "Business Partner", "Paper-free fax").getByRole("alert").filter({ hasText: said })).toBeVisible();
    await expect(control(page, "Business Partner", "Paper-free fax").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
    await expect(cell(page, "Business Partner", "Paper-free fax")).toContainText(/not saved/i);
    await expect(cell(page, "Business Professional", "Call notes")).toContainText(/Saved:/);
    await expect(cell(page, "Support Essentials", "Live wallboard")).toContainText(/Saved:/);
    await expect(page.getByRole("main")).toContainText(/2 saved, 1 refused/);
    /* The one that was refused is still the one thing to save. */
    await expect(saveButton(page)).toHaveText("Save 1 change");
  });
});

test.describe("Add-ons by plan - nothing can be edited before everything has been read", () => {
  test("while the plan list is loading there is no cell to change and nothing to save", async ({ page, office }) => {
    const api = await openGrid(page, office, { slowPlans: 3000 });
    await expect(page.getByRole("main")).toContainText(/loading every plan, every add-on and their settings/i);
    await expect(page.getByRole("main").getByRole("radio")).toHaveCount(0);
    await expect(saveButton(page)).toHaveCount(0);
    expect(upserts(api)).toEqual([]);
    await loaded(page);
    await expect(saveButton(page)).toBeDisabled();
  });

  test("while the add-ons and their settings are loading: the same", async ({ page, office }) => {
    const api = await openGrid(page, office, { slow: { "admin/addon/list": 3000 } });
    await expect(page.getByRole("main").getByRole("radio")).toHaveCount(0);
    await expect(saveButton(page)).toHaveCount(0);
    expect(upserts(api)).toEqual([]);
    await loaded(page);
  });

  test("when the plan list cannot be read the grid says so and offers nothing to change", async ({ page, office }) => {
    office.allowConsole(/status of 500/);
    await openGrid(page, office, { fails: ["admin/plan/list"] });
    await expect(page.getByRole("main").getByRole("alert")).toContainText(/plans could not be loaded/i);
    await expect(page.getByRole("main").getByRole("radio")).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("button", { name: /try again/i })).toBeVisible();
  });

  test("the settings are read again when the grid opens - it does not start from what the list read earlier", async ({ page, office }) => {
    const api = await office.open("/add-ons");
    await expect.poll(() => api.count("admin/addon/list")).toBe(1);
    await page.getByRole("main").getByRole("tab", { name: "Add-ons by plan" }).click();
    await loaded(page);
    expect(api.count("admin/addon/list")).toBe(2);
  });
});

test.describe("Add-ons by plan - leaving with a change unsaved asks first", () => {
  const answer = (page: Page, accept: boolean) => {
    const asked: string[] = [];
    page.once("dialog", (dialog) => {
      asked.push(dialog.message());
      void (accept ? dialog.accept() : dialog.dismiss());
    });
    return asked;
  };

  test("going back to the Add-ons tab asks; No stays on the grid with the change", async ({ page, office }) => {
    const api = await openGrid(page, office);
    await loaded(page);
    await choose(page, "Business Starter", "Call notes", "Included");
    const asked = answer(page, false);
    await page.getByRole("main").getByRole("tab", { name: "Add-ons", exact: true }).click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toMatch(/1 add-on setting is changed and not saved/i);
    await expect(control(page, "Business Starter", "Call notes").getByRole("radio", { name: "Included", exact: true })).toBeChecked();
    expect(upserts(api)).toEqual([]);
  });

  test("going to another screen by the navigation asks; No stays, Yes leaves and sends nothing", async ({ page, office }) => {
    const api = await openGrid(page, office);
    await loaded(page);
    await choose(page, "Business Starter", "Call notes", "Included");
    const first = answer(page, false);
    await page.locator("aside").getByRole("link", { name: "Plans", exact: true }).click();
    await expect.poll(() => first.length).toBe(1);
    await expect(page).toHaveURL(/\/add-ons$/);
    await expect(control(page, "Business Starter", "Call notes").getByRole("radio", { name: "Included", exact: true })).toBeChecked();

    const second = answer(page, true);
    await page.locator("aside").getByRole("link", { name: "Plans", exact: true }).click();
    await expect.poll(() => second.length).toBe(1);
    await expect(page).toHaveURL(/\/plans$/);
    expect(upserts(api)).toEqual([]);
  });

  test("with nothing changed nothing is asked", async ({ page, office }) => {
    await openGrid(page, office);
    await loaded(page);
    let asked = 0;
    page.on("dialog", (dialog) => {
      asked += 1;
      void dialog.dismiss();
    });
    await page.getByRole("main").getByRole("tab", { name: "Add-ons", exact: true }).click();
    await expect(page.getByRole("main").getByRole("searchbox", { name: /find/i })).toBeVisible();
    expect(asked).toBe(0);
  });
});

test.describe("Add-ons by plan - the grid scrolls in its own box, under a header and beside a first column that stay", () => {
  /* Where the pieces are, to the pixel. */
  const places = (page: Page) =>
    box(page).evaluate((el) => {
      const round = (value: number) => Math.round(value);
      const rect = (node: Element | null) => (node ? { left: round(node.getBoundingClientRect().left), top: round(node.getBoundingClientRect().top) } : null);
      const table = el.querySelector("table")!;
      const corner = table.querySelector("thead th");
      const header = table.querySelectorAll("thead th")[2];
      const firstColumn = table.querySelectorAll("tbody th[scope='row']")[4];
      const inner = table.querySelectorAll("tbody td")[14];
      const own = el.getBoundingClientRect();
      return {
        box: { left: round(own.left), top: round(own.top), right: round(own.right), bottom: round(own.bottom) },
        scrolled: { left: round(el.scrollLeft), top: round(el.scrollTop) },
        room: { across: el.scrollWidth - el.clientWidth, down: el.scrollHeight - el.clientHeight },
        corner: rect(corner),
        header: rect(header),
        firstColumn: rect(firstColumn),
        inner: rect(inner),
        page: { left: round(document.scrollingElement!.scrollLeft), top: round(document.scrollingElement!.scrollTop), wide: document.documentElement.scrollWidth <= window.innerWidth },
      };
    });

  for (const size of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
    { width: 1920, height: 1080 },
  ]) {
    test(`at ${size.width}x${size.height}: the header row keeps its top and the first column its left while the cells move`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await openGrid(page, office);
      await loaded(page);
      await box(page).scrollIntoViewIfNeeded();
      await settle(page);
      const before = await places(page);
      expect(before.room.down, "the grid is taller than its box").toBeGreaterThan(100);

      /* Down. */
      await box(page).evaluate((el) => el.scrollTo({ top: 400 }));
      await settle(page);
      const down = await places(page);
      expect(down.scrolled.top).toBeGreaterThan(200);
      expect(down.header!.top, "the header row stayed at the top of the box").toBe(before.header!.top);
      expect(down.corner!.top).toBe(before.corner!.top);
      expect(down.inner!.top, "the cells moved").toBeLessThan(before.inner!.top - 200);
      expect(down.box).toEqual(before.box);

      /* Across, when the grid is wider than its box. */
      if (before.room.across > 100) {
        await box(page).evaluate((el) => el.scrollTo({ left: 500 }));
        await settle(page);
        const across = await places(page);
        expect(across.scrolled.left, "the box scrolled across").toBeGreaterThanOrEqual(Math.min(500, before.room.across) - 2);
        expect(across.firstColumn!.left, "the first column stayed at the left of the box").toBe(before.firstColumn!.left);
        expect(across.corner!.left).toBe(before.corner!.left);
        expect(across.header!.top, "and the header is still at the top").toBe(before.header!.top);
        expect(across.inner!.left, "the cells moved by as much as the box scrolled").toBe(before.inner!.left - across.scrolled.left);
        /* The first column covers the cells that passed under it: the plan's name is what is at its place. */
        const onTop = await box(page).evaluate((el) => {
          const name = el.querySelectorAll("tbody th[scope='row']")[4] as HTMLElement;
          const r = name.getBoundingClientRect();
          const top = document.elementFromPoint(r.left + 12, r.top + 12);
          return top ? name.contains(top) : false;
        });
        expect(onTop, "the first column is on top of the cells scrolled under it").toBe(true);
      }

      /* The page itself did not scroll, either way. */
      const after = await places(page);
      expect(after.page.left).toBe(0);
      expect(after.page.wide, "the page is no wider than the window").toBe(true);
    });
  }

  test("at every width the page never scrolls sideways, and the filters and Save are inside the window", async ({ page, office }, testInfo) => {
    await openGrid(page, office);
    await loaded(page);
    await choose(page, "Business Starter", "Call notes", "Included");
    await atEveryWidth(page, office, testInfo, "add-ons by plan", {
      clipped: "assert",
      check: async (size) => {
        await saveButton(page).scrollIntoViewIfNeeded();
        await expect(saveButton(page)).toBeInViewport();
        const edge = await box(page).evaluate((el) => Math.round(el.getBoundingClientRect().right));
        expect(edge, "the grid's box ends inside the window").toBeLessThanOrEqual(size.width);
        const controls = page.getByRole("main").locator("select:visible, input[type='search']:visible");
        for (let index = 0; index < (await controls.count()); index += 1) {
          const right = await controls.nth(index).evaluate((el) => el.getBoundingClientRect().right);
          expect(right, `a filter ends off-screen at ${size.width}`).toBeLessThanOrEqual(size.width);
        }
      },
    });
  });
});
