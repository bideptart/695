import { COMPANY, PLAN } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { chooseFromMenu, drawer, expect, refusalOf, test, type Office } from "./support/session";

/*
 * Changing a company's plan (docs/BACK-OFFICE-PLANS.md, section C, "Change
 * plan"): Companies -> Manage -> Plan.
 *
 *   a picker that shows every plan with the same badges as the Plans list (a
 *   deactivated plan can be chosen only deliberately), the cycle, when it
 *   takes effect and what it does to what the company holds, and the reason,
 *   which the server requires. It uses the existing POST admin/company-ops/plan.
 *
 * "One shared plan picker serves B and C": the last group here reads the same
 * plan's badges off the Plans list, the Add-on form's table and this picker,
 * and holds them to each other.
 *
 * A plan's id is an opaque key and is sent exactly as the plan list gave it.
 * Two of the mock's plans have ids that are not GUIDs (Business Professional,
 * which most of the mock's companies are on, and Support Essentials); the
 * tests here move companies onto and off them.
 */

type Page = import("@playwright/test").Page;
type Loc = ReturnType<Page["locator"]>;


const companies = (page: Page) => page.getByRole("main").locator("table").first();

const openPlanTab = async (page: Page, office: Office, company: string, options = {}) => {
  const api = await office.open("/companies", options);
  await companies(page).locator("tbody tr").filter({ hasText: company }).getByRole("button", { name: "Manage" }).click();
  const manage = drawer(page);
  await expect(manage.getByRole("heading", { name: company })).toBeVisible();
  await manage.getByRole("button", { name: "Plan", exact: true }).click();
  await expect(picker(manage)).toBeVisible();
  await expect(option(manage, "Business Starter")).toBeVisible();
  return { api, manage };
};

/** The plan picker: a group of radio buttons, one a plan. */
const picker = (manage: Loc) => manage.getByRole("radiogroup").first();
const option = (manage: Loc, plan: string) => picker(manage).getByRole("listitem").filter({ hasText: plan }).first();
const pick = async (manage: Loc, plan: string) => {
  await option(manage, plan).scrollIntoViewIfNeeded();
  await option(manage, plan).getByRole("radio").check();
};
const reason = (manage: Loc) => manage.getByPlaceholder("Reason for this change");
const change = (manage: Loc) => manage.getByRole("button", { name: "Change plan" });

/* What a plan's badges say, read off any screen that draws them. */
const BADGE_WORDS = ["Active", "Deactivated", "On the pricing page", "Not shown", "hidden", "No fax rate card", "Sold by sales", "14-day trial"];
const badgesIn = async (entry: Loc) => {
  const text = (await entry.innerText()).replace(/\s+/g, " ");
  return BADGE_WORDS.filter((words) => (words === "Active" ? /(^|[^a-z])Active/.test(text) : text.includes(words)));
};

test.describe("Change plan - the picker", () => {
  test("shows every active plan, by product line, and marks the one the company is on", async ({ page, office }) => {
    const { manage } = await openPlanTab(page, office, "Acme Dental Group");
    for (const plan of ["Business Starter", "Business Professional", "Business Partner", "Support Essentials", "Support Advanced", "Sell Essentials", "Sell Enterprise", "Contact Centre Classic"]) {
      await expect(option(manage, plan), plan).toBeVisible();
    }
    await expect(option(manage, "Business Professional")).toContainText(/current plan/i);
    await expect(option(manage, "Business Professional").getByRole("radio")).toBeChecked();
    for (const line of ["Business phone", "Support", "Sell", "Contact centre"]) {
      await expect(picker(manage).getByRole("region", { name: line, exact: true })).toBeVisible();
    }
  });

  test("each plan carries its badges and its prices", async ({ page, office }) => {
    const { manage } = await openPlanTab(page, office, "Acme Dental Group");
    await expect(option(manage, "Business Starter")).toContainText("Active");
    await expect(option(manage, "Business Starter")).toContainText("On the pricing page");
    await expect(option(manage, "Business Starter")).toContainText("$17.35");
    await expect(option(manage, "Business Partner")).toContainText("Not shown");
    await expect(option(manage, "Business Partner")).toContainText(/hidden/i);
    await expect(option(manage, "Business Partner")).toContainText(/no fax rate card/i);
  });

  test("a deactivated plan is not offered until it is asked for, and is marked when it is", async ({ page, office }) => {
    const { manage } = await openPlanTab(page, office, "Acme Dental Group");
    await expect(option(manage, "Business Legacy 2024")).toHaveCount(0);
    await manage.getByRole("checkbox", { name: /deactivated/i }).check();
    await expect(option(manage, "Business Legacy 2024")).toContainText("Deactivated");
  });

  test("a company on a deactivated plan sees the plan it is on", async ({ page, office }) => {
    const { manage } = await openPlanTab(page, office, "Bolt Logistics");
    await expect(option(manage, "Business Legacy 2024")).toContainText(/current plan/i);
    await expect(option(manage, "Business Legacy 2024")).toContainText("Deactivated");
  });
});

test.describe("Change plan - what it says before it is done", () => {
  test("the cycle, when it takes effect, and what it does to what the company holds", async ({ page, office }) => {
    const { manage } = await openPlanTab(page, office, "Acme Dental Group");
    await pick(manage, "Business Starter");
    const body = manage;
    /* The company's own cycle, which a plan change does not change. */
    await expect(body).toContainText(/billing cycle/i);
    await expect(body).toContainText(/monthly/i);
    /* When. */
    await expect(body).toContainText(/at once/i);
    /* What the company holds. */
    await expect(body).toContainText(/add-ons/i);
    await expect(body).toContainText(/stay held|keeps|kept/i);
    /* The price from the next renewal is the plan's own, for the company's seats. */
    await expect(body).toContainText("$17.35");
  });

  test("moving to another product line is said", async ({ page, office }) => {
    const { manage } = await openPlanTab(page, office, "Acme Dental Group");
    await pick(manage, "Support Essentials");
    await expect(manage).toContainText(/Business phone line to the Support line|from .*Business phone.* to .*Support/i);
  });

  test("more seats than the plan holds stops it, with the plan's own ceiling", async ({ page, office }) => {
    const { api, manage } = await openPlanTab(page, office, "Bolt Logistics");
    await pick(manage, "Business Starter");
    await reason(manage).fill("Forty seats onto a plan for twenty-five");
    await expect(manage).toContainText(/up to 25/i);
    await expect(change(manage)).toBeDisabled();
    expect(api.count("admin/company-ops/plan")).toBe(0);
  });
});

test.describe("Change plan - what is sent", () => {
  test("it needs a reason, a second click, and posts to admin/company-ops/plan", async ({ page, office }) => {
    const { api, manage } = await openPlanTab(page, office, "Acme Dental Group");
    await pick(manage, "Business Starter");
    await expect(change(manage)).toBeDisabled();
    await reason(manage).fill("  Asked to move down for the winter  ");
    await expect(change(manage)).toBeEnabled();
    await change(manage).click();
    /* Nothing is sent on the first click. */
    await expect(manage).toContainText(/Move Acme Dental Group to Business Starter/);
    expect(api.count("admin/company-ops/plan")).toBe(0);
    await change(manage).click();

    await expect.poll(() => api.count("admin/company-ops/plan")).toBe(1);
    const sent = api.to("admin/company-ops/plan")[0];
    expect(sent.method).toBe("POST");
    expect(sent.path).toBe("admin/company-ops/plan");
    /* Exactly these four, the plan's id as the plan list gave it. */
    expect(sent.body).toEqual({ uuid: COMPANY.ACME, plan_uuid: PLAN.BIZ_STARTER, licenses: 12, reason: "Asked to move down for the winter" });
    await expect(manage.locator("dl").first()).toContainText("Business Starter");
  });

  test("the seats can be changed with the plan, or on their own", async ({ page, office }) => {
    const { api, manage } = await openPlanTab(page, office, "Acme Dental Group");
    await manage.locator('input[type="text"][inputmode="decimal"], input[type="number"]').first().fill("14");
    await reason(manage).fill("Two more people");
    await change(manage).click();
    await change(manage).click();
    await expect.poll(() => api.count("admin/company-ops/plan")).toBe(1);
    expect(api.lastBody("admin/company-ops/plan")).toEqual({ uuid: COMPANY.ACME, plan_uuid: PLAN.BIZ_PRO, licenses: 14, reason: "Two more people" });
  });

  test("a plan whose id is not a GUID is sent byte for byte", async ({ page, office }) => {
    const { api, manage } = await openPlanTab(page, office, "Bolt Logistics");
    await pick(manage, "Support Essentials");
    await reason(manage).fill("Moving to the support product");
    await change(manage).click();
    await change(manage).click();
    await expect.poll(() => api.count("admin/company-ops/plan")).toBe(1);
    expect(api.lastBody("admin/company-ops/plan")).toEqual({ uuid: COMPANY.BOLT, plan_uuid: "k1m2n3p4-q5r6-7890-s1t2-uvw345678xyz", licenses: 40, reason: "Moving to the support product" });
    expect(api.lastBody("admin/company-ops/plan")!.plan_uuid).toBe(PLAN.CX_ESSENTIALS);
  });

  test("when the server refuses, its own sentence is shown beside the plan and what was typed stays", async ({ page, office }) => {
    /* The sentence the server used to answer for a plan id that is not a GUID. */
    const said = '"plan_uuid" must be a valid GUID';
    office.allowConsole(/status of 422/);
    const { api, manage } = await openPlanTab(page, office, "Bolt Logistics", { refuse: { "admin/company-ops/plan": refusalOf(said) } });
    await pick(manage, "Business Professional");
    await reason(manage).fill("Asked to move up");
    await change(manage).click();
    await change(manage).click();
    await expect.poll(() => api.count("admin/company-ops/plan")).toBe(1);
    /* What was sent was the id as it is. */
    expect(api.lastBody("admin/company-ops/plan")).toEqual({ uuid: COMPANY.BOLT, plan_uuid: PLAN.BIZ_PRO, licenses: 40, reason: "Asked to move up" });

    /* Said where the change is made - not only in a toast that is gone in two seconds. */
    await expect(manage.getByRole("alert").filter({ hasText: said })).toBeVisible();
    await page.waitForTimeout(3500);
    await expect(manage.getByText(said)).toBeVisible();
    /* The form is as it was. */
    await expect(option(manage, "Business Professional").getByRole("radio")).toBeChecked();
    await expect(reason(manage)).toHaveValue("Asked to move up");
    /* And the company was not shown as moved. */
    await expect(manage.locator("dl").first()).toContainText("Business Legacy 2024");
    /* The confirm step is still open: pressing it again sends the same thing again. */
    await change(manage).click();
    await expect.poll(() => api.count("admin/company-ops/plan")).toBe(2);
    expect(api.bodies("admin/company-ops/plan")[1]).toEqual(api.bodies("admin/company-ops/plan")[0]);
  });
});

test.describe("Change plan - several companies at once", () => {
  test("Manage selected moves each company with its own request, the plan's id unchanged in each", async ({ page, office }) => {
    const api = await office.open("/companies");
    await expect(companies(page).locator("tbody tr")).toHaveCount(5);
    await page.getByRole("checkbox", { name: "Select Bolt Logistics" }).check();
    await page.getByRole("checkbox", { name: "Select Dune Outbound" }).check();
    await page.getByRole("button", { name: "Manage selected" }).click();
    const bulk = drawer(page);
    await bulk.getByRole("button", { name: "Plan", exact: true }).click();
    await expect(option(bulk, "Business Professional")).toBeVisible();
    await pick(bulk, "Business Professional");
    await reason(bulk).fill("Consolidating on one plan");
    const go = bulk.getByRole("button", { name: /^Change plan/ });
    await go.last().click();
    expect(api.count("admin/company-ops/plan")).toBe(0);
    await bulk.getByRole("button", { name: /^Change plan/ }).first().click();
    await expect.poll(() => api.count("admin/company-ops/plan")).toBe(2);
    const sent = api.bodies("admin/company-ops/plan");
    expect(sent.map((body) => body?.uuid).sort()).toEqual([COMPANY.BOLT, COMPANY.DUNE].sort());
    for (const body of sent) {
      expect(body?.plan_uuid).toBe(PLAN.BIZ_PRO);
      expect(body?.reason).toBe("Consolidating on one plan");
    }
  });
});

test.describe("One plan picker: the same badges on the Plans list, in the Add-on form and here", () => {
  const SAMPLE = ["Business Starter", "Business Professional", "Business Partner", "Sell Enterprise", "Business Legacy 2024"];

  test("a plan says the same thing about itself on all three", async ({ page, office }) => {
    /* The Plans list. */
    await office.open("/plans");
    const listEntry = (name: string) =>
      page
        .getByRole("main")
        .locator("tbody tr:visible, li:visible")
        .filter({ has: page.getByText(name, { exact: true }) })
        .first();
    await expect(listEntry("Business Starter")).toBeVisible();
    const onList: Record<string, string[]> = {};
    for (const plan of SAMPLE) onList[plan] = await badgesIn(listEntry(plan));

    /* The Add-on form's per-plan table (not the fax add-on: its rows say "cannot send fax" instead). */
    await office.open("/add-ons");
    const addon = page
      .getByRole("main")
      .locator("tbody tr:visible, li:visible")
      .filter({ has: page.getByText("Call notes", { exact: true }) })
      .first();
    await chooseFromMenu(page, addon, "Edit");
    const form = drawer(page);
    const tableRow = (name: string) => form.getByRole("listitem").filter({ hasText: name }).first();
    await expect(tableRow("Business Starter")).toBeVisible();
    const inForm: Record<string, string[]> = {};
    for (const plan of SAMPLE) inForm[plan] = await badgesIn(tableRow(plan));

    /* The plan change. */
    const { manage } = await openPlanTab(page, office, "Acme Dental Group");
    await manage.getByRole("checkbox", { name: /deactivated/i }).check();
    const inPicker: Record<string, string[]> = {};
    for (const plan of SAMPLE) inPicker[plan] = await badgesIn(option(manage, plan));

    expect(inForm, "the Add-on form's table against the Plans list").toEqual(onList);
    expect(inPicker, "the plan change's picker against the Plans list").toEqual(onList);
    /* And they are not all empty. */
    expect(onList["Business Partner"]).toEqual(expect.arrayContaining(["Active", "Not shown", "hidden", "No fax rate card"]));
    expect(onList["Business Legacy 2024"]).toEqual(expect.arrayContaining(["Deactivated", "Not shown"]));
  });
});

test.describe("Change plan - at every width", () => {
  test("the page never scrolls sideways, nothing is cut off, and the picker scrolls inside the drawer", async ({ page, office }, testInfo) => {
    const { manage } = await openPlanTab(page, office, "Acme Dental Group");
    await pick(manage, "Business Starter");
    await reason(manage).fill("Asked to move down for the winter");
    await atEveryWidth(page, office, testInfo, "change plan", {
      clipped: "assert",
      within: "#drawer-example.translate-x-0",
      check: async () => {
        await change(manage).scrollIntoViewIfNeeded();
        await expect(change(manage)).toBeInViewport();
        await expect(option(manage, "Business Starter").getByRole("radio")).toBeChecked();
      },
    });
  });
});
