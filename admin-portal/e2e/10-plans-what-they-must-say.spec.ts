import { PLAN } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { because, chooseFromMenu, expect, pending } from "./support/session";

/*
 * Plans - what the list must say (docs/BACK-OFFICE-PLANS.md, section A).
 *
 * Written against the document, not against a build: today's list (ffa400d5)
 * has none of it, so every test here is pending. They were tried against the
 * plans work in progress; e2e/README.md says how to do that again.
 *
 * A plan is found by its name wherever the screen draws it - a table row on a
 * wide window, a card on a narrow one - so the same test holds at every width.
 */

type Page = import("@playwright/test").Page;

const NOT_MERGED = because("Not in ffa400d5. Section A of docs/BACK-OFFICE-PLANS.md; built in the plans work in progress, not merged yet.");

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

pending.describe("Plans list - what every plan says at a glance", () => {
  pending("Active or Deactivated, and on the pricing page or not - with the reason", NOT_MERGED, async ({ page, office }) => {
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

  pending("a plan the server says has no price says so", NOT_MERGED, async ({ page, office }) => {
    /* The admin API answers { shown: true, reason: "no price" } for a plan the
       signed-out list returns but no card could print a price for. */
    await openPlans(page, office);
    const advanced = planEntry(page, "Support Advanced");
    await expect(advanced).toContainText(/no price/i);
    /* And its price is said in words, never as $0. */
    await expect(advanced).toContainText(/not set/i);
    await expect(advanced).not.toContainText("$0");
  });

  pending("its product line, monthly and annual price and seats", NOT_MERGED, async ({ page, office }) => {
    await openPlans(page, office);
    const starter = planEntry(page, "Business Starter");
    await expect(starter).toContainText("Business phone");
    await expect(starter).toContainText("$17.35");
    /* The annual price is what a year is charged at: the discounted one. */
    await expect(starter).toContainText("$166.56");
    await expect(starter).toContainText(/25/);

    await expect(planEntry(page, "Support Essentials")).toContainText("Support");
    await expect(planEntry(page, "Support Essentials")).not.toContainText("Business phone");
    await expect(planEntry(page, "Sell Enterprise")).toContainText(/quot/i);
    await expect(planEntry(page, "Business Professional")).toContainText(/unlimited/i);
  });

  pending("how many companies are on it, whether it has a fax rate card, and its add-ons in one line", NOT_MERGED, async ({ page, office }) => {
    await openPlans(page, office);
    await expect(planEntry(page, "Business Professional")).toContainText(/2 companies/);
    await expect(planEntry(page, "Business Legacy 2024")).toContainText(/1 company/);
    await expect(planEntry(page, "Business Starter")).toContainText(/no company/i);

    await expect(planEntry(page, "Business Partner")).toContainText(/no fax rate card/i);
    await expect(planEntry(page, "Business Starter")).toContainText(/fax rate card/i);
    await expect(planEntry(page, "Business Starter")).not.toContainText(/no fax rate card/i);

    /* fax is Included on Professional, sold at Starter's own price, not sold on Partner. */
    await expect(planEntry(page, "Business Professional")).toContainText(/1 included/);
    await expect(planEntry(page, "Business Starter")).toContainText(/1 own price/);
    await expect(planEntry(page, "Business Partner")).toContainText(/1 not sold/);
    await expect(planEntry(page, "Sell Essentials")).toContainText(/1 included.*1 not sold/);
  });

  pending("filters for those states narrow the list", NOT_MERGED, async ({ page, office }) => {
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

pending.describe("Plans - the Pricing page view", () => {
  const openView = async (page: Page, office: import("./support/session").Office) => {
    await openPlans(page, office);
    await page.getByRole("tab", { name: "Pricing page" }).click();
  };
  const line = (page: Page, label: string) => page.getByRole("main").getByRole("region", { name: label, exact: true });

  pending("lays the shown plans out per product line, in the public page's order", NOT_MERGED, async ({ page, office }) => {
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

  pending("lists the hidden and the deactivated plans underneath, as such", NOT_MERGED, async ({ page, office }) => {
    await openView(page, office);
    const business = line(page, "Business phone");
    const under = business.getByRole("list").last();
    await expect(under.getByRole("listitem").filter({ hasText: "Business Legacy 2024" })).toContainText("Deactivated");
    await expect(under.getByRole("listitem").filter({ hasText: "Business Partner" })).toContainText(/hidden/i);
    /* Neither is among the cards. */
    await expect(business.getByRole("list").first()).not.toContainText("Business Legacy 2024");
    await expect(business.getByRole("list").first()).not.toContainText("Business Partner");
  });

  pending("a plan with no price is not laid out as a card the page would print", NOT_MERGED, async ({ page, office }) => {
    await openView(page, office);
    const support = line(page, "Support");
    await expect(support).toContainText("Support Advanced");
    await expect(support.getByRole("listitem").filter({ hasText: "Support Advanced" })).toContainText(/no price/i);
  });

  pending("says in words what the public portal does with a line whatever is set here", NOT_MERGED, async ({ page, office }) => {
    await openView(page, office);
    await expect(line(page, "Contact centre")).toContainText(/no tab|never shows|does not carry/i);
  });
});

pending.describe("Plans - activate and deactivate say what they will do first", () => {
  pending("Deactivate: the pricing page at once, the companies on it nothing until renewal - and nothing is sent until it is confirmed", NOT_MERGED, async ({ page, office }) => {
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

  pending("backing out of the notice sends nothing", NOT_MERGED, async ({ page, office }) => {
    const api = await openPlans(page, office);
    await rowAction(page, "Business Starter", "Deactivate");
    await page.getByRole("button", { name: /^(Cancel|Close|No)$/ }).last().click();
    await page.waitForTimeout(300);
    expect(api.count("admin/plan/change-status")).toBe(0);
    await expect(planEntry(page, "Business Starter")).toContainText("Active");
  });

  pending("Activate says it too", NOT_MERGED, async ({ page, office }) => {
    const api = await openPlans(page, office);
    await rowAction(page, "Business Legacy 2024", "Activate");
    await expect(page.getByText(/Activate "Business Legacy 2024"\?/)).toBeVisible();
    await expect(page.getByText(/pricing page at once/i)).toBeVisible();
    expect(api.count("admin/plan/change-status")).toBe(0);
    await page.getByRole("button", { name: "Activate", exact: true }).click();
    await expect.poll(() => api.to("admin/plan/change-status").map((call) => call.path)).toEqual([`admin/plan/change-status/${PLAN.BIZ_LEGACY}/A`]);
  });
});

pending.describe("Plans - against a server without the additions, and when it is slow, empty or failing", () => {
  pending("a server without the additions: the list works and says less", NOT_MERGED, async ({ page, office }) => {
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

  pending("no plans: said in words; a failure: said, with a way to try again", NOT_MERGED, async ({ page, office }) => {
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

pending.describe("Plans - at every width", () => {
  pending("the list: the page never scrolls sideways and nothing is cut off out of reach", NOT_MERGED, async ({ page, office }, testInfo) => {
    await openPlans(page, office);
    await atEveryWidth(page, office, testInfo, "plans list (new)", {
      clipped: "assert",
      check: async () => {
        await expect(planEntry(page, "Business Starter")).toContainText("Active");
        await expect(planEntry(page, "Business Legacy 2024")).toContainText("Deactivated");
      },
    });
  });

  pending("the Pricing page view: the same", NOT_MERGED, async ({ page, office }, testInfo) => {
    await openPlans(page, office);
    await page.getByRole("tab", { name: "Pricing page" }).click();
    await expect(page.getByRole("main").getByRole("region", { name: "Business phone", exact: true })).toBeVisible();
    await atEveryWidth(page, office, testInfo, "plans pricing page view", { clipped: "assert" });
  });

  pending("the notice before a status change fits a phone", NOT_MERGED, async ({ page, office }, testInfo) => {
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
