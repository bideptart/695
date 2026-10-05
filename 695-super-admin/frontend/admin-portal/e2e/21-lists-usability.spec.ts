import fs from "node:fs";
import path from "node:path";
import { ADDONS, COMPANIES, FAX_LINES, PLANS } from "./support/api-mock";
import { settle, SHOTS_DIR } from "./support/layout";
import { expect, test } from "./support/session";

/*
 * The lists on a laptop, in numbers.
 *
 * Not a pass-or-fail test - a measurement, taken the same way on any build:
 * for each list of the back office, at 1280x800 and 1366x768,
 *
 *   rows seen      how many rows (or cards, where the list is drawn as cards)
 *                  are wholly in sight when the screen opens,
 *                  without scrolling anything, out of how many the list holds
 *                  (the mock is given enough rows that a list cannot show
 *                  them all), with the height of the box they are in
 *   the action     whether each row's own action - the Actions menu, Manage,
 *                  Open company, Ask the carrier - is in sight without
 *                  scrolling the list sideways, and by how many pixels it is
 *                  not; and whether the cell that says WHICH row it is is
 *                  still in sight when the list is scrolled sideways to its
 *                  far end (null: the list does not scroll sideways)
 *
 * Written to <E2E_SHOTS>/usability.json, with a screenshot of each.
 */

const many = <T extends Record<string, unknown>>(rows: T[], count: number, rename: (row: T, index: number) => Partial<T>): T[] =>
  Array.from({ length: count }, (_, index) => ({ ...rows[index % rows.length], ...rename(rows[index % rows.length], index) }));

const WORLD = {
  plans: many(PLANS as Record<string, unknown>[], 24, (row, index) => (index < PLANS.length ? {} : { uuid: `${row.uuid}-${index}`, plan_name: `${row.plan_name} ${index}` })),
  addons: many(ADDONS as Record<string, unknown>[], 18, (row, index) => (index < ADDONS.length ? {} : { uuid: `${row.uuid}-${index}`, addon_key: `${row.addon_key}-${index}`, name: `${row.name} ${index}` })),
  companies: many(COMPANIES as Record<string, unknown>[], 40, (row, index) => (index < COMPANIES.length ? {} : { uuid: `${row.uuid}-${index}`, name: `${row.name} ${index}` })),
  faxLines: many(FAX_LINES as Record<string, unknown>[], 40, (row, index) => (index < FAX_LINES.length ? {} : { uuid: `${row.uuid}-${index}`, did_number: `1646555${String(1000 + index)}` })),
  stockRows: 200,
};

const LISTS = [
  /* `names`: the cell that says WHICH row it is (on the Companies list that is the third column, not the first). */
  { name: "Plans", path: "/plans", action: "button[aria-haspopup='menu']", actionName: "Actions", names: "th[scope='row']" },
  { name: "Add-ons", path: "/add-ons", action: "button[aria-haspopup='menu']", actionName: "Actions", names: "th[scope='row']" },
  { name: "Companies", path: "/companies", action: "button", actionName: "Manage", names: "td:nth-child(3)" },
  { name: "Number stock", path: "/did-inventory", action: "a[href*='/company-info/']", actionName: "Open company", names: "td:first-child, th:first-child" },
  { name: "Fax lines", path: "/fax-lines", action: "button", actionName: "Ask the carrier", names: "td:first-child, th:first-child" },
] as const;

const SIZES = [
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
] as const;

test.describe("The lists on a laptop - measured", () => {
  test.setTimeout(240_000);

  test("rows in sight without scrolling, and whether each row's action is", async ({ page, office }, testInfo) => {
    const results: Record<string, unknown>[] = [];
    const folder = path.join(SHOTS_DIR, "21-lists-usability");
    fs.mkdirSync(folder, { recursive: true });

    for (const size of SIZES) {
      await page.setViewportSize(size);
      for (const list of LISTS) {
        await office.open(list.path, WORLD);
        /* A list is a table, or - where the screen has decided it has no room for one - a card a row. */
        const rows = page.getByRole("main").locator("tbody tr:visible, ul[aria-label] > li:visible").filter({ hasText: /\S/ });
        await expect(rows.first(), `${list.name} at ${size.width}x${size.height}: a first row`).toBeVisible({ timeout: 20_000 });
        await settle(page, 500);
        await page.screenshot({ path: path.join(folder, `${list.name.replace(/\s+/g, "-").toLowerCase()}-${size.width}x${size.height}.png`) });

        const measured = await page.evaluate(
          ({ action, actionName, names }) => {
            const shown = (el: Element) => (el as HTMLElement).offsetParent !== null;
            const tables = Array.from(document.querySelectorAll("main table")).filter(shown);
            const cards = Array.from(document.querySelectorAll("main ul[aria-label]")).filter(shown);
            const asCards = tables.length === 0 && cards.length > 0;
            const table = (asCards ? cards[cards.length - 1] : tables[tables.length - 1]) as HTMLElement;
            /* The box the list scrolls in: its nearest ancestor that scrolls either way. */
            let box: HTMLElement = table.parentElement as HTMLElement;
            for (let node = table.parentElement; node && node !== document.body; node = node.parentElement) {
              const style = getComputedStyle(node);
              if (/(auto|scroll)/.test(style.overflowX) || /(auto|scroll)/.test(style.overflowY)) {
                box = node;
                break;
              }
            }
            const boxRect = box.getBoundingClientRect();
            const head = table.querySelector("thead");
            const headBottom = head ? head.getBoundingClientRect().bottom : boxRect.top;
            const sightTop = Math.max(boxRect.top, headBottom);
            const sightBottom = Math.min(boxRect.bottom, window.innerHeight);
            const sightRight = Math.min(boxRect.right, window.innerWidth);
            const rows = asCards
              ? Array.from(table.children).filter((row) => row.tagName === "LI" && (row.textContent || "").trim() !== "")
              : Array.from(table.querySelectorAll("tbody tr")).filter((row) => (row.textContent || "").trim() !== "" && row.querySelectorAll("td, th").length > 1);
            const whole = rows.filter((row) => {
              const rect = row.getBoundingClientRect();
              return rect.top >= sightTop - 1 && rect.bottom <= sightBottom + 1;
            });
            const heights = rows.slice(0, 20).map((row) => Math.round(row.getBoundingClientRect().height));
            const actions = rows
              .map((row) => Array.from(row.querySelectorAll(action)).find((el) => (el.textContent || "").trim().includes(actionName)) as HTMLElement | undefined)
              .filter((el): el is HTMLElement => Boolean(el));
            const hidden = actions.map((el) => Math.max(0, Math.round(el.getBoundingClientRect().right - sightRight)));
            /* Is the cell that names the row still in sight, whole, when the list is scrolled to its far end? */
            const nameCell = rows[0] ? ((asCards ? rows[0].firstElementChild : rows[0].querySelector(names)) as HTMLElement | null) : null;
            const room = box.scrollWidth - box.clientWidth;
            box.scrollLeft = room;
            const after = nameCell ? nameCell.getBoundingClientRect() : null;
            const namedWhenScrolled = room <= 1 || !after ? null : after.left >= boxRect.left - 1 && after.right <= sightRight + 1 && after.width > 0;
            box.scrollLeft = 0;
            return {
              drawnAs: asCards ? "a card a row" : "a table",
              rowsInList: rows.length,
              rowsWhollyInSight: whole.length,
              rowHeightPx: heights.length ? Math.round(heights.reduce((sum, value) => sum + value, 0) / heights.length) : null,
              rowsBoxHeightPx: Math.max(0, Math.round(sightBottom - sightTop)),
              tableWidthPx: table.scrollWidth,
              boxWidthPx: box.clientWidth,
              sidewaysScrollPx: Math.max(0, room),
              rowsWithAnAction: actions.length,
              actionsInSight: hidden.filter((px) => px === 0).length,
              actionHiddenByPx: hidden.length ? Math.max(...hidden) : null,
              nameColumnStaysWhenScrolledSideways: namedWhenScrolled,
            };
          },
          { action: list.action, actionName: list.actionName, names: list.names },
        );
        results.push({ list: list.name, action: list.actionName, window: `${size.width}x${size.height}`, ...measured });
      }
    }

    const summary = { build: process.env.E2E_LABEL || path.basename(process.env.E2E_DIST || "e2e/.build/dist"), results };
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(SHOTS_DIR, "usability.json"), `${JSON.stringify(summary, null, 2)}\n`);
    await testInfo.attach("usability.json", { body: JSON.stringify(summary, null, 2), contentType: "application/json" });
    for (const row of results) console.log(`USABILITY ${JSON.stringify(row)}`);
    expect(results).toHaveLength(LISTS.length * SIZES.length);
  });
});
