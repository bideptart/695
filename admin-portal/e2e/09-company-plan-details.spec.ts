import { COMPANY, dayOnScreen } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { expect, test, type Office } from "./support/session";

/*
 * A company's Plan Details (docs/BACK-OFFICE-PLANS.md, section C):
 *
 *   what the company is on: plan, line, cycle, price it bought at, renews on,
 *   status, trial or not, seats; what it holds (each add-on: quantity, price,
 *   status, ends on); what it will be billed next (plan, each add-on, total,
 *   before tax); a plan change or cancellation that is waiting; the last
 *   actions administrators took on it.
 *
 * The standing rule this page is most likely to break: a part the server
 * could not work out is null, and null is said in words - "not set", a dash -
 * NEVER as 0. And a part the server could not READ (named in the answer's
 * `unread`) is not the same as there being none. The mock's companies are
 * chosen for it:
 *
 *   Acme   everything known
 *   Bolt   on a deactivated plan; price bought at, plan amount and total null
 *   Cedar  a trial; an add-on with no price; a downgrade waiting; history null
 *   Dune   expired; a cancellation waiting
 */

type Page = import("@playwright/test").Page;
type Loc = ReturnType<Page["locator"]>;


/** The part of the page under a heading: its nearest section. */
const part = (page: Page, heading: RegExp): Loc => page.locator("section").filter({ has: page.getByRole("heading", { name: heading }) }).last();
const terms = (page: Page) => part(page, /plan and its terms|the plan$/i);
const holds = (page: Page) => part(page, /holds/i);
const nextBill = (page: Page) => part(page, /next bill/i);
const waiting = (page: Page) => part(page, /waiting/i);
const actions = (page: Page) => part(page, /administrator actions|history/i);

/** A term of the plan: the value printed beside a label. */
const term = (page: Page, label: RegExp) => terms(page).locator("dt").filter({ hasText: label }).first().locator("xpath=..");

const openDetails = async (page: Page, office: Office, company: string, options = {}) => {
  const api = await office.open(`/company-info/${company}/plan-details`, options);
  await expect(page.getByRole("heading", { name: /plan details/i })).toBeVisible();
  await expect(terms(page).locator("dt").first()).toBeVisible();
  return api;
};

/* No amount of nought, in any spelling, in a part of the page. */
const expectNoZeroAmount = async (where: Loc) => {
  const text = (await where.innerText()).replace(/\s+/g, " ");
  expect(text, `a zero amount in: ${text}`).not.toMatch(/\$\s?0(\.0+)?(?![\d.])/);
};

test.describe("Plan Details - what the company is on", () => {
  test("its plan, product line, cycle, the price it bought at, when it renews, status, trial and seats", async ({ page, office }) => {
    const api = await openDetails(page, office, COMPANY.ACME);
    await expect(term(page, /^Plan$/)).toContainText("Business Professional");
    await expect(term(page, /line/i)).toContainText("Business phone");
    await expect(term(page, /cycle/i)).toContainText(/monthly/i);
    await expect(term(page, /bought at/i)).toContainText("$24.65");
    await expect(term(page, /renews/i)).toContainText(dayOnScreen(18));
    await expect(term(page, /status/i)).toContainText("Active");
    await expect(term(page, /trial/i)).toContainText(/not a trial|no/i);
    await expect(term(page, /seats/i)).toContainText("12");

    /* Asked for once, for this company, by the id in the address. */
    expect(api.bodies("admin/company-ops/overview")).toEqual([{ company_uuid: COMPANY.ACME }]);
  });

  test("a company on a deactivated plan: the plan is named and said to be deactivated", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.BOLT);
    await expect(term(page, /^Plan$/)).toContainText("Business Legacy 2024");
    await expect(term(page, /^Plan$/)).toContainText(/deactivated/i);
    await expect(term(page, /cycle/i)).toContainText(/yearly|annual/i);
  });

  test("a trial says it is one, and when it ends", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.CEDAR);
    await expect(term(page, /^Trial$/)).toContainText(/on a trial|yes/i);
    await expect(terms(page)).toContainText(dayOnScreen(5));
    await expect(term(page, /line/i)).toContainText("Support");
  });

  test("a suspended company says Suspended, not only what is stored", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.EMBER);
    await expect(term(page, /status/i)).toContainText("Suspended");
  });
});

test.describe("Plan Details - what the company holds", () => {
  test("each add-on with its quantity, price, status and end date", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.ACME);
    const row = (name: string) => holds(page).locator("div, tr, li").filter({ hasText: name }).last();
    await expect(holds(page)).toContainText("Paper-free fax");

    const pool = row("International calling pool");
    await expect(pool).toContainText("11");
    await expect(pool).toContainText("$13.80");
    await expect(pool).toContainText("Active");

    const notes = row("Call notes");
    await expect(notes).toContainText("4");
    await expect(notes).toContainText("$11.00");
    await expect(notes).toContainText(/cancelled/i);
    await expect(notes).toContainText(dayOnScreen(18));

    /* One the plan includes says so, and is not priced as if it were charged. */
    await expect(row("Paper-free fax")).toContainText(/included/i);
  });

  test("holding nothing is said; it is not a blank", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.BOLT);
    await expect(holds(page)).toContainText(/no add-ons|holds nothing|none/i);
  });
});

test.describe("Plan Details - the next bill", () => {
  test("the plan, each add-on and the total, before tax", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.ACME);
    const bill = nextBill(page);
    await expect(bill).toContainText(/before tax/i);
    await expect(bill).toContainText("$271.15");
    await expect(bill).toContainText("International calling pool");
    await expect(bill).toContainText("$151.80");
    await expect(bill).toContainText("$422.95");
    /* The included add-on is on the bill and costs nothing - said in words. */
    await expect(bill).toContainText("Paper-free fax");
    await expectNoZeroAmount(bill);
  });

  test("an amount the server could not work out is said in words - never as 0", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.BOLT);
    await expectNoZeroAmount(nextBill(page));
    await expectNoZeroAmount(terms(page));
    await expect(nextBill(page)).toContainText(/not set|could not be worked out|not known|—|–/i);
    await expect(term(page, /bought at/i)).toContainText(/not set|not known|—|–/i);
    await expect(term(page, /bought at/i)).not.toContainText("$");
  });

  test("an add-on with no price: its line and the total say so, and no figure is made up", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.CEDAR);
    const bill = nextBill(page);
    await expect(bill).toContainText("$94.80");
    await expectNoZeroAmount(bill);
    await expectNoZeroAmount(holds(page));
    /* The plan's amount is not passed off as the total. */
    const total = bill.locator("div, tr, li").filter({ hasText: /total/i }).last();
    await expect(total).not.toContainText("$");
    await expect(holds(page)).toContainText(/not set|—|–/i);
  });
});

test.describe("Plan Details - what is waiting, and what administrators did", () => {
  test("a plan change that is waiting: to which plan, and when", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.CEDAR);
    await expect(waiting(page)).toContainText("Business Starter");
    await expect(waiting(page)).toContainText(/downgrade|plan change/i);
    await expect(waiting(page)).toContainText(dayOnScreen(5));
  });

  test("a cancellation that is waiting is said as one", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.DUNE);
    await expect(waiting(page)).toContainText(/cancel/i);
  });

  test("the last actions administrators took: what, who, when", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.ACME);
    await expect(actions(page)).toContainText("ops.lead@backoffice.test.invalid");
    await expect(actions(page)).toContainText("Goodwill credit after the outage");
    await expect(actions(page)).toContainText("Plan changed to Business Professional, 12 seats");
    await expect(actions(page)).toContainText(dayOnScreen(-3));
  });

  test("no actions yet, and a list the server could not read, are two different sentences", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.BOLT);
    const none = (await actions(page).innerText()).replace(/\s+/g, " ");
    await openDetails(page, office, COMPANY.CEDAR);
    const unread = (await actions(page).innerText()).replace(/\s+/g, " ");
    expect(unread).not.toBe(none);
    expect(none).toMatch(/no administrator|nothing|none|yet/i);
  });
});

test.describe("Plan Details - could not be read is not none", () => {
  test("a waiting request the server could not read is not printed as nothing waiting", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.ACME, { overview: { [COMPANY.ACME]: { pending_request: null, unread: ["pending_request"] } } });
    await expect(waiting(page)).toContainText(/could not be read/i);
    await expect(waiting(page)).not.toContainText(/no plan change or cancellation is waiting/i);
  });

  test("with nothing unread, nothing waiting is said as nothing waiting", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.ACME);
    await expect(waiting(page)).toContainText(/no plan change or cancellation is waiting/i);
  });

  test("held add-ons the server could not read are not printed as holding none", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.ACME, { overview: { [COMPANY.ACME]: { addons: null, unread: ["addons"] } } });
    await expect(holds(page)).toContainText(/could not/i);
    await expect(holds(page)).not.toContainText(/holds no add-ons/i);
  });

  test("the next bill's add-on lines the server could not read are said so, and the total is not made up", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.ACME, {
      overview: { [COMPANY.ACME]: { next_bill: { plan_amount: 271.15, addons: null, addons_amount: null, total: null }, unread: ["next_bill.addons"] } },
    });
    await expect(nextBill(page)).toContainText("$271.15");
    await expect(nextBill(page)).toContainText(/could not be read/i);
    await expectNoZeroAmount(nextBill(page));
    const total = nextBill(page).locator("div, tr, li").filter({ hasText: /total/i }).last();
    await expect(total).not.toContainText("$");
  });

  test("a company with no plan at all says so", async ({ page, office }) => {
    await openDetails(page, office, COMPANY.ACME, { overview: { [COMPANY.ACME]: { plan: null, next_bill: { plan_amount: null, addons: [], addons_amount: 0, total: null }, unread: [] } } });
    await expect(term(page, /^Plan$/)).toContainText(/no plan/i);
  });
});

test.describe("Plan Details - the company's own fax lines", () => {
  test("are listed on the page, asked for by this company only", async ({ page, office }) => {
    const api = await openDetails(page, office, COMPANY.ACME);
    const fax = page.locator("section, div").filter({ has: page.getByRole("heading", { name: /^fax lines$/i }) }).last();
    await expect(fax).toContainText("+12125550141");
    await expect(fax).toContainText("+12125550142");
    await expect(fax).not.toContainText("+13105550177");
    await expect.poll(() => api.count("admin/fax/lines")).toBeGreaterThan(0);
    for (const body of api.bodies("admin/fax/lines")) expect(body).toMatchObject({ company_uuid: COMPANY.ACME });
    /* The carrier is never asked for a list. */
    expect(api.count("admin/fax/lines/carrier")).toBe(0);
  });
});

test.describe("Plan Details - against a server without the additions, and when it fails", () => {
  test("a server without the overview: the page still shows the plan it has, says once what is missing, and prints no $0", async ({ page, office }) => {
    office.allowConsole(/status of 404/);
    const api = await office.open(`/company-info/${COMPANY.ACME}/plan-details`, { serverWithoutAdditions: true });
    await expect(page.getByRole("heading", { name: /plan details/i })).toBeVisible();
    await expect(terms(page)).toContainText("Business Professional");
    await expect(terms(page)).toContainText(dayOnScreen(18));
    await expect(page.getByRole("main").or(page.locator("body")).first()).toContainText(/server update|does not have|not yet/i);
    const whole = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    expect(whole).not.toMatch(/\$\s?0(\.0+)?(?![\d.])/);
    /* The administrator actions are on the server today, on their own route. */
    await expect(actions(page)).toContainText("Goodwill credit after the outage");
    expect(api.count("admin/company-ops/history")).toBeGreaterThan(0);
  });

  test("a server that fails: said, with a way to try again - and no figure in its place", async ({ page, office }) => {
    office.allowConsole(/status of 500/);
    const api = await office.open(`/company-info/${COMPANY.ACME}/plan-details`, { fails: ["admin/company-ops/overview", "admin/fax/lines"] });
    await expect(page.getByRole("heading", { name: /plan details/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /try again/i }).first()).toBeVisible();
    const whole = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    expect(whole).not.toMatch(/\$\s?0(\.0+)?(?![\d.])/);
    const before = api.count("admin/company-ops/overview");
    await page.getByRole("button", { name: /try again/i }).first().click();
    await expect.poll(() => api.count("admin/company-ops/overview")).toBeGreaterThan(before);
  });
});

test.describe("Plan Details - at every width", () => {
  test("the page never scrolls sideways and nothing is cut off out of reach", async ({ page, office }, testInfo) => {
    await openDetails(page, office, COMPANY.ACME);
    await expect(nextBill(page)).toContainText("$422.95");
    await atEveryWidth(page, office, testInfo, "company plan details (new)", {
      clipped: "assert",
      within: "body",
      check: async () => {
        await expect(terms(page)).toContainText("Business Professional");
      },
    });
  });

  test("on a phone the plan's terms are readable: each label beside its value, in the window", async ({ page, office }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openDetails(page, office, COMPANY.ACME);
    const box = await terms(page).boundingBox();
    expect(box!.width, "the plan's terms are given most of a phone's width").toBeGreaterThan(300);
    await expect(term(page, /seats/i)).toContainText("12");
  });
});
