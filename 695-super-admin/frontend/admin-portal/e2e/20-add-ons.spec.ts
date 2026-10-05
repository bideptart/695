import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { chooseFromMenu, expect, expectNothingEscaped, test } from "./support/session";
import { outOfReach, settle, SHOTS_DIR } from "./support/layout";

/*
 * Add-ons: the list and the "Add-ons by plan" grid, redesigned.
 *
 * Held here:
 *   - a row says on sale or not and why, its price and one-off fee, the
 *     figures it grants ("pages / line · per fax", "not set" in words), its
 *     reach over the plans in parts, its order, and the does-nothing warning
 *     as a tag of its own;
 *   - Edit at once, the rest in the icon menu - the same actions;
 *   - below 1024 px a card per add-on; one scroller at short heights;
 *   - the grid: a cell's state is a chip readable without hovering, the
 *     explanation is one line, and the grid keeps its own box;
 *   - pictures at every width (E2E_SHOT_TAG: "before" on the old build).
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
const SHOTS = path.join(SHOTS_DIR, "20-add-ons");

const addonEntry = (page: Page, name: string) =>
  page.getByRole("main").locator("tbody tr:visible, li:visible").filter({ has: page.getByText(name, { exact: true }) }).first();

const open = async (page: Page, office: import("./support/session").Office, options = {}) => {
  const api = await office.open("/add-ons", options);
  await expect(addonEntry(page, "Paper-free fax")).toBeVisible();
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

const pictureOf = async (page: Page, name: string) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const size = page.viewportSize()!;
  const tall = await page.evaluate(() => {
    const boxes = Array.from(document.querySelectorAll("main section, main section *")) as HTMLElement[];
    const most = boxes.reduce((max, el) => (/(auto|scroll)/.test(getComputedStyle(el).overflowY) ? Math.max(max, el.scrollHeight - el.clientHeight) : max), 0);
    return window.innerHeight + most;
  });
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, Math.min(tall, 6000)) });
  await settle(page, 250);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  await page.setViewportSize(size);
  await settle(page);
};

test.describe("Add-ons list - what a row says", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("on sale or not, with the reason in words", async ({ page, office }) => {
    await open(page, office);
    await expect(addonEntry(page, "Paper-free fax").getByTestId("addon-sale")).toContainText("On sale");
    const brand = addonEntry(page, "Texting brand registration").getByTestId("addon-sale");
    await expect(brand).toContainText("Not sold here");
    await expect(brand.locator("span").last()).not.toHaveText("");
    await expect(addonEntry(page, "Launch bundle 2024").getByTestId("addon-sale")).toContainText("Deactivated");
  });

  test("price and one-off fee; the fax add-on's grants in one line", async ({ page, office }) => {
    await open(page, office);
    await expect(addonEntry(page, "International calling pool")).toContainText("$13.80");
    await expect(addonEntry(page, "International calling pool")).toContainText(/\$4\.50 once/);
    const grants = addonEntry(page, "Paper-free fax").getByTestId("addon-grants");
    await expect(grants).toHaveText(/^[\d,]+ pages? \/ line · ([\d,]+ per fax|per fax: not set)$|pages included: not set/);
    await expect(grants).toHaveAttribute("title", /Pages included per line, per month/);
  });

  test("its reach over the plans, a part each, in planCountsOf's words", async ({ page, office }) => {
    await open(page, office);
    const reach = addonEntry(page, "Paper-free fax").getByTestId("addon-reach");
    await expect(reach).toContainText("1 included");
    await expect(reach).toContainText("1 own price");
    await expect(reach).toContainText("1 not sold");
    await expect(reach).toHaveAttribute("title", /1 included, 1 own price/);
  });

  test("does nothing is its own tag; Edit at once and the rest in the menu", async ({ page, office }) => {
    await open(page, office);
    await expect(addonEntry(page, "Live wallboard").getByRole("alert")).toContainText(/can be bought and does nothing/i);
    await addonEntry(page, "Call notes").getByRole("button", { name: "Edit Call notes" }).click();
    await expect(page.locator("#drawer-example.translate-x-0")).toContainText("Edit add-on");
    await page.reload();
    await expect(addonEntry(page, "Call notes")).toBeVisible();
    await chooseFromMenu(page, addonEntry(page, "Call notes"), "Deactivate");
    await expect(page.locator(".fixed.inset-0").filter({ hasText: /Deactivate "Call notes"\?/ }).last()).toBeVisible();
  });

  for (const size of WIDTHS.filter((entry) => entry.width < 1024)) {
    test(`at ${size.width}px: a card each, nothing sideways`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await open(page, office);
      await expect(page.getByRole("main").locator("table")).toBeHidden();
      const fax = page.getByTestId("addon-cards").getByRole("listitem").filter({ hasText: "Paper-free fax" });
      await expect(fax).toContainText("On sale");
      await expect(fax.getByTestId("addon-reach")).toContainText("1 included");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      expect(await outOfReach(page, "main")).toEqual([]);
    });
  }
});

test.describe("Add-ons by plan - readable cells, room for the grid", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("a cell's state is a chip; the explanation is one line, opened when wanted", async ({ page, office }) => {
    await open(page, office);
    await page.getByRole("main").getByRole("tab", { name: "Add-ons by plan" }).click();
    const grid = page.getByRole("main").getByRole("table", { name: /how each plan sells each add-on/i });
    const cell = (plan: string, addon: string) => grid.getByRole("radiogroup", { name: `How ${plan} sells ${addon}`, exact: true }).locator("xpath=ancestor::td[1]");
    await expect(cell("Business Professional", "Paper-free fax").locator("span[title]").first()).toHaveText(/included/i);
    await expect(cell("Business Partner", "Paper-free fax").locator("span[title]").first()).toHaveText(/not sold/i);
    const note = page.getByRole("main").locator("details");
    await expect(note.locator("summary")).toHaveText("When a change takes effect");
    await expect(note.locator("li").first()).toBeHidden();
    await note.locator("summary").click();
    await expect(note.locator("li").first()).toBeVisible();
  });
});

test.describe("Add-ons - every width and short heights", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("the list and the grid: no sideways scroll, a picture", async ({ page, office }) => {
    test.setTimeout(240_000);
    await open(page, office);
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await settle(page, 250);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${size.width}px`).toBeLessThanOrEqual(0);
      expect(await outOfReach(page, "main"), `${size.width}px`).toEqual([]);
      await pictureOf(page, `${SHOT_TAG}-list-${size.width}`);
    }
    await page.getByRole("main").getByRole("tab", { name: "Add-ons by plan" }).click();
    await expect(page.getByRole("main").getByRole("table", { name: /how each plan sells each add-on/i })).toBeVisible();
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await settle(page, 250);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `grid ${size.width}px`).toBeLessThanOrEqual(0);
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-grid-${size.width}.png`) });
    }
    expectNothingEscaped(office);
  });

  for (const size of SHORT) {
    test(`at ${size.width}x${size.height}: the toolbar in reach, one scroller, in both views`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await open(page, office);
      await settle(page, 250);
      for (const control of [page.getByRole("button", { name: "Add add-on" }), page.getByRole("button", { name: "Refresh" }), page.getByRole("main").getByRole("searchbox")]) {
        await expect(control).toBeInViewport({ ratio: 1 });
      }
      let scrollers = await verticalScrollers(page);
      expect(scrollers.length, `list: one thing at most scrolls: ${scrollers.join(" | ")}`).toBeLessThanOrEqual(1);
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-short-${size.width}x${size.height}.png`) });

      await page.getByRole("main").getByRole("tab", { name: "Add-ons by plan" }).click();
      const grid = page.getByRole("main").getByRole("table", { name: /how each plan sells each add-on/i });
      await expect(grid).toBeVisible();
      await settle(page, 250);
      await expect(page.getByRole("main").getByRole("button", { name: /^Save changes$/ })).toBeInViewport({ ratio: 1 });
      scrollers = await verticalScrollers(page);
      expect(scrollers.length, `grid: one thing at most scrolls: ${scrollers.join(" | ")}`).toBeLessThanOrEqual(1);
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-short-grid-${size.width}x${size.height}.png`) });
    });
  }
});

/* Only the pictures: run on the old build (E2E_DIST, E2E_SHOT_TAG=before). */
test.describe("Add-ons - pictures only", () => {
  test("a picture at every width", async ({ page, office }) => {
    test.skip(SHOT_TAG !== "before", "Set E2E_SHOT_TAG=before to take the pictures of an old build.");
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, office);
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await settle(page, 400);
      await pictureOf(page, `${SHOT_TAG}-list-${size.width}`);
    }
    for (const size of SHORT) {
      await page.setViewportSize(size);
      await settle(page, 400);
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-short-${size.width}x${size.height}.png`) });
    }
    await page.getByRole("main").getByRole("tab", { name: "Add-ons by plan" }).click();
    await page.waitForTimeout(1500);
    for (const size of [...WIDTHS, ...SHORT]) {
      await page.setViewportSize(size);
      await settle(page, 400);
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-${size.height < 768 || size.height === 664 ? `short-grid-${size.width}x${size.height}` : `grid-${size.width}`}.png`) });
    }
  });
});
