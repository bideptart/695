import { COMPANY, FAX_INCLUDED_PAGES, dayOnScreen } from "./support/api-mock";
import { atEveryWidth, settle, sidewaysOverflow } from "./support/layout";
import { FAX_LINES } from "./support/api-mock";
import { expect, saysAnywhere, test, type Office } from "./support/session";

/*
 * Fax lines (docs/BACK-OFFICE-PLANS.md, section E).
 *
 *   lists every fax line on the platform: the number, the company that holds
 *   it, the person it belongs to (or "nobody"), when it was added, the licence
 *   behind it (price, status, ends on), pages used of pages included this
 *   month, whether it is live, released and waiting (with the days left), or
 *   gone; and what the carrier says about it when asked. Filters by company
 *   and state. It is a view: assigning and releasing stay in the tenant's own
 *   portal.
 *
 * The carrier is a third party that is asked per number. The rule with the
 * most to lose: it is asked about ONE line, when somebody asks, and NEVER for
 * the list - so the tests count the requests.
 *
 * The list is laid out by the width of its own box (since 6a2b1a7b), so that a
 * line's state and its Ask the carrier button are never off the right edge:
 *   "full"    eight columns, one thing each     the box is 1584px or more (a 1920 window)
 *   "folded"  five columns, two things a cell   944px to 1583px (a laptop: 1280 to 1680)
 *   "cards"   a card for each line              narrower (a phone, a tablet, 1024)
 * A line is found here as a table row or a card, whichever is drawn, and the
 * tests run at 1280 - the folded layout - unless they say otherwise.
 *
 * The mock's lines:
 *   +12125550141  Acme, Priya Raman, live, licence included with the plan, 37 of 120 pages
 *   +12125550142  Acme, nobody, live, licence Cancelled and ending, all 120 used and 11 charged
 *   +13105550177  Cedar, Tomas Vega, live, NO licence, usage could not be asked
 *   +13125550163  Bolt, Ines Marchetti, released, 11 days left
 *   +14155550118  Dune, nobody, gone
 */

type Page = import("@playwright/test").Page;


const LINES = "admin/fax/lines";
const CARRIER = "admin/fax/lines/carrier";
/* `api.count(LINES)` would count the carrier's path too: it ends in /lines/carrier. */
const lineRequests = (api: Awaited<ReturnType<Office["open"]>>) => api.calls.filter((call) => call.path === LINES);
const carrierRequests = (api: Awaited<ReturnType<Office["open"]>>) => api.calls.filter((call) => call.path === CARRIER);


const panel = (page: Page) => page.getByTestId("fax-lines-panel");
/* One element for each line, in whichever layout the list is drawn: a table row, or a card. */
const lines = (page: Page) => page.getByRole("main").locator("table tbody tr, [data-fax-card]");
const line = (page: Page, number: string) => lines(page).filter({ hasText: number }).first();
/* The box the lines scroll in: the table's, or the cards'. */
const listBox = (page: Page) => panel(page).getByRole("region", { name: "Fax lines" });
/* The carrier's answer that it lists the number: the sentence, or - in a narrow column - the word. ("Not listed" has a small l.) */
const LISTED = /The carrier lists this number|Listed/;

const WIDE = { width: 1920, height: 1080 }; // eight columns
const PHONE = { width: 390, height: 844 }; // a card for each line

/**
 * Narrow the list to one company, by whatever the screen offers for it: a
 * company filter above the list, or a "show only this company" control on
 * one of its rows.
 */
const onlyCompany = async (page: Page, name: string) => {
  const filter = page.getByRole("main").getByRole("combobox", { name: /company/i });
  if (await filter.count()) return void (await filter.selectOption({ label: name }));
  await lines(page)
    .filter({ hasText: name })
    .first()
    .getByRole("button", { name: new RegExp(`only ${name}`, "i") })
    .click();
};

const openFaxLines = async (page: Page, office: Office, options = {}) => {
  const api = await office.open("/fax-lines", options);
  await expect(page.getByRole("main").getByRole("heading", { name: /fax lines/i })).toBeVisible();
  return api;
};
const loaded = async (page: Page) => expect(line(page, "12125550141")).toBeVisible();

test.describe("Fax lines - where it is", () => {
  test("is in the navigation with the number screens, and opens from it", async ({ page, office }) => {
    await office.open("/did-inventory");
    await page.getByRole("link", { name: "Fax Lines", exact: true }).click();
    await expect(page).toHaveURL(/\/fax-lines$/);
    await loaded(page);
    /* Between the number screens, not at the bottom of the list. */
    const order = await page.locator("aside a").allInnerTexts();
    const at = (label: string) => order.findIndex((text) => text.trim() === label);
    expect(at("Fax Lines")).toBeGreaterThan(at("DID Numbers"));
    expect(at("Fax Lines")).toBeLessThan(at("Custom Plan Request"));
  });
});

test.describe("Fax lines - what every line says", () => {
  test("its number, its company, whose it is and when it was added", async ({ page, office }) => {
    await openFaxLines(page, office);
    await loaded(page);
    const first = line(page, "12125550141");
    await expect(first).toContainText("Acme Dental Group");
    await expect(first).toContainText("Priya Raman");
    await expect(first).toContainText(dayOnScreen(-40));
    await expect(lines(page)).toHaveCount(5);
  });

  test("a line that belongs to nobody says nobody", async ({ page, office }) => {
    await openFaxLines(page, office);
    await loaded(page);
    await expect(line(page, "12125550142")).toContainText(/nobody/i);
    await expect(line(page, "14155550118")).toContainText(/nobody/i);
    await expect(line(page, "12125550141")).not.toContainText(/nobody/i);
  });

  /* A licence the company pays for, on the first line. */
  const paid = FAX_LINES.map((row) => (row.uuid === "faxline-acme-1" ? { ...row, licence: { status: "ACTIVE", unit_price: 7.25, ends_at: null, included: false } } : row));

  test("the licence behind it: its price and status", async ({ page, office }) => {
    await openFaxLines(page, office, { faxLines: paid });
    await loaded(page);
    await expect(line(page, "12125550141")).toContainText("$7.25");
    await expect(line(page, "12125550141")).toContainText("Active");
    /* A company that holds no licence: said, not left blank. */
    await expect(line(page, "13105550177")).toContainText(/no licence/i);
  });

  for (const [where, size] of [
    ["in eight columns, on a wide window", WIDE],
    ["on a card, on a phone", PHONE],
  ] as const) {
    test(`a licence that is cancelled says so, and when it ends - ${where}`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await openFaxLines(page, office, { faxLines: paid });
      await loaded(page);
      const ending = line(page, "12125550142");
      await expect(ending).toContainText(/cancelled/i);
      await expect(ending).toContainText(dayOnScreen(18));
    });
  }

  /* From about 1262 to 1901px wide the list folds the licence under the pages
     meter. It printed only the licence's first words there, so that a licence
     was Cancelled (for one the plan includes) and the day it ends were nowhere
     on the line nor in its tooltip. Now the line says both, first and in
     colour, and the tooltip has the whole sentence. */
  test("a licence that is cancelled says so, and when it ends - on a laptop, on the line or in its tooltip", async ({ page, office }) => {
    await openFaxLines(page, office, { faxLines: paid });
    await loaded(page);
    await expect(panel(page)).toHaveAttribute("data-layout", "folded");
    const said = await saysAnywhere(line(page, "12125550142"));
    expect(said).toMatch(/cancelled/i);
    expect(said).toMatch(dayOnScreen(18));
  });

  test("on a laptop a cancelled licence is on the line itself, in sight and coloured - it is not left to a tooltip", async ({ page, office }) => {
    await openFaxLines(page, office, { faxLines: paid });
    await loaded(page);
    await expect(panel(page)).toHaveAttribute("data-layout", "folded");
    const ending = line(page, "12125550142");
    await expect(ending).toContainText(/cancelled, ends/i);
    await expect(ending).toContainText(dayOnScreen(18));
    /* Marked as ending, and none of its words cut off by the cell. */
    const alert = ending.locator('[data-licence-alert="ending"]');
    await expect(alert).toBeVisible();
    expect(await alert.evaluate((el) => { const words = el.querySelector("span span") ?? el; return words.scrollWidth <= words.clientWidth + 1; })).toBe(true);
    /* A licence that is simply running carries no such mark. */
    await expect(line(page, "12125550141").locator("[data-licence-alert]")).toHaveCount(0);
  });

  test("a licence the company's plan includes says so, and is not priced as if it were charged", async ({ page, office }) => {
    await openFaxLines(page, office);
    await loaded(page);
    const included = line(page, "12125550141");
    await expect(included).toContainText(/included with the plan/i);
    /* Its row keeps the list price; the company is not charged it. */
    await expect(included).not.toContainText("$7.25 · Active");
  });

  test("a licence the server could not read is said so - it is not 'no licence'", async ({ page, office }) => {
    const unreadLicence = FAX_LINES.map((row) => (row.uuid === "faxline-acme-1" ? { ...row, licence: null, unread: ["licence"] } : row));
    await openFaxLines(page, office, { faxLines: unreadLicence });
    await loaded(page);
    await expect(line(page, "12125550141")).toContainText(/could not be read/i);
    await expect(line(page, "12125550141")).not.toContainText(/no licence/i);
    /* A live line of a company that holds none still says none. */
    await expect(line(page, "13105550177")).toContainText(/no licence/i);
  });

  test("an allowance the server could not read is said so - it is not 'no allowance'", async ({ page, office }) => {
    await openFaxLines(page, office, { couldNotRead: ["fax.included_pages"] });
    await loaded(page);
    await expect(page.getByRole("main")).toContainText(/could not be read/i);
    await expect(page.getByRole("main")).not.toContainText(/no allowance set/i);
    /* The pages used are still the server's own figure - on the line or, where a column is narrow, in its tooltip. */
    expect(await saysAnywhere(line(page, "12125550141"))).toMatch(/37 pages used/);
  });

  for (const [where, size] of [
    ["in eight columns, on a wide window", WIDE],
    ["on a card, on a phone", PHONE],
  ] as const) {
    test(`with the allowance unread the pages used are still printed on the line - ${where}`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await openFaxLines(page, office, { couldNotRead: ["fax.included_pages"] });
      await loaded(page);
      await expect(line(page, "12125550141")).toContainText("37 pages used");
    });
  }

  /* On a laptop (folded) there is no bar to read the pages from either: the
     line prints them under "Allowance could not be read", with what was
     charged, and the licence under that. */
  test("with the allowance unread the pages used and charged are printed on the line - folded, on a laptop", async ({ page, office }) => {
    await openFaxLines(page, office, { couldNotRead: ["fax.included_pages"] });
    await loaded(page);
    await expect(panel(page)).toHaveAttribute("data-layout", "folded");
    await expect(line(page, "12125550141")).toContainText("37 pages used");
    await expect(line(page, "12125550142")).toContainText(/120 pages used · 11 charged · \$0\.66/);
  });

  test("pages used of the pages included this month", async ({ page, office }) => {
    await openFaxLines(page, office);
    await loaded(page);
    await expect(line(page, "12125550141")).toContainText(new RegExp(`37 of ${FAX_INCLUDED_PAGES}`));
    /* The allowance used up: it says so, and that further pages are charged. */
    await expect(line(page, "12125550142")).toContainText(new RegExp(`${FAX_INCLUDED_PAGES} of ${FAX_INCLUDED_PAGES}`));
    /* (Folded, the line says "11 pages beyond the allowance · $0.66"; the warning that further pages are charged is its tooltip.) */
    await expect(line(page, "12125550142")).toContainText(/charged|beyond the allowance/i);
    expect(await saysAnywhere(line(page, "12125550142"))).toMatch(/charged/i);
  });

  test("usage that could not be asked is said so - it is not 0 pages", async ({ page, office }) => {
    await openFaxLines(page, office);
    await loaded(page);
    const unknown = line(page, "13105550177");
    await expect(unknown).toContainText(/could not be asked|could not be read|not known|did not answer/i);
    const text = (await unknown.innerText()).replace(/\s+/g, " ");
    expect(text).not.toMatch(/(^|\s)0 of \d+/);
    expect(text).not.toMatch(/(^|\s)0 pages/);
  });

  test("its state: live, released and waiting with the days left, or gone", async ({ page, office }) => {
    await openFaxLines(page, office);
    await loaded(page);
    await expect(line(page, "12125550141")).toContainText("Live");
    const released = line(page, "13125550163");
    await expect(released).toContainText(/released/i);
    await expect(released).toContainText(/11 days/);
    await expect(line(page, "14155550118")).toContainText(/gone/i);
  });

  test("it is a view: nothing on it assigns, moves or releases a line", async ({ page, office }) => {
    await openFaxLines(page, office);
    await loaded(page);
    const actions = page.getByRole("main").getByRole("button", { name: /assign|release|reassign|remove|delete|unassign/i });
    await expect(actions).toHaveCount(0);
    /* The heading's sentence was shortened in 2213ea71 to "…, to look at only."; the longer one is its tooltip. */
    await expect(page.getByRole("main").getByRole("heading", { name: /fax lines/i }).locator("xpath=..")).toContainText(/to look at only|a view|company.s own portal/i);
  });

  test("nothing of a fax itself is asked for or shown", async ({ page, office }) => {
    const api = await openFaxLines(page, office);
    await loaded(page);
    /* Only the line list, the company list for the filter, and nothing about documents. */
    const paths = [...new Set(api.calls.map((call) => call.path))].sort();
    expect(paths.filter((path) => /document|file|download|thread|message/i.test(path))).toEqual([]);
  });
});

test.describe("Fax lines - filters by company and by state", () => {
  test("by state: the server is asked with the state's own word", async ({ page, office }) => {
    const api = await openFaxLines(page, office);
    await loaded(page);
    await page.getByRole("main").getByRole("combobox", { name: /state/i }).selectOption("released");
    await expect(line(page, "13125550163")).toBeVisible();
    await expect(lines(page)).toHaveCount(1);
    expect(lineRequests(api).at(-1)?.body).toMatchObject({ state: "released" });

    await page.getByRole("main").getByRole("combobox", { name: /state/i }).selectOption("gone");
    await expect(line(page, "14155550118")).toBeVisible();
    expect(lineRequests(api).at(-1)?.body).toMatchObject({ state: "gone" });
  });

  test("by company: the server is asked with the company's id", async ({ page, office }) => {
    const api = await openFaxLines(page, office);
    await loaded(page);
    await onlyCompany(page, "Acme Dental Group");
    await expect(lines(page)).toHaveCount(2);
    expect(lineRequests(api).at(-1)?.body).toMatchObject({ company_uuid: COMPANY.ACME });
    /* A filter that is not set is not sent as an empty one. */
    expect(lineRequests(api)[0].body).not.toHaveProperty("company_uuid");
    expect(lineRequests(api)[0].body).not.toHaveProperty("state");
  });

  test("typing a search is one request, not one a letter", async ({ page, office }) => {
    const api = await openFaxLines(page, office);
    await loaded(page);
    const before = lineRequests(api).length;
    await page.getByRole("main").getByRole("searchbox").first().pressSequentially("cedar s", { delay: 70 });
    await expect(lines(page)).toHaveCount(1);
    await page.waitForTimeout(700);
    expect(lineRequests(api).slice(before).map((call) => call.body?.search)).toEqual(["cedar s"]);
  });

  test("a filter that matches nothing, and no fax lines at all, are said in words", async ({ page, office }) => {
    await openFaxLines(page, office);
    await loaded(page);
    await page.getByRole("main").getByRole("searchbox").first().fill("no such company");
    await expect(page.getByRole("main")).toContainText(/no fax line matches|nothing matches/i);

    await openFaxLines(page, office, { empty: true });
    await expect(page.getByRole("main")).toContainText(/no fax lines/i);
  });
});

test.describe("Fax lines - the carrier is asked for one line, on demand, and never for the list", () => {
  test("loading the list, filtering it and paging it ask the carrier nothing", async ({ page, office }) => {
    const api = await openFaxLines(page, office);
    await loaded(page);
    await page.getByRole("main").getByRole("combobox", { name: /state/i }).selectOption("live");
    await expect(lines(page)).toHaveCount(3);
    await onlyCompany(page, "Acme Dental Group");
    await expect(lines(page)).toHaveCount(2);
    await page.getByRole("main").getByRole("searchbox").first().fill("5550141");
    await expect(lines(page)).toHaveCount(1);
    await page.waitForTimeout(600);
    expect(carrierRequests(api)).toEqual([]);
  });

  test("asking about one line is one request, for that line, and its answer is shown on that line", async ({ page, office }) => {
    const api = await openFaxLines(page, office);
    await loaded(page);
    await line(page, "12125550141").getByRole("button", { name: /ask the carrier/i }).click();
    await expect(line(page, "12125550141").getByTestId("carrier-answer")).toContainText(LISTED);
    await expect(line(page, "12125550141").getByTestId("carrier-answer")).toContainText(/Status: active/i);

    expect(carrierRequests(api).map((call) => call.body)).toEqual([{ uuid: "faxline-acme-1" }]);
    /* The other lines were not asked about, and still offer it. */
    await expect(line(page, "13105550177").getByRole("button", { name: /ask the carrier/i })).toBeVisible();
    /* And the list was not read again for it. */
    expect(lineRequests(api)).toHaveLength(1);
  });

  test("a released line can be asked about too, and two questions are two requests", async ({ page, office }) => {
    const api = await openFaxLines(page, office);
    await loaded(page);
    await line(page, "13125550163").getByRole("button", { name: /ask the carrier/i }).click();
    await expect(line(page, "13125550163").getByTestId("carrier-answer")).toContainText(LISTED);
    await line(page, "13105550177").getByRole("button", { name: /ask the carrier/i }).click();
    await expect(line(page, "13105550177").getByTestId("carrier-answer")).toContainText(LISTED);
    expect(carrierRequests(api).map((call) => call.body)).toEqual([{ uuid: "faxline-bolt-1" }, { uuid: "faxline-cedar-1" }]);
  });

  test("when the carrier cannot be asked the line says so, and nothing is made up", async ({ page, office }) => {
    office.allowConsole(/status of 502/);
    const said = "The carrier could not be asked about this number just now. Nothing was changed. Please try again in a moment.";
    const api = await openFaxLines(page, office, { refuse: { [CARRIER]: { status: 502, body: { success: false, message: said } } } });
    await loaded(page);
    await line(page, "12125550141").getByRole("button", { name: /ask the carrier/i }).click();
    await expect(line(page, "12125550141")).toContainText(/could not be asked/i);
    await expect(line(page, "12125550141")).not.toContainText(LISTED);
    expect(carrierRequests(api)).toHaveLength(1);
  });
});

test.describe("Fax lines - against a server without the additions, and when it fails", () => {
  test("a server without the route: the screen says it waits for the server update - not an error, and nothing to retry", async ({ page, office }) => {
    office.allowConsole(/status of 404/);
    const api = await openFaxLines(page, office, { serverWithoutAdditions: true });
    await expect(page.getByRole("main")).toContainText(/server update/i);
    await expect(page.getByRole("main").getByRole("button", { name: /try again/i })).toHaveCount(0);
    await page.waitForTimeout(500);
    /* It asked once and did not keep asking. */
    expect(lineRequests(api).length).toBeLessThanOrEqual(2);
    expect(carrierRequests(api)).toEqual([]);
  });

  test("a server that fails: said, with a way to try again", async ({ page, office }) => {
    office.allowConsole(/status of 500/);
    const api = await openFaxLines(page, office, { fails: [LINES] });
    await expect(page.getByRole("main")).toContainText(/could not load/i);
    const before = lineRequests(api).length;
    await page.getByRole("main").getByRole("button", { name: /try again/i }).first().click();
    await expect.poll(() => lineRequests(api).length).toBeGreaterThan(before);
  });
});

test.describe("Fax lines - at every width", () => {
  test("the page never scrolls sideways, nothing is cut off, and the list stays inside the window", async ({ page, office }, testInfo) => {
    await openFaxLines(page, office);
    await loaded(page);
    await atEveryWidth(page, office, testInfo, "fax lines", {
      clipped: "assert",
      check: async (size) => {
        await loaded(page);
        const box = await listBox(page).boundingBox();
        expect(box, "the list's box").not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(size.width + 1);
        const controls = page.getByRole("main").locator("select:visible, input[type='search']:visible");
        for (let index = 0; index < (await controls.count()); index += 1) {
          const right = await controls.nth(index).evaluate((el) => el.getBoundingClientRect().right);
          expect(right, `a filter ends off-screen at ${size.width}`).toBeLessThanOrEqual(size.width);
        }
      },
    });
  });

  /* The widths a back office is opened at, and the layout each one gets. */
  for (const [width, height, layout] of [
    [390, 844, "cards"],
    [768, 1024, "cards"],
    [1024, 768, "cards"],
    [1100, 760, "cards"],
    [1280, 800, "folded"],
    [1366, 768, "folded"],
    [1440, 900, "folded"],
    [1920, 1080, "full"],
  ] as const) {
    test(`at ${width}x${height} the list is ${layout}: nothing scrolls sideways, and every line's state and Ask the carrier are inside the list`, async ({ page, office }) => {
      await page.setViewportSize({ width, height });
      await openFaxLines(page, office);
      await loaded(page);
      await expect(panel(page)).toHaveAttribute("data-layout", layout);
      await expect(lines(page)).toHaveCount(5);
      const measured = await listBox(page).evaluate((box) => {
        const around = box.getBoundingClientRect();
        const each = Array.from(box.querySelectorAll("tbody tr, [data-fax-card]")).map((row) => {
          const ask = Array.from(row.querySelectorAll("button")).find((button) => (button.textContent || "").trim() === "Ask the carrier");
          const state = Array.from(row.querySelectorAll("span, div")).find((node) => /^(Live|Gone|Released)/.test((node.textContent || "").trim()) && node.children.length === 0);
          return { askRight: ask ? ask.getBoundingClientRect().right : null, stateRight: state ? state.getBoundingClientRect().right : null };
        });
        return { sideways: box.scrollWidth - box.clientWidth, right: Math.min(around.right, window.innerWidth), each };
      });
      expect(measured.sideways, "the list scrolls sideways inside its box").toBeLessThanOrEqual(1);
      for (const [index, row] of measured.each.entries()) {
        expect(row.askRight, `line ${index + 1} has an Ask the carrier button`).not.toBeNull();
        expect(row.askRight!, `line ${index + 1}: Ask the carrier ends inside the list`).toBeLessThanOrEqual(measured.right + 1);
        expect(row.stateRight, `line ${index + 1} says its state`).not.toBeNull();
        expect(row.stateRight!, `line ${index + 1}: its state ends inside the list`).toBeLessThanOrEqual(measured.right + 1);
      }
      expect(await sidewaysOverflow(page), "the page scrolls sideways").toBe(0);
    });
  }

  test("on a phone each line is a card that says the whole of it, and the cards scroll up and down in their own box", async ({ page, office }) => {
    await page.setViewportSize(PHONE);
    await openFaxLines(page, office);
    await loaded(page);
    await expect(page.getByRole("main").locator("table")).toHaveCount(0);
    const first = line(page, "12125550141");
    for (const words of ["+12125550141", "Acme Dental Group", "Priya Raman", "37 of 120", /included with the plan/i, "Live"]) {
      await expect(first).toContainText(words);
    }
    const ask = first.getByRole("button", { name: "Ask the carrier" });
    await ask.scrollIntoViewIfNeeded();
    await settle(page, 100);
    await expect(ask).toBeInViewport();
    expect(await listBox(page).evaluate((box) => box.scrollWidth - box.clientWidth), "the cards scroll sideways").toBeLessThanOrEqual(1);
  });
});
