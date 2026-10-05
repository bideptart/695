import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, expectNothingEscaped, test } from "./support/session";
import { COMPANY } from "./support/api-mock";
import { settle, SHOTS_DIR } from "./support/layout";

/*
 * Number stock and Fax lines, brought to the standard of Companies, Plans and
 * Add-ons.
 *
 * Number stock: the figures are one row of chips - sold, not in use, held,
 * failed, expired, released ("never back on sale") and the carrier cost; a
 * sold number links to its company; from 1024 px the table's box is the one
 * scroller even on a short laptop window. Below 1024 px the table keeps its
 * own box, sideways with the number held (10-number-stock pins that design).
 *
 * Fax lines: who comes first - the company that bought the line (a link) and
 * the person who holds it, or nobody - then the number, the licence, the
 * pages, the state and Ask the carrier.
 *
 * At short heights the toolbar is in reach and, from 1024 px, one thing
 * scrolls. Pictures at every width (E2E_SHOT_TAG: "before" on the old build).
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
  { width: 390, height: 664 },
];

const SHOT_TAG = process.env.E2E_SHOT_TAG || "after";
const SHOTS = path.join(SHOTS_DIR, "22-stock-fax");

const stockTable = (page: Page) => page.getByRole("main").getByTestId("stock-table");
const stockLoaded = (page: Page) => expect(stockTable(page).locator("tbody tr").filter({ hasText: /\d{10,}/ }).first()).toBeVisible();
const faxLoaded = (page: Page) => expect(page.getByRole("main").locator("[data-fax-line], tbody tr").filter({ hasText: /\d{10,}/ }).first()).toBeVisible();

const verticalScrollers = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll("main, main *"))
      .filter((el) => {
        const style = getComputedStyle(el);
        return /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1 && (el as HTMLElement).offsetParent !== null;
      })
      .map((el) => (el.getAttribute("data-testid") || el.className.toString()).slice(0, 60)),
  );

const shot = async (page: Page, name: string) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

test.describe("Number stock - the figures and the rows", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("one row of figures: sold, not in use, held, failed, expired, released never back on sale, carrier cost", async ({ page, office }) => {
    await office.open("/did-inventory");
    await stockLoaded(page);
    const figures = page.getByTestId("stock-totals");
    for (const label of ["Sold, in use", "Not in use", "Held", "Failed", "Expired", "Released", "Carrier cost"]) {
      await expect(figures.locator("[data-tile]").filter({ hasText: label }).first(), label).toBeVisible();
    }
    await expect(figures.locator("[data-tile]").filter({ hasText: "Released" })).toHaveAttribute("title", /never back on sale/);
    await expect(figures.locator("[data-tile]").filter({ hasText: "Held" })).toContainText(/\d/);
    /* One row on a laptop: every chip's top is the same. */
    await page.setViewportSize({ width: 1440, height: 900 });
    await settle(page);
    const tops = await figures.locator("[data-tile]").evaluateAll((tiles) => new Set(tiles.map((tile) => Math.round(tile.getBoundingClientRect().top))).size);
    expect(tops).toBe(1);
  });

  test("a sold number links to the company it was sold to", async ({ page, office }) => {
    await office.open("/did-inventory");
    await stockLoaded(page);
    const row = stockTable(page).locator("tbody tr").filter({ hasText: "14155551003" }).first();
    await expect(row).toContainText("Acme Dental Group");
    await expect(row.getByRole("link").first()).toHaveAttribute("href", `/company-info/${COMPANY.ACME}/plan-details`);
  });

  /* Below 1024 px the stock keeps the design 10-number-stock pins: a table in
     its own box (sideways with the number held, up and down with the wheel),
     never shorter than five rows, the page scrolling down to it. */
  for (const size of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
  ]) {
    test(`at ${size.width}px: nothing sideways, the figures wrap and stay whole`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await office.open("/did-inventory");
      await stockLoaded(page);
      await settle(page, 200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      const outside = await page.getByTestId("stock-totals").locator("[data-tile]").evaluateAll((tiles) => tiles.filter((tile) => tile.getBoundingClientRect().right > window.innerWidth + 1).length);
      expect(outside).toBe(0);
    });
  }
});

test.describe("Fax lines - who comes first", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("on a laptop the company and the holder lead, the company is a link, then the number", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await office.open("/fax-lines");
    await faxLoaded(page);
    const heads = page.getByRole("main").locator("thead th");
    await expect(heads.first()).toHaveText(/^Company/);
    const acme = page.getByRole("main").locator("tbody tr").filter({ hasText: "Acme Dental Group" }).first();
    await expect(acme.getByRole("link", { name: "Acme Dental Group" })).toHaveAttribute("href", `/company-info/${COMPANY.ACME}/plan-details`);
    await expect(acme.getByRole("button", { name: /Show only Acme Dental Group/ })).toBeVisible();
    await expect(page.getByRole("main").locator("tbody tr").filter({ hasText: /nobody/i }).first()).toBeVisible();
    await expect(acme.getByRole("button", { name: /ask the carrier/i })).toBeVisible();
  });

  test("on a phone each card leads with the company, then who holds it, then the number", async ({ page, office }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await office.open("/fax-lines");
    await faxLoaded(page);
    const card = page.locator("[data-fax-card]").first();
    const text = (await card.innerText()).replace(/\s+/g, " ");
    const company = text.search(/Acme Dental Group|Bolt Logistics|Cedar Support Co|Dune Outbound|Ember Clinic/);
    const holder = text.search(/Belongs to/);
    const number = text.search(/\+\d{10,}/);
    expect(company, text).toBeGreaterThanOrEqual(0);
    expect(company).toBeLessThan(holder);
    expect(holder).toBeLessThan(number);
  });

  test("on a company's own page the number still leads", async ({ page, office }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await office.open(`/company-info/${COMPANY.ACME}/plan-details`);
    const panel = page.getByTestId("fax-lines-panel");
    await expect(panel).toBeVisible();
    const heads = panel.locator("thead th");
    if (await heads.count()) await expect(heads.first()).toHaveText(/number/i);
  });
});

test.describe("Number stock and Fax lines - every width and short heights", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("pictures at every width, nothing sideways", async ({ page, office }) => {
    test.setTimeout(240_000);
    await office.open("/did-inventory");
    await stockLoaded(page);
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await settle(page, 250);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `stock ${size.width}`).toBeLessThanOrEqual(0);
      await shot(page, `${SHOT_TAG}-stock-${size.width}`);
    }
    await office.open("/fax-lines");
    await faxLoaded(page);
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await settle(page, 250);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `fax ${size.width}`).toBeLessThanOrEqual(0);
      await shot(page, `${SHOT_TAG}-fax-${size.width}`);
    }
    expectNothingEscaped(office);
  });

  for (const size of SHORT) {
    test(`at ${size.width}x${size.height}: the search in reach, one scroller from 1024 px, in both`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await office.open("/did-inventory");
      await stockLoaded(page);
      await settle(page, 250);
      await expect(page.getByRole("main").getByRole("searchbox")).toBeInViewport({ ratio: 1 });
      let scrollers = await verticalScrollers(page);
      if (size.width >= 1024) {
        expect(scrollers.length, `stock: one scroller: ${scrollers.join(" | ")}`).toBeLessThanOrEqual(1);
        await expect(page.getByTestId("pager-words").first()).toBeInViewport({ ratio: 1 });
      }
      await shot(page, `${SHOT_TAG}-short-stock-${size.width}x${size.height}`);

      await office.open("/fax-lines");
      await faxLoaded(page);
      await settle(page, 250);
      await expect(page.getByRole("main").getByRole("searchbox")).toBeInViewport({ ratio: 1 });
      if (size.width >= 1024) {
        scrollers = await verticalScrollers(page);
        expect(scrollers.length, `fax: one scroller: ${scrollers.join(" | ")}`).toBeLessThanOrEqual(1);
      }
      await shot(page, `${SHOT_TAG}-short-fax-${size.width}x${size.height}`);
    });
  }
});

/* Only the pictures: run on the old build (E2E_DIST, E2E_SHOT_TAG=before). */
test.describe("Number stock and Fax lines - pictures only", () => {
  test("a picture at every width and short height", async ({ page, office }) => {
    test.skip(SHOT_TAG !== "before", "Set E2E_SHOT_TAG=before to take the pictures of an old build.");
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [where, name] of [
      ["/did-inventory", "stock"],
      ["/fax-lines", "fax"],
    ] as const) {
      await office.open(where);
      await page.waitForTimeout(1500);
      for (const size of WIDTHS) {
        await page.setViewportSize(size);
        await settle(page, 300);
        await shot(page, `${SHOT_TAG}-${name}-${size.width}`);
      }
      for (const size of SHORT) {
        await page.setViewportSize(size);
        await settle(page, 300);
        await shot(page, `${SHOT_TAG}-short-${name}-${size.width}x${size.height}`);
      }
    }
  });
});
