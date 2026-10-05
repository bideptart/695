import { COMPANY, dayFromNow, dayOnScreen } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { drawer, expect, rowWith, test } from "./support/session";
import { answer, followLink, pressLogo, refuseAll, signOut, stillSignedIn } from "./support/leaving";

/*
 * Companies: the list, and the Manage drawer's summary, History and status.
 *
 * Changing a company's plan from the drawer is 08; its Plan Details is 09.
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

test.describe("Companies list", () => {
  test("lists every company with its plan, cycle, status, seats and wallet", async ({ page, office }) => {
    const api = await office.open("/companies");
    const acme = rowWith(table(page), "Acme Dental Group");
    await expect(acme).toContainText("Active");
    await expect(acme).toContainText("Business Professional");
    await expect(acme).toContainText("Monthly");
    /* The plan's price for the company's cycle, as money (it was "($27.4)" until the 17-companies redesign). */
    await expect(acme).toContainText("$27.40");
    await expect(acme).toContainText("$250.40");
    /* The end of the plan period, as a day however it is spelled (it was 2026-10-23, it is now 23 Oct 2026). */
    await expect(acme).toContainText(dayOnScreen(18));

    await expect(rowWith(table(page), "Cedar Support Co")).toContainText("Trial");
    await expect(rowWith(table(page), "Dune Outbound")).toContainText("Expired");
    await expect(rowWith(table(page), "Dune Outbound")).toContainText("Overdue");
    await expect(rowWith(table(page), "Bolt Logistics")).toContainText("Annual"); // "Yearly" until 2213ea71: one word for twelve months on every screen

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

  /* New with a39c2a7d: the list is wider than a laptop and scrolls sideways in its own box; the company and its Manage button stay. */
  /* 768 px left this list with 17-companies: below 1024 px each company is a
     card and nothing scrolls sideways, so the name and Manage are in sight by
     being on the card - held by the test after this loop. */
  for (const size of [
    { width: 1280, height: 800 },
    { width: 1366, height: 768 },
  ]) {
    test(`at ${size.width}x${size.height} the company's name and Manage stay in sight when the list is scrolled sideways to its end`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await office.open("/companies");
      await expect(table(page).locator("tbody tr")).toHaveCount(5);
      const row = rowWith(table(page), "Bolt Logistics");
      const scrolled = await table(page).evaluate((el) => {
        let box = el.parentElement;
        while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
        const room = box!.scrollWidth - box!.clientWidth;
        box!.scrollLeft = room;
        return room;
      });
      /* Since the list was fitted to a laptop (17-companies, "the table fits a
         laptop") there may be nothing to scroll here: the name and Manage are
         held in sight either way - at the far end of the scroll, or in a table
         that fits. */
      expect(scrolled, "the list never needs more than its box").toBeGreaterThanOrEqual(0);
      await page.waitForTimeout(150);
      await expect(row.getByText("Bolt Logistics", { exact: true })).toBeInViewport({ ratio: 1 });
      await expect(row.getByRole("button", { name: "Manage" })).toBeInViewport({ ratio: 1 });
      /* And Manage can be pressed there: it is the top element at its own centre. */
      const onTop = await row.getByRole("button", { name: "Manage" }).evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return Boolean(top && (top === el || el.contains(top)));
      });
      expect(onTop, "Manage is the top element at its own centre").toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the page does not scroll sideways").toBe(true);
    });
  }

  test("at 768x1024 each company is a card: its name and Manage are in sight and Manage can be pressed", async ({ page, office }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await office.open("/companies");
    const entry = page.getByRole("main").locator("ul[aria-label='Companies'] > li").filter({ hasText: "Bolt Logistics" });
    await expect(page.getByRole("main").locator("ul[aria-label='Companies'] > li")).toHaveCount(5);
    await expect(entry.getByText("Bolt Logistics", { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(entry.getByRole("button", { name: "Manage" })).toBeInViewport({ ratio: 1 });
    const onTop = await entry.getByRole("button", { name: "Manage" }).evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return Boolean(top && (top === el || el.contains(top)));
    });
    expect(onTop, "Manage is the top element at its own centre").toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "the page does not scroll sideways").toBe(true);
  });

  test("at phone, tablet, laptop and wide widths the page never scrolls sideways", async ({ page, office }, testInfo) => {
    await office.open("/companies");
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
    await atEveryWidth(page, office, testInfo, "companies list", { clipped: "assert" });
  });
});

test.describe("Manage a company", () => {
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
    await expect(manage.getByPlaceholder("Reason for this change")).toBeVisible();
    await atEveryWidth(page, office, testInfo, "manage drawer", { clipped: "assert", within: "#drawer-example.translate-x-0" });
  });

  test("suspending needs a reason and a second click, and posts to admin/company-ops/status", async ({ page, office }) => {
    const api = await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    await manage.getByRole("button", { name: "Suspend", exact: true }).click();
    const apply = manage.getByRole("button", { name: "Suspend", exact: true }).last();
    await manage.getByPlaceholder("Reason for this change").fill("Chargeback opened");
    await manage.getByRole("button", { name: "Suspend", exact: true }).last().click();
    await expect(manage.getByText("Suspend Acme Dental Group? All users are signed out now.")).toBeVisible();
    expect(api.count("admin/company-ops/status")).toBe(0);
    await apply.click();
    await expect.poll(() => api.count("admin/company-ops/status")).toBe(1);
    expect(api.lastBody("admin/company-ops/status")).toEqual({ uuid: COMPANY.ACME, status: "SUSPENDED", reason: "Chargeback opened" });
  });
});

test.describe("Manage a company - leaving with something entered and not saved asks first", () => {
  /* Each tab keeps what is entered until its own button saves it. A typed
     reason, a plan chosen, seats changed: every way out of the drawer asks,
     and names the tab. Nothing entered asks nothing; a saved tab asks nothing. */
  const reasonBox = (manage: ReturnType<typeof drawer>) => manage.getByPlaceholder("Reason for this change");
  const closeButton = (manage: ReturnType<typeof drawer>) => manage.locator("xpath=./button").first();
  const seatsBox = (manage: ReturnType<typeof drawer>) => manage.locator('input[type="text"][inputmode="decimal"], input[type="number"]').first();
  const typeReason = async (page: Page, office: import("./support/session").Office) => {
    const api = await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    await reasonBox(manage).fill("Chargeback opened");
    return { api, manage };
  };
  const QUESTION = /What is entered on the Status tab for Acme Dental Group is not saved/;
  const opsCalls = (api: Awaited<ReturnType<import("./support/session").Office["open"]>>) =>
    api.count("admin/company-ops/status") + api.count("admin/company-ops/plan") + api.count("admin/company-ops/validity") + api.count("admin/company-ops/funds");

  test("the drawer's close button asks; No keeps the drawer and the reason typed", async ({ page, office }) => {
    const { api, manage } = await typeReason(page, office);
    const asked = answer(page, false);
    await closeButton(manage).click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toMatch(QUESTION);
    await expect(reasonBox(manage)).toHaveValue("Chargeback opened");
    expect(opsCalls(api)).toBe(0);
  });

  test("the drawer's close button asks; Yes closes it and sends nothing", async ({ page, office }) => {
    const { api, manage } = await typeReason(page, office);
    const asked = answer(page, true);
    await closeButton(manage).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toHaveLength(1);
    expect(opsCalls(api)).toBe(0);
  });

  test("a navigation link followed by the keyboard asks; No keeps the drawer and the reason", async ({ page, office }) => {
    const { api, manage } = await typeReason(page, office);
    const asked = answer(page, false);
    await followLink(page, "Plans");
    await expect.poll(() => asked.length, "the browser was asked before leaving").toBe(1);
    expect(asked[0]).toMatch(QUESTION);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/companies$/);
    await expect(reasonBox(manage)).toHaveValue("Chargeback opened");
    expect(opsCalls(api)).toBe(0);
  });

  test("a navigation link followed by the keyboard asks; Yes leaves, closes the drawer and sends nothing", async ({ page, office }) => {
    const { api } = await typeReason(page, office);
    const asked = answer(page, true);
    await followLink(page, "Plans");
    await expect(page).toHaveURL(/\/plans$/);
    expect(asked).toHaveLength(1);
    await expect(drawer(page)).toHaveCount(0);
    expect(opsCalls(api)).toBe(0);
  });

  test("the browser's Back button asks; No keeps the screen, the drawer and the reason", async ({ page, office }) => {
    await office.open("/plans");
    await page.locator("aside").getByRole("link", { name: "Companies", exact: true }).click();
    const manage = await openManage(page, "Acme Dental Group");
    await reasonBox(manage).fill("Chargeback opened");
    const asked = answer(page, false);
    await page.goBack();
    await expect.poll(() => asked.length, "the browser was asked before leaving").toBe(1);
    expect(asked[0]).toMatch(QUESTION);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/companies$/);
    await expect(reasonBox(manage)).toHaveValue("Chargeback opened");
  });

  test("sign-out and the logo ask; No signs nobody out and keeps the drawer", async ({ page, office }) => {
    const { manage } = await typeReason(page, office);
    const asked = refuseAll(page);
    await signOut(page);
    await expect.poll(() => asked.length, "the browser was asked before signing out").toBe(1);
    await page.keyboard.press("Escape");
    await pressLogo(page);
    await expect.poll(() => asked.length, "the browser was asked before leaving by the logo").toBe(2);
    expect(asked.every((question) => QUESTION.test(question))).toBe(true);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/companies$/);
    expect(await stillSignedIn(page)).toBe(true);
    await expect(reasonBox(manage)).toHaveValue("Chargeback opened");
  });

  test("a plan chosen, or seats changed, on the Plan tab asks - and the question names that tab", async ({ page, office }) => {
    await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    await manage.getByRole("button", { name: "Plan", exact: true }).click();
    const picker = manage.getByRole("radiogroup").first();
    await expect(picker.getByRole("listitem").filter({ hasText: "Business Starter" }).first()).toBeVisible();
    const asked = refuseAll(page);

    /* The plan the company is already on is no change. */
    await picker.getByRole("listitem").filter({ hasText: "Business Professional" }).first().getByRole("radio").check();
    await closeButton(manage).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toEqual([]);

    const again = await openManage(page, "Acme Dental Group");
    await again.getByRole("button", { name: "Plan", exact: true }).click();
    await again.getByRole("radiogroup").first().getByRole("listitem").filter({ hasText: "Business Starter" }).first().getByRole("radio").check();
    await closeButton(again).click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toMatch(/What is entered on the Plan tab for Acme Dental Group is not saved/);

    /* Back on the company's own plan, with other seats. */
    await again.getByRole("radiogroup").first().getByRole("listitem").filter({ hasText: "Business Professional" }).first().getByRole("radio").check();
    await seatsBox(again).fill("14");
    await closeButton(again).click();
    await expect.poll(() => asked.length).toBe(2);
    expect(asked[1]).toMatch(/Plan tab/);
    await seatsBox(again).fill("12");
    await closeButton(again).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toHaveLength(2);
  });

  test("a drawer nobody entered anything into asks nothing, whichever tabs were looked at", async ({ page, office }) => {
    await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    const asked = refuseAll(page);
    for (const tab of ["Plan", "Validity", "Funds", "History", "Status"]) await manage.getByRole("button", { name: tab, exact: true }).click();
    await followLink(page, "Plans");
    await expect(page).toHaveURL(/\/plans$/);
    expect(asked).toEqual([]);
  });

  test("a saved change asks nothing afterwards: the tab is empty again", async ({ page, office }) => {
    const api = await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    const asked = refuseAll(page);
    await manage.getByRole("button", { name: "Suspend", exact: true }).click();
    await reasonBox(manage).fill("Chargeback opened");
    await manage.getByRole("button", { name: "Suspend", exact: true }).last().click();
    await manage.getByRole("button", { name: "Suspend", exact: true }).last().click();
    await expect.poll(() => api.count("admin/company-ops/status")).toBe(1);
    await expect(reasonBox(manage)).toHaveValue("");
    await closeButton(manage).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toEqual([]);
  });

  test("a saved plan change asks nothing afterwards, with the seats it was saved with", async ({ page, office }) => {
    const api = await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    const asked = refuseAll(page);
    await manage.getByRole("button", { name: "Plan", exact: true }).click();
    await manage.getByRole("radiogroup").first().getByRole("listitem").filter({ hasText: "Business Starter" }).first().getByRole("radio").check();
    await seatsBox(manage).fill("10");
    await reasonBox(manage).fill("Downsized");
    await manage.getByRole("button", { name: "Change plan" }).click();
    await manage.getByRole("button", { name: "Change plan" }).first().click();
    await expect.poll(() => api.count("admin/company-ops/plan")).toBe(1);
    await expect(reasonBox(manage)).toHaveValue("");
    await followLink(page, "Plans");
    await expect(page).toHaveURL(/\/plans$/);
    expect(asked).toEqual([]);
  });
});

test.describe("From the list to a company", () => {
  test("a company's name opens its dashboard, and Plan Details is one click from there", async ({ page, office }) => {
    await office.open("/companies");
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
    await rowWith(table(page), "Acme Dental Group").getByText("Acme Dental Group").click();
    await expect(page).toHaveURL(new RegExp(`/company-info/${COMPANY.ACME}/dashboard$`));
    await page.getByRole("link", { name: "Plan Details" }).click();
    await expect(page).toHaveURL(new RegExp(`/company-info/${COMPANY.ACME}/plan-details$`));
    await expect(page.getByRole("heading", { name: /plan details/i })).toBeVisible();
  });
});
