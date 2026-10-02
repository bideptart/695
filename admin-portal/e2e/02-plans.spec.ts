import { PLAN } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { chooseRowAction, expect, rowWith, test } from "./support/session";

/*
 * Plans - the list as it is today (ffa400d5).
 *
 * These pin what the screen does now, so a change to it is seen. What the
 * list is MEANT to say (Active / Deactivated, on the pricing page or not and
 * why, the Pricing page view, a notice before a status change) is in
 * 10-plans-what-they-must-say.spec.ts, pending until that work merges - at
 * which point the wording pinned here (the "Inactive" label, the column
 * heads) is replaced by that spec's and this file's first test goes.
 */

const table = (page: import("@playwright/test").Page) => page.getByRole("main").locator("table").first();

test.describe("Plans list (today)", () => {
  test("lists every plan with its seats, trial, monthly cost and status", async ({ page, office }) => {
    const api = await office.open("/plans");

    const starter = rowWith(table(page), "Business Starter");
    await expect(starter).toContainText("25");
    await expect(starter).toContainText("No trial");
    await expect(starter).toContainText("17.35");
    await expect(starter).toContainText("Active");

    const professional = rowWith(table(page), "Business Professional");
    await expect(professional).toContainText("Unlimited");
    await expect(professional).toContainText("14 Days");
    await expect(professional).toContainText("27.4");

    await expect(rowWith(table(page), "Business Legacy 2024")).toContainText("Inactive");
    await expect(table(page).locator("tbody tr")).toHaveCount(9);
    await expect(page.getByText("Total: 9")).toBeVisible();

    /* One request for the list, with the page and the limit and no filter. */
    expect(api.count("admin/plan/list")).toBe(1);
    expect(api.lastBody("admin/plan/list")).toMatchObject({ page: 1, limit: 25 });
  });

  test("the cost dialog prints the plan's own figures", async ({ page, office }) => {
    await office.open("/plans");
    const professional = rowWith(table(page), "Business Professional");
    /* The eye beside the cost: a div with a click handler and no name. */
    await professional.locator("td").nth(4).locator("div.cursor-pointer").click();
    const dialog = page.getByText("Monthly Cost").locator("xpath=ancestor::div[3]");
    await expect(dialog).toContainText("$27.40");
    await expect(page.getByText("$263.04").first()).toBeVisible();
  });

  test("Deactivate changes the plan's status on the server and the row follows", async ({ page, office }) => {
    const api = await office.open("/plans");
    const starter = rowWith(table(page), "Business Starter");
    await chooseRowAction(starter, "Deactivate");

    await expect.poll(() => api.count("admin/plan/change-status")).toBe(1);
    expect(api.to("admin/plan/change-status")[0]).toMatchObject({ method: "PUT", path: `admin/plan/change-status/${PLAN.BIZ_STARTER}/D` });
    await expect(rowWith(table(page), "Business Starter")).toContainText("Inactive");

    /* And back. */
    await chooseRowAction(rowWith(table(page), "Business Starter"), "Activate");
    await expect.poll(() => api.count("admin/plan/change-status")).toBe(2);
    expect(api.to("admin/plan/change-status")[1].path).toBe(`admin/plan/change-status/${PLAN.BIZ_STARTER}/A`);
    await expect(rowWith(table(page), "Business Starter")).toContainText("Active");
  });

  test("searching asks the server once for the words typed, not once a letter", async ({ page, office }) => {
    const api = await office.open("/plans");
    await expect(table(page).locator("tbody tr")).toHaveCount(9);
    await page.getByRole("button", { name: "Search" }).click();
    const before = api.count("admin/plan/list");

    await page.getByPlaceholder("Search").pressSequentially("support", { delay: 40 });
    await expect(table(page).locator("tbody tr")).toHaveCount(2);
    await expect(rowWith(table(page), "Support Essentials")).toBeVisible();

    const asked = api.to("admin/plan/list").slice(before);
    expect(asked.map((call) => call.body?.search)).toEqual(["support"]);
  });

  test("a plan's name opens that plan's details", async ({ page, office }) => {
    await office.open("/plans");
    await rowWith(table(page), "Sell Essentials").getByText("Sell Essentials").click();
    await expect(page).toHaveURL(new RegExp(`/company-plan-details/${PLAN.SELL_ESSENTIALS}$`));
    await expect(page.getByRole("main").getByText("Plan Details")).toBeVisible();
    await expect(page.getByRole("main").getByText("Sell Essentials")).toBeVisible();
    await expect(page.getByText("$42.75")).toBeVisible();
  });

  test("no plans at all: the table says so", async ({ page, office }) => {
    await office.open("/plans", { empty: true });
    await expect(page.getByText("No Result Found!")).toBeVisible();
    await expect(table(page).locator("tbody tr")).toHaveCount(0);
  });

  test("the server fails: the table says it could not load, and Try again asks again", async ({ page, office }) => {
    office.allowConsole(/status of 500/);
    const api = await office.open("/plans", { fails: true });
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toContainText("Unable to load this data right now.");
    const before = api.count("admin/plan/list");
    await alert.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => api.count("admin/plan/list")).toBe(before + 1);
  });

  test("at phone, tablet, laptop and wide widths the page never scrolls sideways", async ({ page, office }, testInfo) => {
    await office.open("/plans");
    await expect(table(page).locator("tbody tr")).toHaveCount(9);
    await atEveryWidth(page, office, testInfo, "plans list", {
      clipped: "record",
      check: async () => {
        /* The table is wider than a phone; it must scroll in its own box. */
        const box = await table(page).evaluate((el) => {
          const scroller = el.parentElement as HTMLElement;
          return { scrolls: getComputedStyle(scroller).overflowX, right: scroller.getBoundingClientRect().right, window: window.innerWidth };
        });
        expect(["auto", "scroll"]).toContain(box.scrolls);
        expect(box.right).toBeLessThanOrEqual(box.window);
      },
    });
  });
});
