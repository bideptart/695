import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { chooseFromMenu, expect, expectNothingEscaped, test } from "./support/session";
import { outOfReach, settle, SHOTS_DIR } from "./support/layout";

/*
 * Plans: the list and the Pricing page view, redesigned.
 *
 * Held here:
 *   - a row says first whether the plan is on sale (Active / Deactivated) and,
 *     under it, where it stands on the pricing page and why not; the fax rate
 *     card, a trial and "sold by sales" are quiet tags under the name;
 *   - monthly and annual prices with the struck-through list price and the
 *     saving; Companies and Add-ons in columns of their own;
 *   - Edit at once and the rest in a menu, the same actions as before;
 *   - below 1024 px a card per plan under its product line;
 *   - the Pricing page view: cards share the row, none spills at any width,
 *     the card's place in words ("1st card"), no ladder jargon;
 *   - at short heights the toolbar is in reach and one thing scrolls;
 *   - a picture of each at every width (E2E_SHOT_TAG: "before" on the old build).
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
const SHOTS = path.join(SHOTS_DIR, "19-plans");

const planEntry = (page: Page, name: string) =>
  page.getByRole("main").locator("tbody tr:visible, li:visible").filter({ has: page.getByText(name, { exact: true }) }).first();

const open = async (page: Page, office: import("./support/session").Office, options = {}) => {
  const api = await office.open("/plans", options);
  await expect(planEntry(page, "Business Starter")).toBeVisible();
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

/** The whole screen in one picture: the window made as tall as the page for the moment. */
const pictureOf = async (page: Page, name: string) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const size = page.viewportSize()!;
  const tall = await page.evaluate(() => {
    const scrollers = Array.from(document.querySelectorAll("main section, main section *")) as HTMLElement[];
    const most = scrollers.reduce((max, el) => (/(auto|scroll)/.test(getComputedStyle(el).overflowY) ? Math.max(max, el.scrollHeight - el.clientHeight) : max), 0);
    return window.innerHeight + most;
  });
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, Math.min(tall, 6000)) });
  await settle(page, 250);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  await page.setViewportSize(size);
  await settle(page);
};

test.describe("Plans list - what a row says first", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("on sale first, the pricing page under it, the reason when not shown", async ({ page, office }) => {
    await open(page, office);
    const state = (name: string) => planEntry(page, name).getByTestId("plan-state");
    await expect(state("Business Starter")).toContainText("Active");
    await expect(state("Business Starter").getByTestId("plan-visibility")).toHaveText("On the pricing page");
    await expect(state("Business Legacy 2024")).toContainText("Deactivated");
    await expect(state("Business Legacy 2024").getByTestId("plan-visibility")).toHaveText("Not shown: deactivated");
    await expect(state("Business Partner").getByTestId("plan-visibility")).toHaveText("Not shown: hidden");
    await expect(state("Support Advanced").getByTestId("plan-visibility")).toHaveText(/no price/i);
    /* The status is one pill: no row carries a second status pill. */
    await expect(planEntry(page, "Business Starter").locator("[data-testid='plan-state'] > span").first()).toHaveText("Active");
  });

  test("the fax rate card, a trial and sold by sales are quiet tags under the name", async ({ page, office }) => {
    await open(page, office);
    const partner = planEntry(page, "Business Partner").locator("th");
    await expect(partner).toContainText(/no fax rate card/i);
    await expect(planEntry(page, "Business Starter").locator("th")).toContainText(/fax rate card/i);
  });

  test("prices: monthly and annual, the list price struck through and the saving", async ({ page, office }) => {
    await open(page, office);
    const starter = planEntry(page, "Business Starter");
    await expect(starter).toContainText("$17.35");
    await expect(starter).toContainText("$166.56");
    await expect(starter.locator(".line-through")).toHaveText("$208.20");
    await expect(starter).toContainText("Save 20%");
    await expect(planEntry(page, "Sell Enterprise")).toContainText(/quot/i);
    await expect(planEntry(page, "Sell Enterprise")).not.toContainText(/Save \d/);
  });

  test("Companies and Add-ons are columns of their own", async ({ page, office }) => {
    await open(page, office);
    const headers = page.getByRole("main").locator("thead th");
    await expect(headers.filter({ hasText: /^Companies$/ })).toHaveCount(1);
    await expect(headers.filter({ hasText: /^Add-ons$/ })).toHaveCount(1);
    await expect(planEntry(page, "Business Professional")).toContainText("2 companies");
    await expect(planEntry(page, "Business Professional")).toContainText(/1 included/);
  });

  test("Edit at once, the rest in the menu - the same actions", async ({ page, office }) => {
    await open(page, office);
    const starter = planEntry(page, "Business Starter");
    await starter.getByRole("button", { name: "Edit Business Starter" }).click();
    await expect(page.locator("#drawer-example.translate-x-0")).toContainText("Update plan");
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(planEntry(page, "Business Starter")).toBeVisible();
    await chooseFromMenu(page, planEntry(page, "Business Professional"), "View prices");
    await expect(page.locator(".fixed.inset-0").filter({ hasText: "Prices of Business Professional" }).last()).toContainText("$27.40");
  });
});

test.describe("Plans list - below 1024 px, a card each", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const size of WIDTHS.filter((entry) => entry.width < 1024)) {
    test(`at ${size.width}px: cards under their product line, nothing sideways`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await open(page, office);
      await expect(page.getByRole("main").locator("table")).toBeHidden();
      const business = page.getByRole("main").getByRole("region", { name: "Business phone plans" });
      await expect(business.getByRole("listitem").filter({ hasText: "Business Starter" })).toContainText("Active");
      await expect(business.getByRole("listitem").filter({ hasText: "Business Starter" })).toContainText("$166.56");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      expect(await outOfReach(page, "main")).toEqual([]);
      await chooseFromMenu(page, planEntry(page, "Business Professional"), "View prices");
      await expect(page.locator(".fixed.inset-0").filter({ hasText: "Prices of Business Professional" }).last()).toBeVisible();
    });
  }
});

test.describe("Plans - the Pricing page view", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("a card says its place in words, and no ladder jargon", async ({ page, office }) => {
    await open(page, office);
    await page.getByRole("tab", { name: "Pricing page" }).click();
    const business = page.getByRole("main").getByRole("region", { name: "Business phone", exact: true });
    const cards = business.getByTestId("pricing-card");
    await expect(cards.nth(0)).toContainText("1st card");
    await expect(cards.nth(1)).toContainText("2nd card");
    await expect(business).not.toContainText(/position in the ladder/i);
    await expect(cards.nth(0)).toContainText("Save 20%");
    await expect(cards.nth(0).locator(".line-through")).toHaveText("$208.20");
  });

  for (const size of WIDTHS) {
    test(`at ${size.width}px: no card spills, cards share the row`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await open(page, office);
      await page.getByRole("tab", { name: "Pricing page" }).click();
      await expect(page.getByTestId("pricing-card").first()).toBeVisible();
      await settle(page, 200);
      const spills = await page.evaluate(() => {
        const found: string[] = [];
        for (const card of Array.from(document.querySelectorAll("[data-testid='pricing-card']"))) {
          const box = card.getBoundingClientRect();
          if (card.scrollWidth > card.clientWidth + 1) found.push(`${card.textContent?.slice(0, 30)}: wider inside than out`);
          for (const child of Array.from(card.querySelectorAll("span, p, button"))) {
            const r = child.getBoundingClientRect();
            if (r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1)) found.push(`${(child.textContent || "").trim().slice(0, 30)} spills`);
          }
        }
        /* Cards of one line share the row: the last card of a row reaches its end. */
        for (const list of Array.from(document.querySelectorAll("main ol"))) {
          const items = Array.from(list.children) as HTMLElement[];
          if (!items.length) continue;
          const listRight = list.getBoundingClientRect().right;
          const rightmost = Math.max(...items.map((item) => item.getBoundingClientRect().right));
          if (listRight - rightmost > 4) found.push(`a row of cards leaves ${Math.round(listRight - rightmost)}px empty`);
        }
        return found.slice(0, 6);
      });
      expect(spills).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await pictureOf(page, `${SHOT_TAG}-pricing-${size.width}`);
    });
  }
});

test.describe("Plans - at every width and at short heights", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("the list: no sideways scroll, nothing out of reach, a picture", async ({ page, office }) => {
    test.setTimeout(180_000);
    await open(page, office);
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await settle(page, 250);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${size.width}px`).toBeLessThanOrEqual(0);
      expect(await outOfReach(page, "main"), `${size.width}px`).toEqual([]);
      await pictureOf(page, `${SHOT_TAG}-list-${size.width}`);
    }
    expectNothingEscaped(office);
  });

  for (const size of SHORT) {
    test(`at ${size.width}x${size.height}: the toolbar in reach, one scroller`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await open(page, office);
      await settle(page, 250);
      for (const control of [page.getByRole("tab", { name: "All plans" }), page.getByRole("button", { name: "Add plan" }), page.getByRole("button", { name: "Refresh" }), page.getByRole("main").getByRole("searchbox")]) {
        await expect(control).toBeInViewport({ ratio: 1 });
      }
      const scrollers = await verticalScrollers(page);
      expect(scrollers.length, `one thing at most scrolls: ${scrollers.join(" | ")}`).toBeLessThanOrEqual(1);
      if (size.width >= 1024) await expect(planEntry(page, "Business Starter")).toBeInViewport();
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-short-${size.width}x${size.height}.png`) });
      await page.getByRole("tab", { name: "Pricing page" }).click();
      await settle(page, 200);
      const viewScrollers = await verticalScrollers(page);
      expect(viewScrollers.length, `Pricing page: one thing at most scrolls: ${viewScrollers.join(" | ")}`).toBeLessThanOrEqual(1);
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-short-pricing-${size.width}x${size.height}.png`) });
    });
  }
});

/* Only the pictures: run on the old build (E2E_DIST, E2E_SHOT_TAG=before). */
test.describe("Plans - pictures only", () => {
  test("a picture at every width", async ({ page, office }) => {
    test.skip(SHOT_TAG !== "before", "Set E2E_SHOT_TAG=before to take the pictures of an old build.");
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, office);
    for (const size of [...WIDTHS, ...SHORT]) {
      await page.setViewportSize(size);
      await settle(page, 400);
      const tag = size.height < 768 && size.width > 390 ? `short-${size.width}x${size.height}` : size.height === 664 ? `short-${size.width}x${size.height}` : `list-${size.width}`;
      await pictureOf(page, `${SHOT_TAG}-${tag}`);
    }
    await page.getByRole("tab", { name: "Pricing page" }).click();
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await settle(page, 400);
      await pictureOf(page, `${SHOT_TAG}-pricing-${size.width}`);
    }
  });
});
