import { COMPANY, FAX_INCLUDED_PAGES, dayOnScreen } from "./support/api-mock";
import { atEveryWidth, settle } from "./support/layout";
import { FAX_LINES } from "./support/api-mock";
import { expect, test, type Office } from "./support/session";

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

const table = (page: Page) => page.getByRole("main").locator("table").last();
const line = (page: Page, number: string) => table(page).locator("tbody tr").filter({ hasText: number }).first();

/**
 * Narrow the list to one company, by whatever the screen offers for it: a
 * company filter above the list, or a "show only this company" control on
 * one of its rows.
 */
const onlyCompany = async (page: Page, name: string) => {
  const filter = page.getByRole("main").getByRole("combobox", { name: /company/i });
  if (await filter.count()) return void (await filter.selectOption({ label: name }));
  await table(page)
    .locator("tbody tr")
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
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
  });

  test("a line that belongs to nobody says nobody", async ({ page, office }) => {
    await openFaxLines(page, office);
    await loaded(page);
    await expect(line(page, "12125550142")).toContainText(/nobody/i);
    await expect(line(page, "14155550118")).toContainText(/nobody/i);
    await expect(line(page, "12125550141")).not.toContainText(/nobody/i);
  });

  test("the licence behind it: price, status, and when it ends", async ({ page, office }) => {
    /* A licence the company pays for. */
    const paid = FAX_LINES.map((row) => (row.uuid === "faxline-acme-1" ? { ...row, licence: { status: "ACTIVE", unit_price: 7.25, ends_at: null, included: false } } : row));
    await openFaxLines(page, office, { faxLines: paid });
    await loaded(page);
    await expect(line(page, "12125550141")).toContainText("$7.25");
    await expect(line(page, "12125550141")).toContainText("Active");
    const ending = line(page, "12125550142");
    await expect(ending).toContainText(/cancelled/i);
    await expect(ending).toContainText(dayOnScreen(18));
    /* A company that holds no licence: said, not left blank. */
    await expect(line(page, "13105550177")).toContainText(/no licence/i);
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
    /* The pages used are still the server's own figure. */
    await expect(line(page, "12125550141")).toContainText("37");
  });

  test("pages used of the pages included this month", async ({ page, office }) => {
    await openFaxLines(page, office);
    await loaded(page);
    await expect(line(page, "12125550141")).toContainText(new RegExp(`37 of ${FAX_INCLUDED_PAGES}`));
    /* The allowance used up: it says so, and that further pages are charged. */
    await expect(line(page, "12125550142")).toContainText(new RegExp(`${FAX_INCLUDED_PAGES} of ${FAX_INCLUDED_PAGES}`));
    await expect(line(page, "12125550142")).toContainText(/charged/i);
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
    await expect(table(page).locator("tbody tr")).toHaveCount(1);
    expect(lineRequests(api).at(-1)?.body).toMatchObject({ state: "released" });

    await page.getByRole("main").getByRole("combobox", { name: /state/i }).selectOption("gone");
    await expect(line(page, "14155550118")).toBeVisible();
    expect(lineRequests(api).at(-1)?.body).toMatchObject({ state: "gone" });
  });

  test("by company: the server is asked with the company's id", async ({ page, office }) => {
    const api = await openFaxLines(page, office);
    await loaded(page);
    await onlyCompany(page, "Acme Dental Group");
    await expect(table(page).locator("tbody tr")).toHaveCount(2);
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
    await expect(table(page).locator("tbody tr")).toHaveCount(1);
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
    await expect(table(page).locator("tbody tr")).toHaveCount(3);
    await onlyCompany(page, "Acme Dental Group");
    await expect(table(page).locator("tbody tr")).toHaveCount(2);
    await page.getByRole("main").getByRole("searchbox").first().fill("5550141");
    await expect(table(page).locator("tbody tr")).toHaveCount(1);
    await page.waitForTimeout(600);
    expect(carrierRequests(api)).toEqual([]);
  });

  test("asking about one line is one request, for that line, and its answer is shown on that line", async ({ page, office }) => {
    const api = await openFaxLines(page, office);
    await loaded(page);
    await line(page, "12125550141").getByRole("button", { name: /ask the carrier/i }).click();
    await expect(line(page, "12125550141")).toContainText(/carrier lists this number/i);
    await expect(line(page, "12125550141")).toContainText(/active/i);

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
    await expect(line(page, "13125550163")).toContainText(/carrier lists this number/i);
    await line(page, "13105550177").getByRole("button", { name: /ask the carrier/i }).click();
    await expect(line(page, "13105550177")).toContainText(/carrier lists this number/i);
    expect(carrierRequests(api).map((call) => call.body)).toEqual([{ uuid: "faxline-bolt-1" }, { uuid: "faxline-cedar-1" }]);
  });

  test("when the carrier cannot be asked the line says so, and nothing is made up", async ({ page, office }) => {
    office.allowConsole(/status of 502/);
    const said = "The carrier could not be asked about this number just now. Nothing was changed. Please try again in a moment.";
    const api = await openFaxLines(page, office, { refuse: { [CARRIER]: { status: 502, body: { success: false, message: said } } } });
    await loaded(page);
    await line(page, "12125550141").getByRole("button", { name: /ask the carrier/i }).click();
    await expect(line(page, "12125550141")).toContainText(/could not be asked/i);
    await expect(line(page, "12125550141")).not.toContainText(/carrier lists this number/i);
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
  test("the page never scrolls sideways, nothing is cut off, and the table scrolls in its own box", async ({ page, office }, testInfo) => {
    await openFaxLines(page, office);
    await loaded(page);
    await atEveryWidth(page, office, testInfo, "fax lines", {
      clipped: "assert",
      check: async (size) => {
        const box = await table(page).evaluate((el) => {
          let node = el.parentElement;
          while (node && !/(auto|scroll)/.test(getComputedStyle(node).overflowX)) node = node.parentElement;
          const rect = node!.getBoundingClientRect();
          return { right: rect.right, left: rect.left };
        });
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(size.width + 1);
        const controls = page.getByRole("main").locator("select:visible, input[type='search']:visible");
        for (let index = 0; index < (await controls.count()); index += 1) {
          const right = await controls.nth(index).evaluate((el) => el.getBoundingClientRect().right);
          expect(right, `a filter ends off-screen at ${size.width}`).toBeLessThanOrEqual(size.width);
        }
      },
    });
  });

  test("on a phone, scrolling the table sideways keeps the fax number in sight", async ({ page, office }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFaxLines(page, office);
    await loaded(page);
    await table(page).evaluate((el) => {
      let node = el.parentElement;
      while (node && !/(auto|scroll)/.test(getComputedStyle(node).overflowX)) node = node.parentElement;
      node!.scrollTo({ left: 900 });
    });
    await settle(page, 150);
    await expect(table(page).locator("tbody tr").first().locator("td").first()).toBeInViewport();
    await expect(table(page).locator("tbody tr").first().locator("td").first()).toContainText("+12125550141");
  });
});
