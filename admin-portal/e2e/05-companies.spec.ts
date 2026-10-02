import { COMPANY, PLAN, dayFromNow } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { drawer, expect, rowWith, test } from "./support/session";

/*
 * Companies -> a company -> the Manage drawer, and its Plan Details, as they
 * are today (ffa400d5).
 *
 * What these screens are meant to become - a plan picker with the Plans
 * list's badges, what the company holds, its next bill - is in
 * 13-company-plan-what-it-must-show.spec.ts.
 */

type Page = import("@playwright/test").Page;
const table = (page: Page) => page.getByRole("main").locator("table").first();

const openManage = async (page: Page, company: string) => {
  await expect(table(page).locator("tbody tr")).toHaveCount(5);
  await rowWith(table(page), company).getByRole("button", { name: "Manage" }).click();
  const manage = drawer(page);
  await expect(manage.getByRole("heading", { name: company })).toBeVisible();
  return manage;
};

test.describe("Companies list (today)", () => {
  test("lists every company with its plan, cycle, status, seats and wallet", async ({ page, office }) => {
    const api = await office.open("/companies");
    const acme = rowWith(table(page), "Acme Dental Group");
    await expect(acme).toContainText("Active");
    await expect(acme).toContainText("Business Professional");
    await expect(acme).toContainText("Monthly");
    await expect(acme).toContainText("($27.4)");
    await expect(acme).toContainText("$250.40");
    await expect(acme).toContainText(dayFromNow(18));

    await expect(rowWith(table(page), "Cedar Support Co")).toContainText("Trial");
    await expect(rowWith(table(page), "Dune Outbound")).toContainText("Expired");
    await expect(rowWith(table(page), "Dune Outbound")).toContainText("Overdue");
    await expect(rowWith(table(page), "Bolt Logistics")).toContainText("Yearly");

    expect(api.count("admin/company/list")).toBe(1);
  });

  test("searching asks the server once for the words typed", async ({ page, office }) => {
    const api = await office.open("/companies");
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
    const before = api.count("admin/company/list");
    await page.getByPlaceholder("Company name or user email").pressSequentially("bolt", { delay: 40 });
    await expect(table(page).locator("tbody tr")).toHaveCount(1);
    expect(api.to("admin/company/list").slice(before).map((call) => call.body?.search)).toEqual(["bolt"]);
  });

  test("at phone, tablet, laptop and wide widths the page never scrolls sideways", async ({ page, office }, testInfo) => {
    await office.open("/companies");
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
    await atEveryWidth(page, office, testInfo, "companies list", { clipped: "record" });
  });
});

test.describe("Manage a company (today)", () => {
  test("the drawer opens on the company: its plan, seats, end date and wallet", async ({ page, office }) => {
    const api = await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    await expect(manage.locator("dl")).toContainText("Business Professional");
    await expect(manage.locator("dl")).toContainText("12");
    await expect(manage.locator("dl")).toContainText(dayFromNow(18));
    await expect(manage.locator("dl")).toContainText("(18d left)");
    await expect(manage.locator("dl")).toContainText("$250.40");
    for (const tab of ["Status", "Plan", "Validity", "Funds", "History"]) {
      await expect(manage.getByRole("button", { name: tab, exact: true })).toBeVisible();
    }
    expect(api.to("admin/company-ops/history").map((call) => call.path)).toEqual([`admin/company-ops/history/${COMPANY.ACME}`]);
  });

  test("a plan change needs a reason and a second click, and posts to admin/company-ops/plan", async ({ page, office }) => {
    const api = await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    await manage.getByRole("button", { name: "Plan", exact: true }).click();

    /* The select opens on the plan the company is on; pick another. */
    const picker = manage.getByRole("button", { name: /Business phone · Professional · Business Professional/ });
    await picker.click();
    /* Only active plans are offered. */
    await expect(manage.getByRole("menuitem").filter({ hasText: "Business Legacy 2024" })).toHaveCount(0);
    await manage.getByRole("menuitem").filter({ hasText: "Business Starter" }).click();

    const change = manage.getByRole("button", { name: "Change plan" });
    await expect(change).toBeDisabled();
    await manage.getByPlaceholder("Reason for this change").fill("Asked to move down for the winter");
    await expect(change).toBeEnabled();
    await change.click();

    /* Nothing is sent on the first click: the drawer says what it will do. */
    await expect(manage.getByText("Move Acme Dental Group to Business Starter with 12 seats?")).toBeVisible();
    expect(api.count("admin/company-ops/plan")).toBe(0);

    await manage.getByRole("button", { name: "Change plan" }).click();
    await expect.poll(() => api.count("admin/company-ops/plan")).toBe(1);
    expect(api.to("admin/company-ops/plan")[0]).toMatchObject({
      method: "POST",
      path: "admin/company-ops/plan",
      body: { uuid: COMPANY.ACME, plan_uuid: PLAN.BIZ_STARTER, licenses: 12, reason: "Asked to move down for the winter" },
    });
    /* The drawer's summary follows what the server answered. */
    await expect(manage.locator("dl")).toContainText("Business Starter");
  });

  test("more seats than the plan holds cannot be sent", async ({ page, office }) => {
    const api = await office.open("/companies");
    const manage = await openManage(page, "Bolt Logistics");
    await manage.getByRole("button", { name: "Plan", exact: true }).click();
    /* Bolt is on a deactivated plan, so nothing is chosen until one is picked. */
    await manage.getByRole("button", { name: "Select plan" }).click();
    await manage.getByRole("menuitem").filter({ hasText: "Business Starter" }).click();
    await expect(manage.getByText("This plan holds up to 25 seats.")).toBeVisible();
    await manage.getByPlaceholder("Reason for this change").fill("Trying to move forty seats onto a plan for 25");
    await expect(manage.getByRole("button", { name: "Change plan" })).toBeDisabled();
    expect(api.count("admin/company-ops/plan")).toBe(0);
  });

  test("History lists what administrators did, who and why", async ({ page, office }) => {
    await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    await manage.getByRole("button", { name: "History", exact: true }).click();
    await expect(manage.getByText("Funds added")).toBeVisible();
    await expect(manage.getByText("$225.40 → $250.40")).toBeVisible();
    await expect(manage.getByText("Plan changed")).toBeVisible();
    await expect(manage.getByText("Business Professional · 12 seats")).toBeVisible();
    await expect(manage.getByText(/ops\.lead@backoffice\.test\.invalid · Goodwill credit after the outage/)).toBeVisible();
  });

  test("a suspended company says who suspended it and why", async ({ page, office }) => {
    await office.open("/companies");
    const manage = await openManage(page, "Ember Clinic");
    await expect(manage.getByText("Suspended", { exact: true })).toBeVisible();
    await expect(manage.getByText(/Card declined twice/)).toBeVisible();
  });

  test("with the drawer open the page never scrolls sideways, at any width", async ({ page, office }, testInfo) => {
    await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    await manage.getByRole("button", { name: "Plan", exact: true }).click();
    await expect(manage.getByPlaceholder("Reason for this change")).toBeVisible();
    await atEveryWidth(page, office, testInfo, "manage drawer - plan", { clipped: "record", within: "#drawer-example.translate-x-0" });
  });
});

test.describe("A company's Plan Details (today)", () => {
  test("from the list: the company opens on its dashboard, and Plan Details shows the plan it is on", async ({ page, office }) => {
    const api = await office.open("/companies");
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
    await rowWith(table(page), "Acme Dental Group").getByText("Acme Dental Group").click();
    await expect(page).toHaveURL(new RegExp(`/company-info/${COMPANY.ACME}/dashboard$`));

    await page.getByRole("link", { name: "Plan Details" }).click();
    await expect(page).toHaveURL(new RegExp(`/company-info/${COMPANY.ACME}/plan-details$`));

    const details = page.locator("ul[role='list']").first();
    await expect(details.locator("li").filter({ hasText: /^Plan/ }).first()).toContainText("Business Professional");
    await expect(details.locator("li").filter({ hasText: "Plan Cost" })).toContainText("$27.4 / mo");
    await expect(details.locator("li").filter({ hasText: "Plan Start Date" })).toContainText(dayFromNow(-12));
    await expect(details.locator("li").filter({ hasText: "Plan Renewal Date" })).toContainText(dayFromNow(18));
    await expect(details.locator("li").filter({ hasText: "Licenses" })).toContainText("12");

    expect(api.to("admin/company/info").map((call) => call.path)).toContain(`admin/company/info/${COMPANY.ACME}`);
  });

  test("at phone, tablet, laptop and wide widths the page never scrolls sideways", async ({ page, office }, testInfo) => {
    await office.open(`/company-info/${COMPANY.ACME}/plan-details`);
    await expect(page.getByText("Plan Renewal Date")).toBeVisible();
    await atEveryWidth(page, office, testInfo, "company plan details", { clipped: "record", within: "body" });
  });
});
