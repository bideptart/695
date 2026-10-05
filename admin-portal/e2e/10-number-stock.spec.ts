import { atEveryWidth, outOfReach, settle } from "./support/layout";
import { expect, test, type Office } from "./support/session";

/*
 * Number stock - what it must do (docs/BACK-OFFICE-PLANS.md, section D):
 *
 *   It must work from a phone-width window to a wide one (the table scrolls
 *   inside its own container, never the page; filters and totals wrap), keep
 *   its header and filters in place while rows scroll, show loading and empty
 *   states that do not jump, and not refetch or re-render the whole table on
 *   every keystroke or tab change. A stock number says what it is: on the
 *   shelf, held, sold (and to which company), released (never back on sale -
 *   the owner's rule), and whether a fax line.
 *
 * The mock's first twelve numbers are one of each kind:
 *   +12125551000 on the shelf      +17185551001 sold to Bolt Logistics
 *   +12135551002 held              +14155551003 sold to Acme Dental Group, a fax line
 *   +15125551004 released (Bolt)   +13125551006 failed
 *   +12125551007 on Bolt's account, routed nowhere
 *   +18335551008 being ordered     +12135551009 released and gone (Acme)
 *
 * The screen is found by what it is - a heading, a search box, a table in a
 * scrolling region - not by how it is built.
 */

type Page = import("@playwright/test").Page;
type Loc = ReturnType<Page["locator"]>;


const LIST = "admin/did/inventory/list";
const LEVELS = "admin/did/inventory/levels";

const table = (page: Page) => page.getByRole("main").locator("table").last();
/** The box the table scrolls in: its nearest ancestor that scrolls. */
const scroller = (page: Page) =>
  table(page).locator("xpath=ancestor::*[contains(@class,'overflow-auto') or contains(@class,'overflow-y-auto') or contains(@class,'overflow-x-auto')][1]");
const numberRow = (page: Page, number: string) => table(page).locator("tbody tr").filter({ hasText: number }).first();
const search = (page: Page) => page.getByRole("main").getByRole("searchbox").or(page.getByRole("main").locator("#inv-search")).first();

const openStock = async (page: Page, office: Office, options = {}) => {
  const api = await office.open("/did-inventory", options);
  await expect(page.getByRole("main").getByRole("heading", { name: "Number stock" })).toBeVisible();
  return api;
};
const loaded = async (page: Page) => expect(numberRow(page, "12125551000")).toBeVisible();

test.describe("Number stock - a number says what it is", () => {
  test("on the shelf, held, sold and to which company, released, failed", async ({ page, office }) => {
    await openStock(page, office);
    await loaded(page);
    await expect(numberRow(page, "12125551000")).toContainText(/on the shelf/i);
    await expect(numberRow(page, "12135551002")).toContainText(/held/i);
    await expect(numberRow(page, "17185551001")).toContainText(/sold/i);
    await expect(numberRow(page, "17185551001")).toContainText("Bolt Logistics");
    await expect(numberRow(page, "15125551004")).toContainText(/released/i);
    await expect(numberRow(page, "13125551006")).toContainText(/failed/i);
    /* A number being ordered is not on the shelf yet. */
    await expect(numberRow(page, "18335551008")).not.toContainText(/on the shelf/i);
  });

  test("whether it is a fax line", async ({ page, office }) => {
    await openStock(page, office);
    await loaded(page);
    await expect(numberRow(page, "14155551003")).toContainText(/fax line/i);
    await expect(numberRow(page, "14155551003")).toContainText("Acme Dental Group");
    /* A sold number that is not one does not say it is. */
    const plain = (await numberRow(page, "17185551001").innerText()).replace(/\s+/g, " ");
    expect(plain).not.toMatch(/(^| )Fax line( |$)/);
  });

  test("a released number is never offered back for sale", async ({ page, office }) => {
    await openStock(page, office);
    await loaded(page);
    for (const number of ["15125551004", "12135551009"]) {
      const row = numberRow(page, number);
      await expect(row).toContainText(/released/i);
      await expect(row).toContainText(/not for sale|never back on sale/i);
      /* Nothing on the row sells, restores or re-lists it. */
      await expect(row.getByRole("button")).toHaveCount(0);
      await expect(row.getByRole("link", { name: /sell|restore|re-?list|put back|on sale/i })).toHaveCount(0);
    }
    /* And who had it is still said. */
    await expect(numberRow(page, "15125551004")).toContainText("Bolt Logistics");
  });

  test("whether a number is a fax line could not be read: said so, not printed as No", async ({ page, office }) => {
    await openStock(page, office, { couldNotRead: ["stock.fax"] });
    await loaded(page);
    const fax = (await numberRow(page, "14155551003").innerText()).replace(/\s+/g, " ");
    expect(fax).toMatch(/not read/i);
    expect(fax).not.toMatch(/(^| )No( |$)/);
    /* Who it is sold to needs no such read. */
    await expect(numberRow(page, "14155551003")).toContainText("Acme Dental Group");
  });

  test("a server without the additions: the list works, and says it cannot tell which numbers are fax lines", async ({ page, office }) => {
    await openStock(page, office, { serverWithoutAdditions: true });
    await loaded(page);
    await expect(numberRow(page, "17185551001")).toContainText("Bolt Logistics");
    await expect(numberRow(page, "15125551004")).toContainText(/released/i);
    /* It is not claimed that the fax number is not one. */
    const fax = (await numberRow(page, "14155551003").innerText()).replace(/\s+/g, " ");
    expect(fax).not.toMatch(/(^| )No( |$)/);
    await expect(page.getByRole("main")).toContainText(/server update|not said|does not say/i);
  });
});

test.describe("Number stock - the table scrolls in its own box, under a header and filters that stay", () => {
  test("the rows scroll inside the table's own container; the page does not move", async ({ page, office }) => {
    await openStock(page, office, { stockRows: 200 });
    await loaded(page);
    const box = scroller(page);
    const before = await box.evaluate((el) => ({ canScroll: el.scrollHeight > el.clientHeight + 40, top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom, window: window.innerHeight }));
    expect(before.canScroll, "the table's box has more rows than it shows").toBe(true);
    expect(before.bottom, "the table's box ends inside the window").toBeLessThanOrEqual(before.window + 1);

    await box.hover();
    await page.mouse.wheel(0, 900);
    await settle(page, 150);
    const after = await box.evaluate((el) => ({ scrolled: el.scrollTop, top: el.getBoundingClientRect().top }));
    expect(after.scrolled, "the wheel scrolled the table's own box").toBeGreaterThan(300);
    expect(after.top, "the box itself did not move").toBe(before.top);
    expect(await page.evaluate(() => document.scrollingElement!.scrollTop), "the page did not scroll").toBe(0);
  });

  test("the column headings and the filters stay where they are while the rows scroll", async ({ page, office }) => {
    await openStock(page, office, { stockRows: 200 });
    await loaded(page);
    const head = table(page).locator("thead th").first();
    const place = async (loc: Loc) => loc.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    const headBefore = await place(head);
    const searchBefore = await place(search(page));

    await scroller(page).evaluate((el) => el.scrollTo({ top: 1500 }));
    await settle(page, 150);
    /* A row far down is now what is seen... */
    const firstRowSeen = await scroller(page).evaluate((el) => {
      const box = el.getBoundingClientRect();
      const rows = Array.from(el.querySelectorAll("tbody tr"));
      return rows.findIndex((row) => row.getBoundingClientRect().bottom > box.top + 60);
    });
    expect(firstRowSeen, "the rows did scroll").toBeGreaterThan(10);
    /* ...under the same headings, below the same filters. */
    expect(await place(head)).toBe(headBefore);
    expect(await place(search(page))).toBe(searchBefore);
    await expect(head).toBeInViewport();
    await expect(search(page)).toBeInViewport();
  });

  test("scrolling sideways on a phone keeps the number in sight", async ({ page, office }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openStock(page, office);
    await loaded(page);
    const box = scroller(page);
    await box.scrollIntoViewIfNeeded();
    const wider = await box.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wider, "the table is wider than a phone and scrolls in its box").toBeGreaterThan(50);
    await box.evaluate((el) => el.scrollTo({ left: 600 }));
    await settle(page, 150);
    const number = table(page).locator("tbody tr").first().locator("td").first();
    await expect(number).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe("Number stock - it does not ask again, or draw again, for nothing", () => {
  test("typing a search is one request, not one a letter", async ({ page, office }) => {
    const api = await openStock(page, office);
    await loaded(page);
    const before = api.count(LIST);
    await search(page).pressSequentially("555100", { delay: 70 });
    await expect(numberRow(page, "12125551000")).toBeVisible();
    await expect(table(page).locator("tbody tr")).toHaveCount(10);
    await page.waitForTimeout(800);
    const asked = api.to(LIST).slice(before);
    expect(asked.map((call) => call.query.search)).toEqual(["555100"]);
    /* And the totals were not asked for again because somebody typed. */
    expect(api.count(LEVELS)).toBe(1);
  });

  test("changing the state shown is one request for the list and none for the totals", async ({ page, office }) => {
    const api = await openStock(page, office);
    await loaded(page);
    const before = api.count(LIST);
    await page.getByRole("main").getByRole("tab", { name: /released/i }).click();
    await expect(numberRow(page, "15125551004")).toBeVisible();
    await expect(numberRow(page, "12125551000")).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(api.count(LIST) - before).toBe(1);
    expect(api.count(LEVELS)).toBe(1);
    /* Going back to a state already seen asks nothing. */
    await page.getByRole("main").getByRole("tab", { name: /^all/i }).click();
    await loaded(page);
    await page.waitForTimeout(300);
    expect(api.count(LIST) - before).toBe(1);
  });

  test("while the next answer is on its way the rows on screen stay: the table does not collapse and grow back", async ({ page, office }) => {
    const api = await openStock(page, office, { stockRows: 200 });
    await loaded(page);
    /* From here on the list answers slowly. */
    const slow = await office.remock({ stockRows: 200, slow: { [LIST]: 1500 } });
    const rowsBefore = await table(page).locator("tbody tr").count();
    const boxBefore = await scroller(page).boundingBox();

    await search(page).pressSequentially("555", { delay: 30 });
    await expect.poll(() => slow.count(LIST)).toBeGreaterThan(0);
    /* The request is out and has not answered. */
    await page.waitForTimeout(300);
    expect(await table(page).locator("tbody tr").count(), "rows on screen while waiting").toBe(rowsBefore);
    const boxDuring = await scroller(page).boundingBox();
    expect(boxDuring).toEqual(boxBefore);
    expect(slow.unmocked).toEqual([]);
    expect(api.unmocked).toEqual([]);
  });
});

test.describe("Number stock - loading and empty states that do not jump", () => {
  /* Was pending at 938ded62 (the totals were 4px taller while loading); each total keeps a slot of fixed height since 2213ea71. */
  test(
    "the table's box is in the same place, and the same size, before and after the numbers arrive",
    async ({ page, office }) => {
    await openStock(page, office, { stockRows: 200, slow: { [LIST]: 1500, [LEVELS]: 900 } });
    /* Nothing has answered yet. */
    const box = scroller(page);
    await expect(box).toBeVisible();
    const whileLoading = await box.boundingBox();
    const searchWhileLoading = await search(page).boundingBox();

    await loaded(page);
    await settle(page, 200);
    expect(await box.boundingBox(), "the table's box moved or changed size when the numbers arrived").toEqual(whileLoading);
    expect(await search(page).boundingBox(), "the filters moved when the numbers arrived").toEqual(searchWhileLoading);
    },
  );

  test("no stock at all is said in words, where the numbers would be", async ({ page, office }) => {
    await openStock(page, office, { empty: true });
    await expect(page.getByRole("main")).toContainText(/no numbers|nothing in stock/i);
    await expect(scroller(page)).toBeVisible();
    await expect(table(page).locator("tbody tr").filter({ hasText: /\d{10,}/ })).toHaveCount(0);
  });

  test("a filter that matches nothing says so, and the filters stay put", async ({ page, office }) => {
    await openStock(page, office);
    await loaded(page);
    const before = await search(page).boundingBox();
    await search(page).fill("zzzz-no-such-number");
    await expect(page.getByRole("main")).toContainText(/nothing matches/i);
    expect(await search(page).boundingBox()).toEqual(before);
  });

  test("a server that fails says so, with a way to try again", async ({ page, office }) => {
    office.allowConsole(/status of 500/);
    const api = await openStock(page, office, { fails: [LIST] });
    await expect(page.getByRole("main")).toContainText(/could not load|unable to load|could not be loaded/i);
    const before = api.count(LIST);
    await page.getByRole("main").getByRole("button", { name: /try again/i }).first().click();
    await expect.poll(() => api.count(LIST)).toBeGreaterThan(before);
  });
});

test.describe("Number stock - at every width", () => {
  test("the page never scrolls sideways, nothing is cut off, and the filters and totals wrap into the window", async ({ page, office }, testInfo) => {
    await openStock(page, office);
    await loaded(page);
    await atEveryWidth(page, office, testInfo, "number stock (new)", {
      clipped: "assert",
      check: async (size) => {
        /* Every filter is inside the window, whatever the width. */
        const controls = page.getByRole("main").locator("select:visible, input[type='search']:visible, [role='tab']:visible");
        const count = await controls.count();
        expect(count).toBeGreaterThan(2);
        for (let index = 0; index < count; index += 1) {
          const edge = await controls.nth(index).evaluate((el) => {
            const rect = el.getBoundingClientRect();
            return { left: rect.left, right: rect.right };
          });
          expect(edge.left, `a filter starts off-screen at ${size.width}`).toBeGreaterThanOrEqual(0);
          expect(edge.right, `a filter ends off-screen at ${size.width}`).toBeLessThanOrEqual(size.width);
        }
        /* The table's box does not stick out of the window. */
        const box = await scroller(page).boundingBox();
        expect(box!.x + box!.width).toBeLessThanOrEqual(size.width + 1);
      },
    });
  });

  test("the numbers can be reached with the wheel at every width", async ({ page, office }) => {
    for (const size of [
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(size);
      await openStock(page, office);
      await loaded(page);
      /* The wheel, with the pointer over the page and then over the numbers. */
      await page.mouse.move(size.width / 2, size.height / 2);
      await page.mouse.wheel(0, 2000);
      await page.waitForTimeout(120);
      const box = await scroller(page).boundingBox();
      expect(box, "the table's box").not.toBeNull();
      expect(box!.y, `the table's box is in the window at ${size.width}x${size.height}`).toBeLessThan(size.height - 120);
      await page.mouse.move(box!.x + box!.width / 2, Math.min(box!.y + box!.height / 2, size.height - 40));
      const row = table(page).locator("tbody tr").nth(20);
      /* In sight means inside the table's own box as well as the window: since
         2213ea71 the box ends above the pager, inside the window, and a row can
         be in the window's coordinates and still be scrolled out of its box. */
      /* Which way the wheel has to turn to bring the row into its box: 0 when it is there.
         (On a window where the pointer was over the box from the start, the
         first turn of the wheel has already taken the box past the row.) */
      const whichWay = async () => {
        const around = await scroller(page).boundingBox();
        const rect = await row.boundingBox();
        const head = await table(page).locator("thead").boundingBox();
        if (!around || !rect) return 1;
        const ceiling = Math.max(around.y, head ? head.y + head.height : 0, 0);
        const floor = Math.min(around.y + around.height, size.height);
        if (rect.y < ceiling) return -1;
        return rect.y + rect.height > floor ? 1 : 0;
      };
      for (let turn = 0, way = await whichWay(); turn < 60 && way !== 0; turn += 1, way = await whichWay()) {
        await page.mouse.wheel(0, way * 100);
        await page.waitForTimeout(60);
      }
      expect(await whichWay(), `row 21 is inside the table's box at ${size.width}x${size.height}`).toBe(0);
      await expect(row, `row 21 at ${size.width}x${size.height}`).toBeInViewport();
      expect(await outOfReach(page), `at ${size.width}x${size.height}`).toEqual([]);
    }
  });
});
