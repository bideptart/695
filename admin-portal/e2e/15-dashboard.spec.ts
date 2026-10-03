import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, expectNothingEscaped } from "./support/session";
import { FAX_LINES, refusal, stockRows } from "./support/api-mock";
import { COMPANY_LOGS } from "./support/dashboard-mock";
import { outOfReach, settle, SHOTS_DIR } from "./support/layout";

/*
 * The dashboard: the platform at a glance.
 *
 * What is held here:
 *   - every figure on it comes from an answer of the mocked API, and a figure
 *     the server did not send says "Not available" - never 0;
 *   - each of the five endpoints is asked once;
 *   - a section whose endpoint fails, is empty or is refused says so in its own
 *     card, and the rest of the page carries on;
 *   - at every width from a phone to a wide screen the page never scrolls
 *     sideways, no card overlaps another, nothing is cut off out of reach;
 *   - a full-length picture per width (E2E_SHOT_TAG names the set: "before"
 *     on the old build, "after" on this one).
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

const SHOT_TAG = process.env.E2E_SHOT_TAG || "after";
const SHOTS = path.join(SHOTS_DIR, "15-dashboard");

const kpi = (page: Page, id: string) => page.getByTestId(`kpi-${id}-value`);

/** Waits for every card to have its answer: no skeleton left. */
const settled = async (page: Page) => {
  await expect(page.getByTestId("dashboard")).toBeVisible();
  await expect(page.locator("[aria-busy='true']")).toHaveCount(0);
  await settle(page);
};

/** The dashboard, whole, in one picture: the window made as tall as the page for the moment. */
const pictureOf = async (page: Page, name: string) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const size = page.viewportSize()!;
  const tall = await page.evaluate(() => {
    const scroller = document.querySelector("main > div");
    return scroller ? scroller.scrollHeight + 68 : document.documentElement.scrollHeight;
  });
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, Math.min(tall, 6000)) });
  await settle(page, 200);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  await page.setViewportSize(size);
  await settle(page);
};

test.describe("Dashboard - the figures and where they come from", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("every headline figure is the server's, and each endpoint is asked once", async ({ page, office }) => {
    const api = await office.open("/dashboard", { dashboard: "full", companyLogs: "real" });
    await settled(page);

    await expect(kpi(page, "companies")).toHaveText(String(COMPANY_LOGS.total));
    await expect(page.getByTestId("kpi-companies-note")).toHaveText(`${COMPANY_LOGS.active_plan} active · ${COMPANY_LOGS.trial_plan} on trial`);
    const live = FAX_LINES.filter((line) => line.state === "live").length;
    await expect(kpi(page, "fax")).toHaveText(String(live));
    const inUse = stockRows(64).filter((row) => row.state === "assigned").length;
    await expect(kpi(page, "numbers")).toHaveText(String(inUse));
    await expect(kpi(page, "billing")).toHaveText(/^\$[\d,.]+k?$/);
    /* Billing counts every record, whatever its status - and the tile says so. */
    await expect(page.getByTestId("kpi-billing-note")).toContainText("All records");
    await expect(kpi(page, "users")).toHaveText(/^\d[\d,]*$/);

    for (const path of ["admin/dashboard", "admin/company/list", "admin/plan/list", "admin/did/inventory/levels"]) {
      expect(api.count(path), `${path} is asked once`).toBe(1);
    }
    expect(api.to("admin/fax/lines").filter((call) => call.path.endsWith("admin/fax/lines"))).toHaveLength(1);
    expect(api.lastBody("admin/fax/lines")).toMatchObject({ state: "live", page: 1, limit: 1 });
    expect(api.lastBody("admin/company/list")).toMatchObject({ page: 1, limit: 1 });
    expectNothingEscaped(office);
  });

  test("needs attention says what the counts say, and links to the screen", async ({ page, office }) => {
    await office.open("/dashboard", { dashboard: "full", companyLogs: "real" });
    await settled(page);
    const list = page.getByTestId("attention-list");
    await expect(list.getByTestId("attention-failed-payments")).toContainText("$48.75 in failed payments in");
    await expect(list.getByTestId("attention-expired")).toContainText(`${COMPANY_LOGS.expired_plan} companies have an expired plan`);
    await expect(list.getByTestId("attention-renewals")).toContainText(`${COMPANY_LOGS.upcoming_renew_plan} plans renew on`);
    await expect(list.getByTestId("attention-pending")).toContainText(`${COMPANY_LOGS.registration_pending} sign-ups have not finished registering`);
    await list.getByTestId("attention-expired").click();
    await expect(page).toHaveURL(/\/companies$/);
  });

  test("the call series' stand-in of noughts is said as such, not drawn as no calls", async ({ page, office }) => {
    await office.open("/dashboard", { dashboard: "full" });
    await settled(page);
    const activity = page.getByTestId("dash-activity");
    await expect(activity.getByTestId("activity-meetings-chart")).toBeVisible();
    await activity.getByRole("tab", { name: "Calls" }).click();
    await expect(activity.getByTestId("activity-calls-missing")).toContainText("stand-in of noughts");
    await expect(activity.getByTestId("activity-calls-chart")).toHaveCount(0);
  });

  test("calls read for real are drawn", async ({ page, office }) => {
    await office.open("/dashboard", { dashboard: "calls" });
    await settled(page);
    const activity = page.getByTestId("dash-activity");
    await activity.getByRole("tab", { name: "Calls" }).click();
    await expect(activity.getByTestId("activity-calls-chart")).toBeVisible();
    await expect(activity.getByTestId("activity-calls-figure-0")).toHaveText(/^\d[\d,]*$/);
  });

  test("a month can be read by pointing at it and with the arrow keys", async ({ page, office }) => {
    await office.open("/dashboard", { dashboard: "full" });
    await settled(page);
    const chart = page.getByTestId("growth-companies-chart");
    await chart.scrollIntoViewIfNeeded();
    const box = (await chart.boundingBox())!;
    await chart.hover({ position: { x: box.width * 0.2, y: box.height / 2 } });
    await expect(page.getByTestId("growth-companies-chart-tip")).toContainText(/(January|February|March)/);
    await page.mouse.move(0, 0);
    await chart.focus();
    await expect(page.getByTestId("growth-companies-chart-tip")).toBeVisible();
    await page.keyboard.press("Home");
    await expect(page.getByTestId("growth-companies-chart-tip")).toContainText("January");
    await page.keyboard.press("End");
    await expect(page.getByTestId("growth-companies-chart-tip")).toContainText("not happened");
  });

  test("the growth tabs switch the series without asking the server again", async ({ page, office }) => {
    const api = await office.open("/dashboard", { dashboard: "full" });
    await settled(page);
    const growth = page.getByTestId("dash-growth");
    await growth.getByRole("tab", { name: "Users" }).click();
    await expect(growth.getByTestId("growth-users-chart")).toBeVisible();
    await growth.getByRole("tab", { name: "Users" }).press("ArrowRight");
    await expect(growth.getByRole("tab", { name: "Numbers" })).toHaveAttribute("aria-selected", "true");
    await expect(growth.getByTestId("growth-numbers-chart")).toBeVisible();
    expect(api.count("admin/dashboard")).toBe(1);
  });

  test("Refresh asks every endpoint again", async ({ page, office }) => {
    const api = await office.open("/dashboard", { dashboard: "full" });
    await settled(page);
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect.poll(() => api.count("admin/dashboard")).toBe(2);
    await expect.poll(() => api.count("admin/plan/list")).toBe(2);
    await expect(page.getByTestId("dash-updated")).toHaveText(/^Updated \d\d:\d\d$/);
  });
});

test.describe("Dashboard - when the server sends less", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("failed endpoints: their own cards say so, nothing is a nought, the rest carries on", async ({ page, office }) => {
    office.allowConsole(/status of 500/);
    await office.open("/dashboard", { dashboard: "full", fails: ["admin/dashboard", "admin/fax/lines"] });
    await settled(page);
    await expect(kpi(page, "billing")).toHaveText("Not available");
    await expect(kpi(page, "users")).toHaveText("Not available");
    await expect(kpi(page, "fax")).toHaveText("Not available");
    await expect(page.getByTestId("dash-billing").getByTestId("notice-failed")).toBeVisible();
    await expect(page.getByTestId("dash-billing").getByRole("button", { name: "Try again" })).toBeVisible();
    /* What did answer is still there. */
    await expect(kpi(page, "companies")).not.toHaveText("Not available");
    await expect(page.getByTestId("plan-mix")).toBeVisible();
    await expect(page.getByTestId("attention-unchecked")).toContainText("payments");
    /* Not everything was checked: no clean-bill tick. */
    await expect(page.getByTestId("attention-clear")).toHaveCount(0);
    await expect(page.getByTestId("attention-partial")).toContainText("Nothing found in what could be checked");
    /* The server sent no trial count here: the split names only what was sent. */
    await expect(page.getByTestId("kpi-companies")).not.toContainText("Trial");
    await expect(page.locator("[data-testid='kpi-companies'] [title]").last()).not.toHaveAttribute("title", /Trial/);
    await expect(page.getByTestId("dashboard")).not.toContainText(/\$0\.00/);
  });

  test("the old empty answer: Not available, never a chart of noughts", async ({ page, office }) => {
    await office.open("/dashboard", { dashboard: "nothing" });
    await settled(page);
    await expect(kpi(page, "billing")).toHaveText("Not available");
    await expect(page.getByTestId("billing-missing")).toContainText("The server sent no figures");
    await expect(page.getByTestId("growth-companies-missing")).toBeVisible();
  });

  test("an empty platform: no plans, no stock, said in words", async ({ page, office }) => {
    await office.open("/dashboard", { dashboard: "full", empty: true });
    await settled(page);
    await expect(page.getByTestId("dash-plans")).toContainText("No plans yet");
    await expect(page.getByTestId("dash-stock")).toContainText("No numbers in stock");
    await expect(kpi(page, "fax")).toHaveText("0");
  });

  test("a refused section says No access in its own card", async ({ page, office }) => {
    office.allowConsole(/status of 403/);
    await office.open("/dashboard", { dashboard: "full", refuse: { "admin/did/inventory/levels": refusal("You do not have access to number stock.", 403) } });
    await settled(page);
    await expect(page.getByTestId("dash-stock").getByTestId("notice-refused")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await expect(kpi(page, "numbers")).toHaveText("Not available");
  });

  test("a server without the plan counts lists the plans without a figure", async ({ page, office }) => {
    office.allowConsole(/status of 404/);
    await office.open("/dashboard", { dashboard: "full", serverWithoutAdditions: true });
    await settled(page);
    await expect(page.getByTestId("dash-plans")).toContainText("Companies per plan not counted");
    await expect(kpi(page, "fax")).toHaveText("Not available");
  });
});

test.describe("Dashboard - at every width", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const scenario of [
    { name: "full", options: { dashboard: "full" as const, companyLogs: "real" as const } },
    { name: "failing", options: { dashboard: "full" as const, fails: ["admin/dashboard", "admin/fax/lines", "admin/did/inventory/levels"] } },
  ]) {
    test(`${scenario.name}: no sideways scroll, no overlap, nothing out of reach`, async ({ page, office }) => {
      office.allowConsole(/status of 500/);
      await office.open("/dashboard", scenario.options);
      await settled(page);
      for (const size of WIDTHS) {
        await page.setViewportSize(size);
        await settle(page, 200);

        const sideways = await page.evaluate(() => {
          const scroller = document.querySelector("main > div") as HTMLElement | null;
          return {
            page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            box: scroller ? scroller.scrollWidth - scroller.clientWidth : 0,
          };
        });
        expect(sideways.page, `${size.width}px: the page scrolls sideways`).toBeLessThanOrEqual(0);
        expect(sideways.box, `${size.width}px: the dashboard scrolls sideways`).toBeLessThanOrEqual(0);

        const overlaps = await page.evaluate(() => {
          const cards = Array.from(document.querySelectorAll("[data-dash-card]")).map((el) => ({ name: el.getAttribute("data-testid") || "?", r: el.getBoundingClientRect() }));
          const found: string[] = [];
          for (let i = 0; i < cards.length; i += 1) {
            for (let j = i + 1; j < cards.length; j += 1) {
              const a = cards[i].r;
              const b = cards[j].r;
              const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
              const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
              if (w > 1 && h > 1) found.push(`${cards[i].name} and ${cards[j].name}`);
            }
          }
          /* A card whose content spills past its own edge. */
          for (const card of document.querySelectorAll("[data-dash-card]")) {
            const box = card.getBoundingClientRect();
            for (const child of card.querySelectorAll("svg, h2, [data-testid$='-value']")) {
              const r = child.getBoundingClientRect();
              if (r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1)) found.push(`${card.getAttribute("data-testid")} spills: ${child.tagName}`);
            }
          }
          return found;
        });
        expect(overlaps, `${size.width}px: cards overlap or spill`).toEqual([]);
        expect(await outOfReach(page, "main"), `${size.width}px: out of reach`).toEqual([]);

        /* The cards of one row are the same height (from 72rem of room up, the charts' rows). */
        const rows = await page.evaluate(() => {
          const grid = document.querySelector("[data-testid='dash-grid']");
          if (!grid) return [];
          const byTop = new Map<number, number[]>();
          for (const card of Array.from(grid.children)) {
            const r = card.getBoundingClientRect();
            const top = Math.round(r.top);
            byTop.set(top, [...(byTop.get(top) || []), Math.round(r.height)]);
          }
          return [...byTop.values()].filter((heights) => heights.length > 1 && Math.max(...heights) - Math.min(...heights) > 1);
        });
        expect(rows, `${size.width}px: cards in a row differ in height`).toEqual([]);

        if (scenario.name === "full") await pictureOf(page, `${SHOT_TAG}-${size.width}`);
        else await pictureOf(page, `${SHOT_TAG}-failing-${size.width}`);
      }
      expectNothingEscaped(office);
    });
  }
});

/* Only the pictures: run on the old build (E2E_DIST, E2E_SHOT_TAG=before) to see what was there. */
test.describe("Dashboard - pictures only", () => {
  test("a picture at every width", async ({ page, office }) => {
    test.skip(SHOT_TAG !== "before", "Set E2E_SHOT_TAG=before to take the pictures of an old build.");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await office.open("/dashboard", { dashboard: "full", companyLogs: "real" });
    await page.waitForTimeout(2500);
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await settle(page, 400);
      await pictureOf(page, `${SHOT_TAG}-${size.width}`);
    }
  });
});
