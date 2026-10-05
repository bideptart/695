import { PLAN } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { chooseFromMenu, expect, planLineOnList, saysAnywhere, test } from "./support/session";

/*
 * Plans (docs/BACK-OFFICE-PLANS.md, section A): the list that says of every
 * plan, at a glance, Active / Deactivated, on the pricing page or not and
 * why, its product line, prices, seats, companies, fax rate card and add-ons;
 * the filters; the Pricing page view; and the notice before a status change.
 *
 * A plan is found by its name wherever the screen draws it - a table row on a
 * wide window, a card on a narrow one - so the same test holds at every width.
 */

type Page = import("@playwright/test").Page;


/** The row or card of one plan, whichever the width draws. */
const planEntry = (page: Page, name: string) =>
  page
    .getByRole("main")
    .locator("tbody tr:visible, li:visible")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();

const openPlans = async (page: Page, office: import("./support/session").Office, options = {}) => {
  const api = await office.open("/plans", options);
  await expect(planEntry(page, "Business Starter")).toBeVisible();
  return api;
};

/** A row's action, by name, from whatever menu the row carries. */
const rowAction = (page: Page, name: string, action: string) => chooseFromMenu(page, planEntry(page, name), action);

test.describe("Plans list - what every plan says at a glance", () => {
  test("Active or Deactivated, and on the pricing page or not - with the reason", async ({ page, office }) => {
    await openPlans(page, office);

    const starter = planEntry(page, "Business Starter");
    await expect(starter).toContainText("Active");
    await expect(starter).toContainText("On the pricing page");
    await expect(starter).not.toContainText("Deactivated");

    const legacy = planEntry(page, "Business Legacy 2024");
    await expect(legacy).toContainText("Deactivated");
    await expect(legacy).toContainText("Not shown");
    await expect(legacy).toContainText(/deactivated/);

    const partner = planEntry(page, "Business Partner");
    await expect(partner).toContainText("Active");
    await expect(partner).toContainText("Not shown");
    await expect(partner).toContainText(/hidden/i);
  });

  test("a plan the server says has no price says so", async ({ page, office }) => {
    /* The admin API answers { shown: true, reason: "no price" } for a plan the
       signed-out list returns but no card could print a price for. */
    await openPlans(page, office);
    const advanced = planEntry(page, "Support Advanced");
    await expect(advanced).toContainText(/no price/i);
    /* And its price is said in words, never as $0. */
    await expect(advanced).toContainText(/not set/i);
    await expect(advanced).not.toContainText("$0");
  });

  test("its product line, monthly and annual price and seats", async ({ page, office }) => {
    await openPlans(page, office);
    const starter = planEntry(page, "Business Starter");
    /* The line is the heading of the plan's group (a39c2a7d); it was a column of every row. */
    expect(await planLineOnList(starter)).toBe("Business phone");
    await expect(starter).toContainText("$17.35");
    /* The annual price is what a year is charged at: the discounted one. */
    await expect(starter).toContainText("$166.56");
    await expect(starter).toContainText(/25/);

    expect(await planLineOnList(planEntry(page, "Support Essentials"))).toBe("Support");
    expect(await planLineOnList(planEntry(page, "Contact Centre Classic"))).toBe("Contact centre");
    expect(await planLineOnList(planEntry(page, "Sell Enterprise"))).toBe("Sell");
    await expect(planEntry(page, "Sell Enterprise")).toContainText(/quot/i);
    await expect(planEntry(page, "Business Professional")).toContainText(/unlimited/i);
  });

  test("how many companies are on it, whether it has a fax rate card, and its add-ons in one line", async ({ page, office }) => {
    await openPlans(page, office);
    await expect(planEntry(page, "Business Professional")).toContainText(/2 companies/);
    await expect(planEntry(page, "Business Legacy 2024")).toContainText(/1 company/);
    await expect(planEntry(page, "Business Starter")).toContainText(/no company/i);

    await expect(planEntry(page, "Business Partner")).toContainText(/no fax rate card/i);
    await expect(planEntry(page, "Business Starter")).toContainText(/fax rate card/i);
    await expect(planEntry(page, "Business Starter")).not.toContainText(/no fax rate card/i);

    /* fax is Included on Professional, sold at Starter's own price, not sold on Partner. */
    await expect(planEntry(page, "Business Professional")).toContainText(/1 included/);
    await expect(planEntry(page, "Business Partner")).toContainText(/1 not sold/);
    await expect(planEntry(page, "Sell Essentials")).toContainText(/1 included.*1 not sold/);
    /* The compact row (a39c2a7d) counts what is sold at either price as "sold";
       which of them are at the plan's own price is the cell's tooltip. */
    await expect(planEntry(page, "Business Starter")).toContainText(/\d+ sold/);
    expect(await saysAnywhere(planEntry(page, "Business Starter"))).toMatch(/1 own price/);
  });

  test("filters for those states narrow the list", async ({ page, office }) => {
    await openPlans(page, office);
    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: "Deactivated" });
    await expect(planEntry(page, "Business Legacy 2024")).toBeVisible();
    await expect(planEntry(page, "Business Starter")).toHaveCount(0);

    await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ index: 0 });
    await page.getByRole("combobox", { name: "Pricing page", exact: true }).selectOption({ label: "Not shown" });
    await expect(planEntry(page, "Business Legacy 2024")).toBeVisible();
    await expect(planEntry(page, "Business Partner")).toBeVisible();
    await expect(planEntry(page, "Business Starter")).toHaveCount(0);

    await page.getByRole("combobox", { name: "Pricing page", exact: true }).selectOption({ index: 0 });
    await page.getByRole("combobox", { name: "Product line", exact: true }).selectOption({ label: "Support" });
    await expect(planEntry(page, "Support Essentials")).toBeVisible();
    await expect(planEntry(page, "Support Advanced")).toBeVisible();
    await expect(planEntry(page, "Sell Essentials")).toHaveCount(0);
    await expect(planEntry(page, "Contact Centre Classic")).toHaveCount(0);
  });
});

test.describe("Plans list - what a row opens", () => {
  test("a plan's name opens that plan's details", async ({ page, office }) => {
    await openPlans(page, office);
    await planEntry(page, "Sell Essentials").getByRole("button", { name: "Sell Essentials", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/company-plan-details/${PLAN.SELL_ESSENTIALS}$`));
    await expect(page.getByRole("main").getByText("Plan Details")).toBeVisible();
    await expect(page.getByRole("main").getByText("Sell Essentials")).toBeVisible();
    await expect(page.getByText("$42.75")).toBeVisible();
  });

  test("View prices prints every billing cycle's own figures", async ({ page, office }) => {
    await openPlans(page, office);
    await rowAction(page, "Business Professional", "View prices");
    const prices = page.locator(".fixed.inset-0").filter({ hasText: "Prices of Business Professional" }).last();
    await expect(prices).toContainText("$27.40");
    await expect(prices).toContainText("$328.80");
    await expect(prices).toContainText("$263.04");
    /* A cycle nobody priced is charged nothing it can name: said in words. */
    /* (Since 2213ea71 a three-month cycle is "Every 3 months", the tenant portal's words; it was "Quarterly".) */
    await expect(prices.getByRole("row").filter({ hasText: "Every 3 months" })).toContainText(/not set/i);
    await expect(prices.getByRole("row").filter({ hasText: "Annual" })).toContainText("$263.04");
  });

  /* Was pending until a39c2a7d: the dialog printed "List price $0.00" for the two cycles nobody priced. */
  test("View prices never prints $0.00 for a cycle nobody priced", async ({ page, office }) => {
    await openPlans(page, office);
    await rowAction(page, "Business Professional", "View prices");
    const prices = page.locator(".fixed.inset-0").filter({ hasText: "Prices of Business Professional" }).last();
    await expect(prices).toContainText("$27.40");
    await expect(prices).not.toContainText("$0.00");
    for (const cycle of ["Every 3 months", "Every 6 months"]) {
      const row = prices.getByRole("row").filter({ hasText: cycle });
      await expect(row).toContainText(/not set/i);
      await expect(row).not.toContainText("$");
    }
  });

  test("finding a plan narrows what was read; the server is not asked again", async ({ page, office }) => {
    const api = await openPlans(page, office);
    const before = api.count("admin/plan/list");
    await page.getByRole("main").getByRole("searchbox").first().pressSequentially("support", { delay: 30 });
    await expect(planEntry(page, "Support Essentials")).toBeVisible();
    await expect(planEntry(page, "Business Starter")).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(api.count("admin/plan/list")).toBe(before);
  });

  test("the plan list is read once, with a page and a limit", async ({ page, office }) => {
    const api = await openPlans(page, office);
    await page.waitForTimeout(300);
    expect(api.bodies("admin/plan/list")).toEqual([{ page: 1, limit: 200 }]);
  });
});

test.describe("Plans - what the server could not read", () => {
  test("a count the server could not read is said so - not printed as no company", async ({ page, office }) => {
    await openPlans(page, office, { couldNotRead: ["plan.companies"] });
    const professional = planEntry(page, "Business Professional");
    await expect(professional).toContainText(/not known/i);
    await expect(professional).not.toContainText(/no company/i);
    await expect(professional).not.toContainText(/\d+ compan/);
  });

  test("add-ons the server could not read are said so - not printed as none", async ({ page, office }) => {
    await openPlans(page, office, { couldNotRead: ["plan.addons"] });
    await expect(planEntry(page, "Business Professional")).toContainText(/could not (be )?read/i);
    await expect(planEntry(page, "Business Professional")).not.toContainText(/included/i);
  });

  test("a deactivated plan with companies on it is not offered for deletion", async ({ page, office }) => {
    const api = await openPlans(page, office);
    await rowAction(page, "Business Legacy 2024", "Delete");
    const notice = page.locator(".fixed.inset-0").filter({ hasText: "Business Legacy 2024" }).last();
    await expect(notice).toContainText(/cannot be deleted/i);
    await expect(notice).toContainText(/1 company/);
    await expect(notice.getByRole("button", { name: /delete/i })).toHaveCount(0);
    expect(api.count("admin/plan/delete")).toBe(0);
  });
});

test.describe("Plans - the Pricing page view", () => {
  const openView = async (page: Page, office: import("./support/session").Office) => {
    await openPlans(page, office);
    await page.getByRole("tab", { name: "Pricing page" }).click();
  };
  const line = (page: Page, label: string) => page.getByRole("main").getByRole("region", { name: label, exact: true });

  test("lays the shown plans out per product line, in the public page's order", async ({ page, office }) => {
    await openView(page, office);

    const business = line(page, "Business phone");
    const shown = business.getByRole("list").first().getByRole("listitem");
    await expect(shown).toHaveCount(2);
    await expect(shown.nth(0)).toContainText("Business Starter");
    await expect(shown.nth(1)).toContainText("Business Professional");
    await expect(shown.nth(1)).toContainText("$27.40");

    const sell = line(page, "Sell").getByRole("list").first().getByRole("listitem");
    await expect(sell.nth(0)).toContainText("Sell Essentials");
    await expect(sell.nth(1)).toContainText("Sell Enterprise");
  });

  test("lists the hidden and the deactivated plans underneath, as such", async ({ page, office }) => {
    await openView(page, office);
    const business = line(page, "Business phone");
    const under = business.getByRole("list").last();
    await expect(under.getByRole("listitem").filter({ hasText: "Business Legacy 2024" })).toContainText("Deactivated");
    await expect(under.getByRole("listitem").filter({ hasText: "Business Partner" })).toContainText(/hidden/i);
    /* Neither is among the cards. */
    await expect(business.getByRole("list").first()).not.toContainText("Business Legacy 2024");
    await expect(business.getByRole("list").first()).not.toContainText("Business Partner");
  });

  test("a plan with no price is not laid out as a card the page would print", async ({ page, office }) => {
    await openView(page, office);
    const support = line(page, "Support");
    await expect(support).toContainText("Support Advanced");
    await expect(support.getByRole("listitem").filter({ hasText: "Support Advanced" })).toContainText(/no price/i);
  });

  test("says in words what the public portal does with a line whatever is set here", async ({ page, office }) => {
    await openView(page, office);
    await expect(line(page, "Contact centre")).toContainText(/no tab|never shows|does not carry/i);
  });
});

test.describe("Plans - activate and deactivate say what they will do first", () => {
  test("Deactivate: the pricing page at once, the companies on it nothing until renewal - and nothing is sent until it is confirmed", async ({ page, office }) => {
    const api = await openPlans(page, office);
    await rowAction(page, "Business Professional", "Deactivate");

    const notice = page.getByRole("dialog").or(page.locator(".fixed.inset-0").filter({ hasText: "Business Professional" })).last();
    await expect(notice).toContainText(/Deactivate "Business Professional"\?/);
    await expect(notice).toContainText(/pricing page at once/i);
    await expect(notice).toContainText(/2 companies/);
    await expect(notice).toContainText(/renew/i);
    expect(api.count("admin/plan/change-status")).toBe(0);

    await notice.getByRole("button", { name: "Deactivate", exact: true }).click();
    await expect.poll(() => api.count("admin/plan/change-status")).toBe(1);
    expect(api.to("admin/plan/change-status")[0]).toMatchObject({ method: "PUT", path: `admin/plan/change-status/${PLAN.BIZ_PRO}/D` });
    await expect(planEntry(page, "Business Professional")).toContainText("Deactivated");
  });

  test("backing out of the notice sends nothing", async ({ page, office }) => {
    const api = await openPlans(page, office);
    await rowAction(page, "Business Starter", "Deactivate");
    await page.getByRole("button", { name: /^(Cancel|Close|No)$/ }).last().click();
    await page.waitForTimeout(300);
    expect(api.count("admin/plan/change-status")).toBe(0);
    await expect(planEntry(page, "Business Starter")).toContainText("Active");
  });

  test("Activate says it too", async ({ page, office }) => {
    const api = await openPlans(page, office);
    await rowAction(page, "Business Legacy 2024", "Activate");
    await expect(page.getByText(/Activate "Business Legacy 2024"\?/)).toBeVisible();
    await expect(page.getByText(/pricing page at once/i)).toBeVisible();
    expect(api.count("admin/plan/change-status")).toBe(0);
    await page.getByRole("button", { name: "Activate", exact: true }).click();
    await expect.poll(() => api.to("admin/plan/change-status").map((call) => call.path)).toEqual([`admin/plan/change-status/${PLAN.BIZ_LEGACY}/A`]);
  });
});

test.describe("Plans - against a server without the additions, and when it is empty or failing", () => {
  test("a server without the additions: the list works and says less", async ({ page, office }) => {
    await openPlans(page, office, { serverWithoutAdditions: true });
    /* Status and the pricing page are still said - worked out from the plan's own columns. */
    await expect(planEntry(page, "Business Legacy 2024")).toContainText("Deactivated");
    await expect(planEntry(page, "Business Legacy 2024")).toContainText("Not shown");
    await expect(planEntry(page, "Business Partner")).toContainText("Not shown");
    await expect(planEntry(page, "Business Starter")).toContainText("On the pricing page");
    /* What only the additions can say is not invented. */
    await expect(planEntry(page, "Business Professional")).not.toContainText(/compan/i);
    await expect(planEntry(page, "Business Professional")).not.toContainText(/included/i);
    await expect(page.getByRole("main")).toContainText(/server does not send|did not say/i);
  });

  test("no plans: said in words; a failure: said, with a way to try again", async ({ page, office }) => {
    await office.open("/plans", { empty: true });
    await expect(page.getByRole("main")).toContainText(/no plans/i);

    office.allowConsole(/status of 500/);
    const api = await office.open("/plans", { fails: true });
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toContainText(/could not be loaded|unable to load/i);
    const before = api.count("admin/plan/list");
    await alert.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => api.count("admin/plan/list")).toBeGreaterThan(before);
  });
});

test.describe("Plans - at every width", () => {
  test("the list: the page never scrolls sideways and nothing is cut off out of reach", async ({ page, office }, testInfo) => {
    await openPlans(page, office);
    await atEveryWidth(page, office, testInfo, "plans list (new)", {
      clipped: "assert",
      check: async () => {
        await expect(planEntry(page, "Business Starter")).toContainText("Active");
        await expect(planEntry(page, "Business Legacy 2024")).toContainText("Deactivated");
      },
    });
  });

  test("the Pricing page view: the same", async ({ page, office }, testInfo) => {
    await openPlans(page, office);
    await page.getByRole("tab", { name: "Pricing page" }).click();
    await expect(page.getByRole("main").getByRole("region", { name: "Business phone", exact: true })).toBeVisible();
    await atEveryWidth(page, office, testInfo, "plans pricing page view", { clipped: "assert" });
  });

  test("the notice before a status change fits a phone", async ({ page, office }, testInfo) => {
    await openPlans(page, office);
    await rowAction(page, "Business Professional", "Deactivate");
    await expect(page.getByText(/Deactivate "Business Professional"\?/)).toBeVisible();
    await atEveryWidth(page, office, testInfo, "plans deactivate notice", {
      clipped: "off",
      check: async () => {
        await expect(page.getByRole("button", { name: "Deactivate", exact: true })).toBeInViewport();
      },
    });
  });
});
