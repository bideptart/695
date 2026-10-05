import type { Page } from "@playwright/test";
import { COMPANY } from "./support/api-mock";
import { expect, expectNothingEscaped, test } from "./support/session";
import { settle } from "./support/layout";

/*
 * The plan form and the add-on form at the short heights of a laptop with the
 * browser's bars, and on a tablet and a phone: three bands - a fixed heading,
 * one scroll area, and a docked Save/Cancel that says why a save is refused -
 * with the Save button wholly in the window and one thing scrolling inside the
 * drawer. And a number box that is typed into logs no console error (the
 * shared input's pattern is a valid expression for the browser's v flag).
 */

const SHORT = [
  { width: 1366, height: 625 },
  { width: 1280, height: 600 },
  { width: 1440, height: 720 },
  { width: 1536, height: 730 },
  { width: 1920, height: 940 },
  { width: 768, height: 900 },
  { width: 390, height: 664 },
];

const drawer = (page: Page) => page.locator("#drawer-example.translate-x-0").last();
const entry = (page: Page, words: string) => page.getByRole("main").locator("tbody tr:visible, li:visible").filter({ hasText: words }).first();

/** What scrolls up and down inside the open drawer. */
const scrollersIn = (page: Page) =>
  drawer(page).evaluate((panel) =>
    [panel, ...Array.from(panel.querySelectorAll("*"))]
      .filter((el) => {
        const style = getComputedStyle(el);
        return /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1 && (el as HTMLElement).offsetParent !== null;
      })
      .map((el) => el.className.toString().slice(0, 50)),
  );

const FORMS = [
  {
    name: "the plan form",
    path: "/plans",
    open: async (page: Page) => {
      await expect(entry(page, "Business Starter")).toBeVisible();
      await entry(page, "Business Starter").getByRole("button", { name: "Edit Business Starter" }).click();
      await expect(drawer(page)).toContainText("Update plan");
    },
    save: /^(Update plan|Save plan|Saving…)$/,
    says: /Changes apply to new sign-ups|fields? to fix/,
  },
  {
    name: "the add-on form",
    path: "/add-ons",
    open: async (page: Page) => {
      await expect(entry(page, "Paper-free fax")).toBeVisible();
      await entry(page, "Paper-free fax").getByRole("button", { name: "Edit Paper-free fax" }).click();
      await expect(drawer(page)).toContainText("Edit add-on");
    },
    save: /^(Update add-on|Save add-on|Waiting…|Saving…)$/,
    says: /Add-ons page|before this can be saved|plan list has not loaded|refused/,
  },
];

for (const form of FORMS) {
  test.describe(`${form.name} at short heights`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
    });

    for (const size of SHORT) {
      test(`at ${size.width}x${size.height}: Save in the window, why in words, one scroller`, async ({ page, office }) => {
        await page.setViewportSize(size);
        await office.open(form.path);
        await form.open(page);
        await settle(page, 400);
        const save = drawer(page).getByRole("button", { name: form.save });
        await expect(save).toBeInViewport({ ratio: 1 });
        await expect(drawer(page).getByRole("button", { name: "Cancel", exact: true })).toBeInViewport({ ratio: 1 });
        await expect(drawer(page)).toContainText(form.says);
        const scrollers = await scrollersIn(page);
        expect(scrollers.length, `one thing scrolls in the drawer: ${scrollers.join(" | ")}`).toBeLessThanOrEqual(1);
        /* And Save stays where it is when the form is scrolled to its end. */
        const before = await save.boundingBox();
        await drawer(page).locator("form > div.overflow-y-auto").first().evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
        await settle(page, 150);
        expect(await save.boundingBox()).toEqual(before);
        expectNothingEscaped(office);
      });
    }
  });
}

test.describe("A number box logs no console error when it is typed in and checked", () => {
  test("the Funds amount of a company", async ({ page, office }) => {
    await office.open("/companies");
    await entry(page, "Acme Dental Group").getByRole("button", { name: "Manage" }).click();
    await expect(drawer(page)).toContainText("Acme Dental Group");
    await drawer(page).getByRole("button", { name: "Funds", exact: true }).click();
    const amount = drawer(page).getByPlaceholder("0.00");
    await amount.fill("12.5");
    await expect(amount).toHaveAttribute("pattern", "[0-9.\\-]*");
    expect(await amount.evaluate((el) => (el as HTMLInputElement).checkValidity())).toBe(true);
    await amount.fill("abc");
    await amount.evaluate((el) => (el as HTMLInputElement).checkValidity());
    await settle(page, 100);
    expectNothingEscaped(office);
  });

  test("the seats of a company on its own plan details", async ({ page, office }) => {
    await office.open(`/company-info/${COMPANY.ACME}/plan-details`);
    await expect(page.getByRole("heading", { name: /plan details/i })).toBeVisible();
    const boxes = page.locator("input[inputmode='decimal'][pattern]");
    for (let index = 0; index < (await boxes.count()); index += 1) {
      await boxes.nth(index).evaluate((el) => (el as HTMLInputElement).checkValidity());
    }
    expectNothingEscaped(office);
  });
});
