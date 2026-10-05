import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, expectNothingEscaped, drawer, rowWith } from "./support/session";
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
 *   - the drawer's close button is inside the panel, in reach, at every width.
 * And a full-length picture of the list per width, and of two drawers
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
    await expect(rowWith(table(page), "Cedar Support Co").getByTestId("company-status")).toHaveText("Trial");
    await expect(rowWith(table(page), "Dune Outbound").getByTestId("company-status")).toHaveText("Expired");
    await expect(rowWith(table(page), "Ember Clinic").getByTestId("company-status")).toHaveText("Inactive");

    await expect(rowWith(table(page), "Acme Dental Group").getByTestId("company-period-left")).toHaveText("18 days left");
    await expect(rowWith(table(page), "Dune Outbound").getByTestId("company-period-left")).toHaveText("Overdue 4 days");
    await expect(rowWith(table(page), "Acme Dental Group")).toContainText(/Ends \d{1,2} [A-Z][a-z]{2} \d{4}/);

    const seats = rowWith(table(page), "Acme Dental Group").getByTestId("company-seats");
    await expect(seats).toContainText("11 of 12 used");
    await expect(seats).toContainText("1 revoked");
    await expect(rowWith(table(page), "Dune Outbound").getByTestId("company-seats")).not.toContainText("revoked");
    expectNothingEscaped(office);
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

test.describe("Drawers - the close button is inside the panel", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const size of WIDTHS) {
    test(`at ${size.width}px: Close is inside the panel, in reach, and closes it`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await office.open("/companies");
      const entries = page.getByRole("main").locator("tbody tr:visible, ul[aria-label='Companies'] > li:visible");
      await entries.filter({ hasText: "Acme Dental Group" }).getByRole("button", { name: "Manage" }).click();
      const panel = drawer(page);
      await expect(panel.getByRole("heading", { name: "Acme Dental Group" })).toBeVisible();
      await settle(page, 350);
      const close = panel.getByRole("button", { name: "Close", exact: true });
      const at = await close.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const p = (el.closest("#drawer-example") as HTMLElement).getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          inside: r.left >= p.left && r.right <= p.right && r.top >= p.top,
          inWindow: r.left >= 0 && r.right <= window.innerWidth && r.top >= 0,
          onTop: top === el || el.contains(top),
          size: Math.round(r.width),
        };
      });
      expect(at).toEqual({ inside: true, inWindow: true, onTop: true, size: 36 });
      await close.click();
      await expect(page.locator("#drawer-example.translate-x-0")).toHaveCount(0);
    });
  }
});

test.describe("Companies - at every width", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("the list, the Manage drawer and the Add company drawer: no sideways scroll, pictures", async ({ page, office }) => {
    test.setTimeout(240_000);
    await office.open("/companies", { companyLogs: "real" });
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await page.reload();
      const entries = page.getByRole("main").locator("tbody tr:visible, ul[aria-label='Companies'] > li:visible");
      await expect(entries).toHaveCount(5);
      await settle(page, 250);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${size.width}px: the page scrolls sideways`).toBeLessThanOrEqual(0);
      expect(await outOfReach(page, "main"), `${size.width}px: out of reach`).toEqual([]);
      await pictureOf(page, `${SHOT_TAG}-list-${size.width}`);

      await entries.filter({ hasText: "Acme Dental Group" }).getByRole("button", { name: "Manage" }).click();
      await expect(drawer(page).getByRole("heading", { name: "Acme Dental Group" })).toBeVisible();
      await settle(page, 400);
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-manage-${size.width}.png`) });
      await drawer(page).getByRole("button", { name: "Close", exact: true }).click();
      await expect(page.locator("#drawer-example.translate-x-0")).toHaveCount(0);

      await page.getByRole("button", { name: "Add company" }).click();
      await expect(page.locator("#drawer-example.translate-x-0")).toBeVisible();
      await settle(page, 400);
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-add-company-${size.width}.png`) });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${size.width}px: Add company scrolls sideways`).toBeLessThanOrEqual(0);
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
    await office.open("/companies", { companyLogs: "real" });
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await page.reload();
      await page.waitForTimeout(1200);
      await pictureOf(page, `${SHOT_TAG}-list-${size.width}`);
      const manage = page.getByRole("main").getByRole("button", { name: "Manage" }).first();
      if (await manage.isVisible().catch(() => false)) {
        await manage.click();
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-manage-${size.width}.png`) });
        await page.keyboard.press("Escape");
        await page.reload();
        await page.waitForTimeout(1000);
      }
      const add = page.getByRole("button", { name: "Add company" });
      if (await add.isVisible().catch(() => false)) {
        await add.click();
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-add-company-${size.width}.png`) });
      }
    }
  });
});
