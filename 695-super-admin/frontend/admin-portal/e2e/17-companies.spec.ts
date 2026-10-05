import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, expectNothingEscaped, drawer, rowWith } from "./support/session";
import { COMPANIES, dayFromNow } from "./support/api-mock";
import { COMPANY_LOGS } from "./support/dashboard-mock";
import { outOfReach, settle, SHOTS_DIR } from "./support/layout";

/*
 * The Companies list.
 *
 * Held here:
 *   - the header's chips are the list's own `logs`, and a chip narrows the
 *     list the way the Summary panel does (its `log_key`);
 *   - each company says its state as a pill, its period as "Ends <day>" and
 *     "n days left" / "Overdue n days", its seats as "used of total";
 *   - below 1024 px every company is a card - the same rows, the same
 *     actions, the checkbox that selects it for Manage selected - and nothing
 *     scrolls sideways;
 *   - the pager fits a phone, "Total: n" on one line;
 *   - at short heights (a laptop with the browser's bars) the toolbar and the
 *     pager are in reach and one thing scrolls - the table's box from 1024 px,
 *     the page below.
 * (The drawers are another branch's: feature/super-admin-ui-drawers.)
 * And a full-length picture of the list per width
 * (E2E_SHOT_TAG names the set: "before" on the old build, "after" on this).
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
const NARROW = WIDTHS.filter((size) => size.width < 1024);
/* Short windows: what is left of a laptop's screen under the browser's bars. */
const SHORT = [
  { width: 1366, height: 625 },
  { width: 1280, height: 600 },
  { width: 1440, height: 720 },
  { width: 1536, height: 730 },
  { width: 1920, height: 940 },
  { width: 768, height: 900 },
  { width: 390, height: 664 },
];

/* Two companies shaped like real ones the list has met: no plan status at all. */
const ODD = [
  {
    uuid: "company-smart-education",
    name: "Smart Education System International Academy of Applied Sciences",
    created_at: "2026-09-30T08:10:00.000Z",
    plan_status: null,
    plan_uuid: null,
    plan: null,
    plan_duration: null,
    is_trial: "N",
    plan_start_date: null,
    plan_expiration_date: null,
    licenses: 1,
    revoked_license_count: 0,
    amount: 0,
    did_count: 0,
    site_count: 1,
    email_verified: true,
    payment_verified: false,
    free_did: false,
  },
  {
    uuid: "company-fresh-signup",
    name: "Fresh Signup Ltd",
    created_at: `${dayFromNow(-1)}T08:10:00.000Z`,
    plan_status: "PENDING",
    plan_uuid: null,
    plan: null,
    plan_duration: null,
    is_trial: "N",
    plan_start_date: null,
    plan_expiration_date: null,
    licenses: null,
    revoked_license_count: null,
    amount: null,
    did_count: 0,
    site_count: 0,
    email_verified: false,
    payment_verified: false,
    free_did: false,
  },
];

/** How many things inside the main area scroll up and down. */
const verticalScrollers = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll("main, main *"))
      .filter((el) => {
        const style = getComputedStyle(el);
        return /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1 && (el as HTMLElement).offsetParent !== null;
      })
      .map((el) => (el.getAttribute("data-testid") || el.className.toString()).slice(0, 60)),
  );

const SHOT_TAG = process.env.E2E_SHOT_TAG || "after";
const SHOTS = path.join(SHOTS_DIR, "17-companies");

const table = (page: Page) => page.getByRole("main").locator("table").first();
const cards = (page: Page) => page.getByRole("main").locator("ul[aria-label='Companies'] > li");
const card = (page: Page, name: string) => cards(page).filter({ hasText: name });

/** The list, whole, in one picture: the window made as tall as the page for the moment. */
const pictureOf = async (page: Page, name: string) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const size = page.viewportSize()!;
  const tall = await page.evaluate(() => {
    const scroller = document.querySelector("main section") as HTMLElement | null;
    return scroller ? scroller.scrollHeight + 68 + 40 : document.documentElement.scrollHeight;
  });
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, Math.min(tall, 5000)) });
  await settle(page, 250);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  await page.setViewportSize(size);
  await settle(page);
};

test.describe("Companies - what the list says", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("the header's chips are the list's own counts, and a chip narrows the list as Summary does", async ({ page, office }) => {
    const api = await office.open("/companies", { companyLogs: "real" });
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
    const chips = page.getByTestId("companies-chips");
    const expected: [string, number][] = [
      ["total", COMPANY_LOGS.total],
      ["active", COMPANY_LOGS.active_plan],
      ["trial", COMPANY_LOGS.trial_plan],
      ["expired", COMPANY_LOGS.expired_plan],
      ["inactive", COMPANY_LOGS.inactive_plan],
      ["registration-pending", COMPANY_LOGS.registration_pending],
    ];
    for (const [id, count] of expected) {
      await expect(chips.getByTestId(`companies-chip-${id}`)).toContainText(String(count));
    }
    await expect(chips.getByTestId("companies-chip-total")).toHaveAttribute("aria-pressed", "true");

    await chips.getByTestId("companies-chip-expired").click();
    await expect.poll(() => api.lastBody("admin/company/list")?.log_key).toBe("expired_plan");
    await expect(chips.getByTestId("companies-chip-expired")).toHaveAttribute("aria-pressed", "true");
    await expect(chips.getByTestId("companies-chip-total")).toHaveAttribute("aria-pressed", "false");

    /* The same chip again, or Total, is the whole list. */
    await chips.getByTestId("companies-chip-expired").click();
    await expect.poll(() => api.lastBody("admin/company/list")?.log_key).toBeUndefined();
    await expect(chips.getByTestId("companies-chip-total")).toHaveAttribute("aria-pressed", "true");
  });

  test("an older server's two counts are shown and narrow nothing", async ({ page, office }) => {
    await office.open("/companies");
    const chips = page.getByTestId("companies-chips");
    await expect(chips.getByTestId("companies-chip-total")).toContainText("5");
    await expect(chips.getByTestId("companies-chip-active")).toBeDisabled();
  });

  test("status pills, the period in words, and seats used of total", async ({ page, office }) => {
    await office.open("/companies");
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
    await expect(rowWith(table(page), "Acme Dental Group").getByTestId("company-status")).toHaveText("Active");
    /* A trial is Active; its plan says Trial (the cycle tag). */
    await expect(rowWith(table(page), "Cedar Support Co").getByTestId("company-status")).toHaveText("Active");
    await expect(rowWith(table(page), "Cedar Support Co")).toContainText("Trial");
    await expect(rowWith(table(page), "Dune Outbound").getByTestId("company-status")).toHaveText("Expired");
    await expect(rowWith(table(page), "Ember Clinic").getByTestId("company-status")).toHaveText("Deactivated");

    await expect(rowWith(table(page), "Acme Dental Group").getByTestId("company-period-left")).toHaveText("18 days left");
    await expect(rowWith(table(page), "Dune Outbound").getByTestId("company-period-left")).toHaveText("Overdue 4 days");
    await expect(rowWith(table(page), "Acme Dental Group")).toContainText(/Ends \d{1,2} [A-Z][a-z]{2} \d{4}/);

    const seats = rowWith(table(page), "Acme Dental Group").getByTestId("company-seats");
    await expect(seats).toContainText("11 of 12 used");
    await expect(seats).toContainText("1 revoked");
    await expect(rowWith(table(page), "Dune Outbound").getByTestId("company-seats")).not.toContainText("revoked");
    expectNothingEscaped(office);
  });

  test("no status is never a dash: Registration pending by the server's own rule, else No status with the raw value", async ({ page, office }) => {
    await office.open("/companies", { companies: [...(COMPANIES as Record<string, unknown>[]), ...ODD] });
    await expect(table(page).locator("tbody tr")).toHaveCount(7);
    const smart = rowWith(table(page), "Smart Education System").getByTestId("company-status");
    await expect(smart).toHaveText("No status");
    await expect(smart.locator("[title]")).toHaveAttribute("title", /sent no status/);
    const fresh = rowWith(table(page), "Fresh Signup Ltd").getByTestId("company-status");
    await expect(fresh).toHaveText("Registration pending");
    await expect(fresh.locator("[title]")).toHaveAttribute("title", /"PENDING"/);
    await expect(table(page)).not.toContainText("---");
    /* What the row does not carry is said, not made up. */
    await expect(rowWith(table(page), "Fresh Signup Ltd")).toContainText("No plan");
    await expect(rowWith(table(page), "Fresh Signup Ltd")).toContainText("Not sent");
    /* The whole name in its tooltip - first, before the day it became a customer. */
    await expect(table(page).getByText("Smart Education System International Academy of Applied Sciences")).toHaveAttribute("title", /^Smart Education System International Academy of Applied Sciences( - customer since .+)?$/);
  });

  test("the company's name and Manage stay in sight when the table is scrolled sideways", async ({ page, office }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await office.open("/companies");
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
    const box = page.locator("main .table-scroll").first();
    await box.evaluate((el) => (el.scrollLeft = el.scrollWidth));
    await settle(page);
    const manage = rowWith(table(page), "Acme Dental Group").getByRole("button", { name: "Manage" });
    const within = await manage.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const b = (el.closest(".table-scroll") as HTMLElement).getBoundingClientRect();
      return r.left >= b.left - 1 && r.right <= b.right + 1;
    });
    expect(within).toBe(true);
  });
});

test.describe("Companies - below 1024 px, a card each", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const size of NARROW) {
    test(`at ${size.width}px: cards, the same facts and actions, no sideways scroll`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await office.open("/companies");
      await expect(cards(page)).toHaveCount(5);
      await expect(table(page)).toBeHidden();
      const acme = card(page, "Acme Dental Group");
      await expect(acme.getByTestId("company-status")).toHaveText("Active");
      await expect(acme).toContainText("Business Professional");
      await expect(acme).toContainText("Monthly");
      await expect(acme).toContainText("$250.40");
      await expect(acme.getByTestId("company-seats")).toContainText("11 of 12 used");
      await expect(card(page, "Dune Outbound").getByTestId("company-period-left")).toHaveText("Overdue 4 days");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      expect(await outOfReach(page, "main")).toEqual([]);

      await acme.getByRole("button", { name: "Manage" }).click();
      await expect(drawer(page).getByRole("heading", { name: "Acme Dental Group" })).toBeVisible();
    });
  }

  test("bulk select works on the cards: select two, Manage selected opens on both", async ({ page, office }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await office.open("/companies");
    await expect(cards(page)).toHaveCount(5);
    await page.getByRole("checkbox", { name: "Select Bolt Logistics" }).check();
    await page.getByRole("checkbox", { name: "Select Dune Outbound" }).check();
    await expect(page.getByTestId("companies-selected")).toContainText("2 selected");
    await page.getByRole("button", { name: "Manage selected" }).click();
    await expect(drawer(page)).toContainText("Manage Selected Companies");
    await expect(drawer(page)).toContainText("Bolt Logistics");
    await expect(drawer(page)).toContainText("Dune Outbound");
  });

  test("select all on the page selects every card", async ({ page, office }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await office.open("/companies");
    await expect(cards(page)).toHaveCount(5);
    await page.getByRole("checkbox", { name: "Select all on this page" }).check();
    await expect(page.getByTestId("companies-selected")).toContainText("5 selected");
  });

  test("the pager fits a phone: Total on one line, nothing past the edge", async ({ page, office }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await office.open("/companies");
    await expect(cards(page)).toHaveCount(5);
    const total = page.getByRole("main").getByText("Total: 5", { exact: true });
    await total.scrollIntoViewIfNeeded();
    await expect(total).toBeVisible();
    /* One line: less than two of its own letters high. */
    const oneLine = await total.evaluate((el) => el.getBoundingClientRect().height < parseFloat(getComputedStyle(el).fontSize) * 2);
    expect(oneLine).toBe(true);
    const pager = total.locator("xpath=..");
    const right = await pager.evaluate((el) => el.getBoundingClientRect().right);
    expect(right).toBeLessThanOrEqual(390);
  });
});

test.describe("Companies - at short heights", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const size of SHORT) {
    test(`at ${size.width}x${size.height}: the toolbar and the pager in reach, one scroller, nothing sideways`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await office.open("/companies", { companyLogs: "real", companies: [...(COMPANIES as Record<string, unknown>[]), ...ODD] });
      const entries = page.getByRole("main").locator("tbody tr:visible, ul[aria-label='Companies'] > li:visible");
      await expect(entries).toHaveCount(7);
      await settle(page, 300);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "the page scrolls sideways").toBeLessThanOrEqual(0);
      /* The toolbar, whole, without scrolling. */
      for (const control of [page.getByPlaceholder("Company name or user email"), page.getByRole("button", { name: "Add company" }), page.getByRole("button", { name: "Refresh list" })]) {
        await expect(control).toBeInViewport({ ratio: 1 });
      }
      const scrollers = await verticalScrollers(page);
      /* At most one: on a tall enough window nothing needs to. */
      expect(scrollers.length, `one thing at most scrolls up and down: ${scrollers.join(" | ")}`).toBeLessThanOrEqual(1);
      /* The pager: in sight from 1024 px; below, at the end of the one page scroll. */
      const total = page.getByRole("main").getByText(/^Total: \d+$/);
      if (size.width >= 1024) {
        await expect(total).toBeInViewport({ ratio: 1 });
        await expect(entries.first()).toBeInViewport();
      } else {
        await total.scrollIntoViewIfNeeded();
        await expect(total).toBeInViewport({ ratio: 1 });
      }
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-short-${size.width}x${size.height}.png`) });
      expectNothingEscaped(office);
    });
  }
});

/* The user's own laptop is 1366x625 under the browser's bars: there the table
   fits, with nothing to scroll sideways and the wallet in view - and at
   1280x600 too. (Below 1440 px "Created on" is left out of the table: it is on
   the card and in the company name's tooltip.) */
test.describe("Companies - the table fits a laptop", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const size of [
    { width: 1366, height: 625 },
    { width: 1280, height: 600 },
  ]) {
    test(`at ${size.width}x${size.height}: nothing to scroll sideways, and Wallet wholly in view`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await office.open("/companies", { companyLogs: "real", companies: [...(COMPANIES as Record<string, unknown>[]), ...ODD] });
      await expect(table(page).locator("tbody tr")).toHaveCount(7);
      await settle(page, 300);
      const box = page.locator("main .table-scroll").first();
      const fit = await box.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
      expect(fit.scrollWidth, `the table is ${fit.scrollWidth - fit.clientWidth}px wider than its box`).toBeLessThanOrEqual(fit.clientWidth);
      /* Wallet: its heading and the first rows' amounts, whole, inside the table's box and the window. */
      const walletColumn = await table(page).evaluate((el) => Array.from(el.querySelectorAll("thead th")).findIndex((th) => /wallet/i.test(th.textContent || "")) + 1);
      expect(walletColumn, "the table has a Wallet column").toBeGreaterThan(0);
      const cells = [table(page).locator(`thead th:nth-child(${walletColumn})`), table(page).locator(`tbody tr:nth-child(1) td:nth-child(${walletColumn})`), table(page).locator(`tbody tr:nth-child(2) td:nth-child(${walletColumn})`)];
      for (const cell of cells) {
        await expect(cell).toBeInViewport({ ratio: 1 });
        const inside = await cell.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const b = (el.closest(".table-scroll") as HTMLElement).getBoundingClientRect();
          return r.left >= b.left - 1 && r.right <= b.right + 1;
        });
        expect(inside, "the wallet cell lies inside the table's box").toBe(true);
      }
      await expect(table(page).locator("tbody tr").first()).toContainText("$250.40");
      /* And Created on is left out of the table here, but said in the name's tooltip. */
      await expect(table(page).locator("thead th").first()).toBeHidden();
      await expect(rowWith(table(page), "Acme Dental Group").locator("[title*='customer since']").first()).toBeAttached();
      expectNothingEscaped(office);
    });
  }
});

test.describe("Companies - at every width", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("the list: no sideways scroll, nothing out of reach, a picture", async ({ page, office }) => {
    test.setTimeout(240_000);
    await office.open("/companies", { companyLogs: "real", companies: [...(COMPANIES as Record<string, unknown>[]), ...ODD] });
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await page.reload();
      const entries = page.getByRole("main").locator("tbody tr:visible, ul[aria-label='Companies'] > li:visible");
      await expect(entries).toHaveCount(7);
      await settle(page, 250);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${size.width}px: the page scrolls sideways`).toBeLessThanOrEqual(0);
      expect(await outOfReach(page, "main"), `${size.width}px: out of reach`).toEqual([]);
      await pictureOf(page, `${SHOT_TAG}-list-${size.width}`);

    }
    expectNothingEscaped(office);
  });
});

/* Only the pictures: run on the old build (E2E_DIST, E2E_SHOT_TAG=before) to see what was there. */
test.describe("Companies - pictures only", () => {
  test("a picture at every width", async ({ page, office }) => {
    test.skip(SHOT_TAG !== "before", "Set E2E_SHOT_TAG=before to take the pictures of an old build.");
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await office.open("/companies", { companyLogs: "real", companies: [...(COMPANIES as Record<string, unknown>[]), ...ODD] });
    for (const size of SHORT) {
      await page.setViewportSize(size);
      await page.reload();
      await page.waitForTimeout(1200);
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-short-${size.width}x${size.height}.png`) });
    }
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await page.reload();
      await page.waitForTimeout(1200);
      await pictureOf(page, `${SHOT_TAG}-list-${size.width}`);
    }
  });
});
