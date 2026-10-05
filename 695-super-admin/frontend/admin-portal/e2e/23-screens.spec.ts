import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { COMPANY } from "./support/api-mock";
import { expect, expectNothingEscaped, test, type Office } from "./support/session";
import { settle, SHOTS_DIR } from "./support/layout";

/*
 * Every main screen and drawer of the back office, at every width and at the
 * short heights of a laptop with the browser's bars - the pictures a person
 * compares before and after a change to something every screen shares (the
 * breakpoints, the shared input and button). And: no screen logs a console
 * error when it opens.
 *
 * E2E_SHOT_TAG names the set ("before" on the old build, "after" on this).
 */

const SIZES = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1100, height: 760 },
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1366, height: 625 },
  { width: 1280, height: 600 },
  { width: 1440, height: 720 },
  { width: 1536, height: 730 },
  { width: 390, height: 664 },
];

const SHOT_TAG = process.env.E2E_SHOT_TAG || "after";
const SHOTS = path.join(SHOTS_DIR, "23-screens", SHOT_TAG);

const drawerOpen = (page: Page) => page.locator("#drawer-example.translate-x-0").last();
const main = (page: Page) => page.getByRole("main");
/** A row or a card with these words, whichever the width draws. */
const entry = (page: Page, words: string) => main(page).locator("tbody tr:visible, li:visible").filter({ hasText: words }).first();

type Screen = { name: string; open: (page: Page, office: Office) => Promise<void> };

const SCREENS: Screen[] = [
  { name: "dashboard", open: async (page, office) => void (await office.open("/dashboard"), await expect(main(page).getByTestId("dashboard")).toBeVisible()) },
  { name: "companies", open: async (page, office) => void (await office.open("/companies"), await expect(entry(page, "Acme Dental Group")).toBeVisible()) },
  { name: "plans", open: async (page, office) => void (await office.open("/plans"), await expect(entry(page, "Business Starter")).toBeVisible()) },
  {
    name: "plans-pricing",
    open: async (page, office) => {
      await office.open("/plans");
      await main(page).getByRole("tab", { name: "Pricing page" }).click();
      await expect(main(page).getByRole("region", { name: "Business phone", exact: true })).toBeVisible();
    },
  },
  { name: "add-ons", open: async (page, office) => void (await office.open("/add-ons"), await expect(entry(page, "Paper-free fax")).toBeVisible()) },
  {
    name: "add-ons-grid",
    open: async (page, office) => {
      await office.open("/add-ons");
      await main(page).getByRole("tab", { name: "Add-ons by plan" }).click();
      await expect(main(page).getByRole("table", { name: /how each plan sells each add-on/i })).toBeVisible();
    },
  },
  { name: "number-stock", open: async (page, office) => void (await office.open("/did-inventory"), await expect(main(page).getByTestId("stock-table").locator("tbody tr").first()).toContainText(/\d{10,}/)) },
  { name: "fax-lines", open: async (page, office) => void (await office.open("/fax-lines"), await expect(main(page).locator("[data-fax-line], tbody tr").filter({ hasText: /\d{10,}/ }).first()).toBeVisible()) },
  {
    name: "company-plan-details",
    open: async (page, office) => void (await office.open(`/company-info/${COMPANY.ACME}/plan-details`), await expect(page.getByRole("heading", { name: /plan details/i })).toBeVisible()),
  },
];

const DRAWERS: Screen[] = [
  {
    name: "drawer-manage-company",
    open: async (page, office) => {
      await office.open("/companies");
      await main(page).locator("tbody tr:visible, ul[aria-label='Companies'] > li:visible").filter({ hasText: "Acme Dental Group" }).getByRole("button", { name: "Manage" }).click();
      await expect(drawerOpen(page)).toContainText("Acme Dental Group");
    },
  },
  {
    name: "drawer-add-company",
    open: async (page, office) => {
      await office.open("/companies");
      await page.getByRole("button", { name: "Add company" }).click();
      await expect(drawerOpen(page)).toBeVisible();
    },
  },
  {
    name: "drawer-plan-form",
    open: async (page, office) => {
      await office.open("/plans");
      await entry(page, "Business Starter").getByRole("button", { name: "Edit Business Starter" }).click();
      await expect(drawerOpen(page)).toContainText("Update plan");
    },
  },
  {
    name: "drawer-add-on-form",
    open: async (page, office) => {
      await office.open("/add-ons");
      await entry(page, "Paper-free fax").getByRole("button", { name: "Edit Paper-free fax" }).click();
      await expect(drawerOpen(page)).toContainText("Edit add-on");
    },
  },
];

const slug = (size: { width: number; height: number }) => `${size.width}x${size.height}`;

test.describe("Every main screen and drawer - pictures", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const screen of [...SCREENS, ...DRAWERS]) {
    test(`${screen.name}: a picture at every width and short height`, async ({ page, office }) => {
      test.setTimeout(180_000);
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await screen.open(page, office);
        await settle(page, 450);
        await page.screenshot({ path: path.join(SHOTS, `${screen.name}-${slug(size)}.png`), animations: "disabled" });
      }
    });
  }
});

test.describe("No screen logs a console error when it opens", () => {
  for (const screen of [...SCREENS, ...DRAWERS]) {
    test(screen.name, async ({ page, office }) => {
      await screen.open(page, office);
      await settle(page, 400);
      expectNothingEscaped(office);
    });
  }
});
