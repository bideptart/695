import { atEveryWidth, outOfReach } from "./support/layout";
import { because, expect, pending, rowWith, test } from "./support/session";

/*
 * Number stock (src/components/DIDInventory) as it is today (ffa400d5).
 *
 * The mock's stock is 64 numbers in every state there is. Counted from it,
 * the way the server's levels count: 40 free (31 of them on the shelf, the
 * rest held, being ordered or routed nowhere), 3 held in a checkout, 14 sold.
 *
 * Two things today's screen does are pinned here as pending tests for the
 * correct behaviour, because they are what "hard to use" means in
 * docs/BACK-OFFICE-PLANS.md section D:
 *   - the list of numbers cannot be scrolled to (the private layout clips its
 *     content and this screen has no scrolling container of its own);
 *   - every letter typed into the search asks the server again.
 * The rest of section D is in 14-number-stock-what-it-must-do.spec.ts.
 */

type Page = import("@playwright/test").Page;
const numbers = (page: Page) => page.getByRole("main").locator("table").first();
const summary = (page: Page, label: string) => page.getByRole("main").locator("p").filter({ hasText: new RegExp(`^${label}$`) }).first().locator("xpath=..");

test.describe("Number stock (today)", () => {
  test("the totals, the stock by state and the numbers are the server's own", async ({ page, office }) => {
    const api = await office.open("/did-inventory");
    await expect(page.getByRole("main").getByRole("heading", { name: "Number stock" })).toBeVisible();

    await expect(summary(page, "On the shelf")).toContainText("40");
    await expect(summary(page, "Reserved")).toContainText("3");
    await expect(summary(page, "Sold")).toContainText("14");
    await expect(summary(page, "Carrier cost")).toContainText("$80.60");

    await expect(page.getByRole("heading", { name: "Stock by state" })).toBeVisible();
    await expect(page.getByText("Toll-free").first()).toBeVisible();

    await expect(page.getByText("64 shown")).toBeVisible();
    await expect(numbers(page).locator("tbody tr")).toHaveCount(64);
    const first = rowWith(numbers(page), "+12125551000");
    await expect(first).toContainText("Local");
    await expect(first).toContainText("(212)");
    await expect(first).toContainText("New York");
    await expect(first).toContainText("$1.15");
    await expect(first).toContainText("free");
    await expect(rowWith(numbers(page), "+17185551001")).toContainText("sold");
    await expect(rowWith(numbers(page), "+15125551004")).toContainText("released");

    expect(api.count("admin/did/inventory/levels")).toBe(1);
    expect(api.to("admin/did/inventory/list").map((call) => call.query)).toEqual([{ limit: "200" }]);
  });

  test("the state and status filters are sent to the server", async ({ page, office }) => {
    const api = await office.open("/did-inventory");
    await expect(numbers(page).locator("tbody tr")).toHaveCount(64);

    await page.locator("#inv-region").selectOption("CA");
    await expect.poll(() => api.to("admin/did/inventory/list").at(-1)?.query).toEqual({ limit: "200", region_name: "CA" });
    await expect(numbers(page).locator("tbody tr").first()).toContainText("Los Angeles");

    await page.locator("#inv-status").selectOption("sold");
    await expect.poll(() => api.to("admin/did/inventory/list").at(-1)?.query).toEqual({ limit: "200", region_name: "CA", status: "sold" });
  });

  test("no stock at all, and a filter that matches nothing, are both said", async ({ page, office }) => {
    await office.open("/did-inventory", { empty: true });
    await expect(page.getByText("Nothing in stock yet.")).toBeVisible();
    await expect(page.getByText("Nothing matches that filter.")).toBeVisible();
    await expect(summary(page, "On the shelf")).toContainText("0");
  });

  pending(
    "the list of numbers can be scrolled to with the wheel",
    because(
      "ffa400d5: the screen is 3,384px of content in a 698px box whose parent is overflow-hidden and it has no scrolling container of its own - at 1280x800 the table's rows start below the window and the wheel moves nothing.",
    ),
    async ({ page, office }) => {
      /* Written to hold on today's screen and on the one that replaces it. */
      await office.open("/did-inventory");
      const list = page.getByRole("main").locator("table").last();
      await expect(list.locator("tbody tr").filter({ hasText: /\d{10,}/ }).first()).toBeAttached();
      const row = list.locator("tbody tr").nth(20);
      await page.mouse.move(760, 500);
      for (let turn = 0; turn < 12 && !(await row.evaluate((el) => el.getBoundingClientRect().top < window.innerHeight - 40)); turn += 1) {
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(80);
      }
      await expect(row).toBeInViewport();
      expect(await outOfReach(page)).toEqual([]);
    },
  );

  pending(
    "typing a search asks the server once, not once a letter",
    because("ffa400d5: `search` is in the query key with no debounce - six letters are six list requests."),
    async ({ page, office }) => {
      const api = await office.open("/did-inventory");
      const list = page.getByRole("main").locator("table").last();
      await expect(list.locator("tbody tr").filter({ hasText: /\d{10,}/ }).first()).toBeAttached();
      const before = api.count("admin/did/inventory/list");
      const search = page.locator("#inv-search");
      await search.scrollIntoViewIfNeeded();
      await search.pressSequentially("555101", { delay: 60 });
      await expect(list.locator("tbody tr").first()).toContainText("555101");
      await page.waitForTimeout(1500);
      expect(api.count("admin/did/inventory/list") - before).toBeLessThanOrEqual(2);
    },
  );

  test("at phone, tablet, laptop and wide widths the page never scrolls sideways", async ({ page, office }, testInfo) => {
    await office.open("/did-inventory");
    await expect(numbers(page).locator("tbody tr")).toHaveCount(64);
    await atEveryWidth(page, office, testInfo, "number stock", { clipped: "record" });
  });
});
