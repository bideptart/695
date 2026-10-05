import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { COMPANY } from "./support/api-mock";
import { expect, expectNothingEscaped, test, type Office } from "./support/session";
import { settle, SHOTS_DIR } from "./support/layout";

/*
 * Companies → a company: the pages of one company.
 *
 * THE HEADER, on every tab: the company's name, its status in the words every
 * screen uses, who holds the account and their e-mail (asked once, shared
 * with the Manage drawer), the plan, when it ends and the wallet - and Manage,
 * which opens the same drawer as the Companies list.
 *
 * THE TABS: one row at every width; on a phone it scrolls sideways inside
 * itself and the page does not.
 *
 * THE LISTS (Users, Virtual numbers, Calls, SMS, Video meetings, Billing,
 * Number billing, Plan billing, Sites): a table from 1024 px, a card a row
 * below; readable money and days; a status in words and a colour; what the
 * server did not send is "Not available", never a 0 or a dash.
 *
 * One thing scrolls, at the short heights of a laptop too.
 *
 * Pictures of every tab at every width and short height, E2E_SHOT_TAG naming
 * the set ("before" on the old build, "after" on this).
 */

const WIDTHS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1100, height: 760 },
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 },
];
const SHORT = [
  { width: 1366, height: 625 },
  { width: 1280, height: 600 },
  { width: 1440, height: 720 },
  { width: 1536, height: 730 },
  { width: 1920, height: 940 },
  { width: 768, height: 900 },
  { width: 390, height: 664 },
];

const SHOT_TAG = process.env.E2E_SHOT_TAG || "after";
const SHOTS = path.join(SHOTS_DIR, "25-company-pages", SHOT_TAG);

const ACME = `/company-info/${COMPANY.ACME}`;

/* Every page of a company, and a row or card each list must show once loaded. */
const TABS = [
  { path: "dashboard", name: "Dashboard" },
  { path: "profile", name: "Profile" },
  { path: "members", name: "Users", list: "member-cards", row: "Priya Raman" },
  { path: "virtual-number", name: "Virtual Number", list: "number-cards", row: "+14155550142" },
  { path: "plan-details", name: "Plan Details" },
  { path: "calls", name: "Calls", list: "call-cards", row: "Oct 04, 03:12 PM" },
  { path: "sms", name: "SMS", list: "sms-cards", row: "Oct 04, 04:20 PM" },
  { path: "meetings", name: "Video Meetings", list: "meeting-cards", row: "Weekly clinic sync" },
  { path: "top-up-billing", name: "Billing", list: "bill-cards", row: "INV-000418" },
  { path: "site", name: "Site", list: "site-cards", row: "Austin clinic" },
  { path: "did-billing", name: "Number billing", list: "bill-cards", row: "INV-000418" },
  { path: "plan-billing", name: "Plan billing", list: "bill-cards", row: "INV-000418" },
  { path: "settings", name: "Settings" },
] as const;
const LISTS = TABS.filter((tab) => "list" in tab);

const main = (page: Page) => page.getByRole("main");
const header = (page: Page) => page.getByTestId("company-header");
const tabs = (page: Page) => page.getByRole("navigation", { name: "Company pages" });
const drawerOpen = (page: Page) => page.locator("#drawer-example.translate-x-0").last();
/** A row or a card with these words, whichever the width draws. */
const entry = (page: Page, words: string) => main(page).locator("tbody tr:visible, [data-row-card]:visible").filter({ hasText: words }).first();

const open = async (page: Page, office: Office, tab: string) => {
  const api = await office.open(`${ACME}/${tab}`);
  await expect(header(page).getByRole("heading", { name: "Acme Dental Group" })).toBeVisible();
  return api;
};

const verticalScrollers = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll("main, main *"))
      .filter((el) => {
        const style = getComputedStyle(el);
        return /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1 && (el as HTMLElement).offsetParent !== null;
      })
      .map((el) => (el.getAttribute("data-testid") || el.className.toString()).slice(0, 60)),
  );
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const shot = async (page: Page, name: string) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), animations: "disabled" });
};

test.describe("The company header", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("says which company: name, status in words, owner and e-mail, plan, ends, wallet", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, office, "profile");
    const top = header(page);
    await expect(top.getByTestId("company-header-status")).toHaveText("Active");
    const owner = top.getByTestId("company-header-owner");
    await expect(owner).toContainText("Priya Raman");
    await expect(owner.getByRole("link", { name: "priya.raman@acme-dental.test.invalid" })).toHaveAttribute("href", "mailto:priya.raman@acme-dental.test.invalid");
    await expect(top.locator("dt", { hasText: "Plan" }).locator("xpath=following-sibling::dd")).toHaveText("Business Professional");
    await expect(top.locator("dt", { hasText: "Ends" }).locator("xpath=following-sibling::dd")).toContainText(/\d{1,2} [A-Z][a-z]{2} \d{4}/);
    await expect(top.locator("dt", { hasText: "Wallet" }).locator("xpath=following-sibling::dd")).toHaveText("$250.40");
    await expect(top.getByRole("link", { name: "Back to Companies" })).toHaveAttribute("href", "/companies");
  });

  test("the same header on every tab, and the owner asked once for all of them", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const api = await open(page, office, "profile");
    for (const tab of ["plan-details", "sms", "dashboard"]) {
      await tabs(page).getByRole("link", { name: TABS.find((entry) => entry.path === tab)?.name ?? tab, exact: true }).click();
      await expect(header(page).getByRole("heading", { name: "Acme Dental Group" })).toBeVisible();
      await expect(header(page).getByTestId("company-header-owner")).toContainText("Priya Raman");
    }
    /* The earliest user, asked with limit 1, once - the tabs share the answer. */
    const ownerAsks = api.bodies("admin/company/member/list").filter((body) => Number(body?.limit) === 1);
    expect(ownerAsks.length).toBe(1);
  });

  test("other states in the same words as the Companies list", async ({ page, office }) => {
    await office.open(`/company-info/${COMPANY.DUNE}/profile`);
    await expect(header(page).getByTestId("company-header-status")).toContainText(/^Expired/);
    await office.open(`/company-info/${COMPANY.EMBER}/profile`);
    await expect(header(page).getByTestId("company-header-status")).toHaveText("Deactivated");
    /* The first user of Bolt is not an administrator: not called the owner, still named. */
    await office.open(`/company-info/${COMPANY.BOLT}/profile`);
    await expect(header(page).getByTestId("company-header-owner")).toContainText("Lars Berg");
    /* No users at all: said, not left blank. */
    await office.open(`/company-info/${COMPANY.CEDAR}/profile`);
    await expect(header(page).getByTestId("company-header-owner")).toHaveText("No users on record");
  });

  test("Manage opens the Companies list's drawer on this company", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, office, "plan-details");
    await header(page).getByRole("button", { name: "Manage" }).click();
    await expect(drawerOpen(page)).toContainText("Manage Company");
    await expect(drawerOpen(page)).toContainText("Acme Dental Group");
  });
});

test.describe("The tabs", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("the names they always had, each a link to its page", async ({ page, office }) => {
    await open(page, office, "dashboard");
    for (const tab of TABS.slice(0, 11)) {
      if (["did-billing", "plan-billing"].includes(tab.path)) continue;
      await expect(tabs(page).getByRole("link", { name: tab.name, exact: true })).toHaveAttribute("href", `${ACME}/${tab.path}`);
    }
    await expect(tabs(page).getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute("aria-current", "page");
  });

  for (const size of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
  ]) {
    test(`at ${size.width}px: one row that scrolls inside itself; the page does not move sideways`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await open(page, office, "site");
      await settle(page, 200);
      const tops = await tabs(page)
        .getByRole("link")
        .evaluateAll((links) => new Set(links.map((link) => Math.round(link.getBoundingClientRect().top))).size);
      expect(tops).toBe(1);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      /* The page in view is scrolled into sight, even the last. */
      await expect(tabs(page).getByRole("link", { name: "Site", exact: true })).toBeInViewport({ ratio: 1 });
    });
  }

  test("a page off the bar (Settings) is still marked as the one in view", async ({ page, office }) => {
    await open(page, office, "settings");
    await expect(tabs(page).locator("[aria-current='page']")).toHaveText("Settings");
  });
});

test.describe("The lists: tables from 1024 px, cards below", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const tab of LISTS) {
    test(`${tab.name}: a table on a laptop, a card a row on a tablet and a phone`, async ({ page, office }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page, office, tab.path);
      await expect(main(page).locator("tbody tr").filter({ hasText: tab.row }).first()).toBeVisible();
      await expect(page.getByTestId(tab.list)).toBeHidden();
      for (const size of [
        { width: 768, height: 1024 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(size);
        await settle(page, 200);
        await expect(page.getByTestId(tab.list).locator("[data-row-card]").filter({ hasText: tab.row }).first()).toBeVisible();
        await expect(main(page).locator("table").first()).toBeHidden();
        expect(await sideways(page), `${tab.name} at ${size.width}`).toBeLessThanOrEqual(0);
      }
    });
  }

  test("Users: name over e-mail, role, a status pill, extension and phone - 'Not available' where none", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, office, "members");
    const heads = main(page).locator("thead th");
    await expect(heads).toHaveText([/user/i, /role/i, /status/i, /extension/i, /phone/i, /action/i]);
    const priya = entry(page, "Priya Raman");
    await expect(priya.getByRole("link", { name: "priya.raman@acme-dental.test.invalid" })).toBeVisible();
    await expect(priya).toContainText("Admin");
    await expect(priya).toContainText("Active");
    await expect(priya).toContainText("111");
    await expect(priya).toContainText("+1 415 555 0142");
    await expect(entry(page, "Tom Okafor")).toContainText("Not available");
    await expect(main(page)).not.toContainText("---");
  });

  test("Users: the tools are labelled - Search, Refresh, Filters, Add user", async ({ page, office }) => {
    await open(page, office, "members");
    await expect(main(page).getByPlaceholder("Search users")).toBeVisible();
    for (const name of ["Refresh", "Filters", "Add user"]) await expect(main(page).getByRole("button", { name, exact: true })).toBeVisible();
    await main(page).getByRole("button", { name: "Filters", exact: true }).click();
    await expect(main(page).getByRole("button", { name: "Filters", exact: true })).toHaveAttribute("aria-pressed", "true");
  });

  test("Billing: amounts as money, a status pill, the dispute one click away", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, office, "top-up-billing");
    await expect(entry(page, "INV-000418")).toContainText("$1,249.00");
    await expect(entry(page, "INV-000418")).toContainText("12 Sep 2026");
    await expect(entry(page, "INV-000390")).toContainText("Failed");
    await entry(page, "INV-000402").getByRole("button", { name: "Disputed" }).click();
    await expect(page.getByText("dp_test_0001")).toBeVisible();
  });

  test("Virtual numbers: Paid or Free is not guessed where the server did not say", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, office, "virtual-number");
    const row = entry(page, "+14155550142");
    await expect(row).toContainText("Priya Raman");
    await expect(row).toContainText("Forwarded");
    await expect(row).toContainText("1 Oct 2026");
    await expect(row).not.toContainText("Free");
    await expect(row).toContainText("Not available");
  });

  test("Calls and SMS: profit the server does not send is 'Not available', never a figure", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, office, "calls");
    const call = entry(page, "Oct 04, 03:12 PM");
    await expect(call).toContainText("$0.012");
    await expect(call).toContainText("Answered");
    await expect(call).toContainText("Not available");
    await expect(call.getByRole("button", { name: "Play recording" })).toBeVisible();
    await open(page, office, "sms");
    await expect(entry(page, "Oct 04, 04:20 PM")).toContainText("Not available");
  });

  test("Video meetings: no recording is said, and the button is off", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, office, "meetings");
    await expect(entry(page, "Weekly clinic sync").getByRole("button", { name: "Play" })).toBeEnabled();
    await expect(entry(page, "New patient intake review").getByRole("button", { name: "No recording" })).toBeDisabled();
    await expect(entry(page, "New patient intake review")).toContainText("Pending");
  });

  test("a list the server could not give says so - no rows of noughts", async ({ page, office }) => {
    office.allowConsole(/status of 422|status of 500/);
    await office.open(`${ACME}/top-up-billing`, { fails: ["admin/company/billing"] });
    await expect(main(page).getByText(/unable to load/i)).toBeVisible();
    await expect(main(page)).not.toContainText("$0.00");
  });
});

test.describe("Add user", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const size of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
    { width: 1280, height: 600 },
  ]) {
    test(`at ${size.width}x${size.height}: heading, one scrolling body, Save and Cancel always in sight`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await open(page, office, "members");
      await main(page).getByRole("button", { name: "Add user", exact: true }).click();
      const form = page.getByTestId("add-member");
      await expect(drawerOpen(page)).toContainText("Create User");
      for (const band of ["Who they are", "What they can do", "How they are reached", "Signing in"]) await expect(form.getByRole("group", { name: band })).toBeAttached();
      const bar = form.getByTestId("action-bar");
      await expect(bar.getByRole("button", { name: "Save" })).toBeInViewport({ ratio: 1 });
      await expect(bar.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
      /* Saving an empty form says what is missing, beside Save, and sends nothing. */
      const api = office.api;
      await bar.getByRole("button", { name: "Save" }).click();
      await expect(bar.getByTestId("action-why")).toContainText(/fields? needs? attention/);
      expect(api.count("admin/user/add-member")).toBe(0);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      await bar.getByRole("button", { name: "Cancel" }).click();
      await expect(drawerOpen(page)).toHaveCount(0);
    });
  }
});

test.describe("One scroller, at every width and short height", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const size of [...SHORT, { width: 1440, height: 900 }, { width: 1024, height: 768 }]) {
    test(`at ${size.width}x${size.height}: the lists and the header`, async ({ page, office }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(size);
      for (const tab of [LISTS[0], LISTS[3], LISTS[5]]) {
        await open(page, office, tab.path);
        await expect(entry(page, tab.row)).toBeVisible();
        await settle(page, 250);
        const scrollers = await verticalScrollers(page);
        expect(scrollers.length, `${tab.name}: ${scrollers.join(" | ")}`).toBeLessThanOrEqual(1);
        expect(await sideways(page), tab.name).toBeLessThanOrEqual(0);
        /* The tools are in reach without scrolling. */
        await expect(main(page).getByRole("button", { name: "Refresh", exact: true })).toBeInViewport();
      }
    });
  }
});

test.describe("Every tab - pictures", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const tab of TABS) {
    test(`${tab.path}: a picture at every width and short height, nothing sideways`, async ({ page, office }) => {
      test.setTimeout(240_000);
      for (const size of [...WIDTHS, ...SHORT]) {
        await page.setViewportSize(size);
        if (SHOT_TAG === "before") {
          await office.open(`${ACME}/${tab.path}`);
          await page.waitForTimeout(1500);
        } else {
          await open(page, office, tab.path);
          if ("row" in tab) await expect(entry(page, tab.row)).toBeVisible();
          expect(await sideways(page), `${tab.path} ${size.width}x${size.height}`).toBeLessThanOrEqual(0);
        }
        await settle(page, 400);
        await shot(page, `${tab.path}-${size.width}x${size.height}`);
      }
    });
  }
});

test.describe("No tab logs a console error when it opens", () => {
  for (const tab of TABS) {
    test(tab.path, async ({ page, office }) => {
      await open(page, office, tab.path);
      if ("row" in tab) await expect(entry(page, tab.row)).toBeVisible();
      await settle(page, 400);
      expectNothingEscaped(office);
    });
  }
});
