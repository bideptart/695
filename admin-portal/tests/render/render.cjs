/* Draws the plans and add-ons screens in a real browser, against stand-in
 * data, at three widths - and checks what a screenshot is too easy to miss:
 * that the page itself never scrolls sideways, that a drawer fits the window,
 * that nothing inside a drawer is cut off, and that the words the screens are
 * meant to say are on them.
 *
 * It is run by tests/render/run.sh inside the Playwright image; it is not part
 * of `npm run test` (there is no browser where the unit tests run).
 *
 *   DIST        the built app (with the stand-in API origin baked in)
 *   OUT         where the screenshots and the report go
 *   PLAYWRIGHT  the folder that holds playwright-core
 *
 * No request leaves the browser: every call to the stand-in API origin is
 * answered here, from fixtures.cjs. Nothing is signed in to.
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const F = require("./fixtures.cjs");

const DIST = process.env.DIST;
const OUT = process.env.OUT;
const { chromium } = require(path.join(process.env.PLAYWRIGHT || "/pw/node_modules", "playwright-core"));

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".otf": "font/otf", ".ico": "image/x-icon", ".csv": "text/csv" };
const server = http.createServer((req, res) => {
  const clean = decodeURIComponent(req.url.split("?")[0]);
  let file = path.join(DIST, clean);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

/* A phone, a tablet, and the laptop widths in between - where the navigation
   is on screen beside the page and a drawer has the least room. */
const VIEWPORTS = [
  { name: "380", width: 380, height: 800 },
  { name: "768", width: 768, height: 900 },
  { name: "1024", width: 1024, height: 768 },
  { name: "1100", width: 1100, height: 800 },
  { name: "1280", width: 1280, height: 800 },
  { name: "1366", width: 1366, height: 768 },
  { name: "1440", width: 1440, height: 900 },
  { name: "1920", width: 1920, height: 1080 },
].filter((viewport) => !process.env.WIDTHS || process.env.WIDTHS.split(",").includes(viewport.name));

const results = [];
const note = (scenario, viewport, ok, what) => {
  results.push({ scenario, viewport, ok, what });
  console.log(`${ok ? "  ok  " : "  FAIL"} [${viewport}] ${scenario}: ${what}`);
};

/* One page, signed in by stand-in state, with every API call answered here. */
const open = async (browser, viewport, server_, route) => {
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
  await context.addInitScript(() => {
    localStorage.setItem("organisation_uuid", "00000000-0000-4000-8000-00000000org1");
    localStorage.setItem("organisation_name", "Stand-in organisation");
    localStorage.setItem(
      "persist:root",
      JSON.stringify({
        auth: JSON.stringify({}),
        user: JSON.stringify({ user: { token: "stand-in-not-a-token" }, userInfo: null, showMessagePreview: false }),
        _persist: JSON.stringify({ version: 1, rehydrated: true }),
      }),
    );
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  /* "Leave without saving?" - answered by whatever the scenario last set. */
  page.leaveAnswers = [];
  page.leaveAnswer = false;
  page.on("dialog", (dialog) => {
    page.leaveAnswers.push(dialog.message());
    if (page.leaveAnswer) dialog.accept();
    else dialog.dismiss();
  });
  const problems = [];
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) problems.push(`console: ${message.text().slice(0, 300)}`);
  });
  await page.route("http://api.standin.invalid/**", async (request) => {
    const url = new URL(request.request().url());
    const answer = await route(url.pathname.replace(/^\/api\//, ""), request.request());
    if (answer && answer.status) return request.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) });
    return request.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answer || F.page([])) });
  });
  return { context, page, problems };
};

const serverKinds = {
  new: { plans: F.PLANS_NEW_SERVER, addons: F.ADDONS_NEW_SERVER },
  old: { plans: F.PLANS_OLD_SERVER, addons: F.ADDONS_OLD_SERVER },
};

const routeFor = (kind, extra = {}) => async (pathname, request) => {
  if (extra[pathname]) return extra[pathname](request);
  if (pathname.startsWith("admin/plan/change-status/") && extra.__status) return extra.__status(decodeURIComponent(pathname));
  if (pathname === "admin/plan/list") return F.page(serverKinds[kind].plans);
  if (pathname === "admin/addon/list") return F.page(serverKinds[kind].addons);
  if (pathname === "admin/company/list") return F.page(F.COMPANIES);
  if (pathname === "admin/rate/list" || pathname === "admin/rate/call-rate/list") return F.RATE_CARDS;
  if (pathname.startsWith("admin/company-ops/history/")) return { success: true, message: "History", data: [] };
  return F.page([]);
};

/* What every screenshot is held to. */
const layout = async (page, scenario, viewport, { drawer = false } = {}) => {
  /* A drawer slides in; it is measured once it has arrived. */
  if (drawer) await page.waitForTimeout(450);
  const facts = await page.evaluate((withDrawer) => {
    const doc = document.documentElement;
    const out = { pageWide: doc.scrollWidth - window.innerWidth, pageTall: doc.scrollHeight - window.innerHeight, drawer: null, clipped: [], squeezed: [], covered: [] };
    /* A table cell whose words do not fit in it spills over its neighbour;
       and a button something else lies on top of cannot be pressed. */
    /* With a drawer open it is the drawer that is being looked at, not the
       list underneath it (which may be another screen's). */
    for (const cell of document.querySelectorAll(withDrawer ? "#drawer-example td, #drawer-example th" : "main td, main th")) {
      const r = cell.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (cell.scrollWidth > cell.clientWidth + 1 && out.squeezed.length < 4) out.squeezed.push(`"${cell.innerText.slice(0, 30)}" needs ${cell.scrollWidth}px in ${cell.clientWidth}px`);
    }
    for (const button of document.querySelectorAll(withDrawer ? "#drawer-example button" : "main button")) {
      const r = button.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) continue;
      const x = Math.min(Math.max(r.left + r.width / 2, 0), window.innerWidth - 1);
      const y = Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1);
      const top = document.elementFromPoint(x, y);
      if (!top || button.contains(top) || top.contains(button)) continue;
      /* Scrolled out of its own box, or under the drawer or a dialog that is
         meant to be on top, is not "covered". */
      if (top.closest('#drawer-example, [role="menu"], .fixed') && !button.closest('#drawer-example, [role="menu"], .fixed')) continue;
      let clipper = button.parentElement;
      let clippedAway = false;
      while (clipper) {
        const style = getComputedStyle(clipper);
        if (["auto", "scroll", "hidden"].includes(style.overflowY) || ["auto", "scroll", "hidden"].includes(style.overflowX)) {
          const c = clipper.getBoundingClientRect();
          if (x < c.left || x > c.right || y < c.top || y > c.bottom) { clippedAway = true; break; }
        }
        clipper = clipper.parentElement;
      }
      if (clippedAway) continue;
      if (top.closest("thead, header, .sticky")) continue;
      if (out.covered.length < 4) out.covered.push(`"${button.innerText.slice(0, 24)}" is under ${top.tagName.toLowerCase()} "${(top.innerText || "").slice(0, 24)}"`);
    }
    if (withDrawer) {
      const el = document.getElementById("drawer-example");
      if (el) {
        const rect = el.getBoundingClientRect();
        out.drawer = { left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), window: window.innerWidth };
        /* Anything inside the drawer that sticks out of it sideways, unless it
           is inside something that scrolls sideways on purpose. */
        for (const node of el.querySelectorAll("*")) {
          const r = node.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          if (r.right <= rect.right + 1 && r.left >= rect.left - 14) continue;
          let scroller = node.parentElement;
          let inScroller = false;
          while (scroller && scroller !== el) {
            const style = getComputedStyle(scroller);
            if (["auto", "scroll", "hidden"].includes(style.overflowX)) { inScroller = true; break; }
            scroller = scroller.parentElement;
          }
          if (!inScroller) out.clipped.push(`${node.tagName.toLowerCase()}.${String(node.className).slice(0, 60)} right=${Math.round(r.right)} left=${Math.round(r.left)}`);
          if (out.clipped.length >= 5) break;
        }
      }
    }
    return out;
  }, drawer);
  note(scenario, viewport.name, facts.pageWide <= 1, `the page does not scroll sideways (overflow ${facts.pageWide}px)`);
  note(scenario, viewport.name, facts.pageTall <= 1, `the page itself does not scroll down (overflow ${facts.pageTall}px)`);
  note(scenario, viewport.name, facts.squeezed.length === 0, facts.squeezed.length ? `a table cell is too narrow for its words: ${facts.squeezed.join(" | ")}` : "no table cell is too narrow for its words");
  note(scenario, viewport.name, facts.covered.length === 0, facts.covered.length ? `a button has something on top of it: ${facts.covered.join(" | ")}` : "no button has something on top of it");
  if (drawer) await reachable(page, scenario, viewport);
  else await rowActionsOnScreen(page, scenario, viewport);
  if (drawer) {
    note(scenario, viewport.name, !!facts.drawer, "the drawer is open");
    if (facts.drawer) {
      note(scenario, viewport.name, facts.drawer.left >= 0 && facts.drawer.right <= facts.drawer.window + 1, `the drawer fits the window (left ${facts.drawer.left}, right ${facts.drawer.right} of ${facts.drawer.window})`);
      note(scenario, viewport.name, facts.drawer.width >= Math.min(facts.drawer.window - 17, 340), `the drawer is wide enough to use (${facts.drawer.width}px of ${facts.drawer.window})`);
      note(scenario, viewport.name, facts.clipped.length === 0, facts.clipped.length ? `sticks out of the drawer: ${facts.clipped.join(" | ")}` : "nothing sticks out of the drawer");
    }
  }
};

/* What is on the page, as somebody reads it: only what is displayed (a list
   that is drawn as cards at this width does not also count as a table), and
   without regard to case, since small labels are set in capitals by CSS. */
const wordsOn = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").toLowerCase());
/* EVERY CONTROL IN AN OPEN DRAWER CAN BE CLICKED. Each input, select,
   textarea and button of the drawer on top is brought into view in turn, and
   what is at its centre has to be that control (or its label, or something
   inside it) - not the navigation, and not anything else lying over it. The
   drawer's own left edge is probed the same way. This is the check for the
   drawer that slid under the navigation at laptop widths. */
const reachable = async (page, scenario, viewport) => {
  const found = await page.evaluate(() => {
    const drawers = [...document.querySelectorAll('[id="drawer-example"]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.left < window.innerWidth - 1;
    });
    const drawer = drawers[drawers.length - 1];
    if (!drawer) return { controls: 0, blocked: ["no drawer is open"], underNav: 0, edge: [] };
    const blocked = [];
    let underNav = 0;
    let controls = 0;
    const nameOf = (el) => (el.getAttribute("aria-label") || el.name || el.id || el.innerText || el.placeholder || el.type || el.tagName).toString().slice(0, 40);
    for (const el of drawer.querySelectorAll("input, select, textarea, button")) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      controls += 1;
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) {
        if (blocked.length < 6) blocked.push(`"${nameOf(el)}" cannot be brought into the window (centre ${Math.round(x)},${Math.round(y)})`);
        continue;
      }
      const top = document.elementFromPoint(x, y);
      if (top && (top === el || el.contains(top) || top.contains(el) || (top.closest("label") && top.closest("label").contains(el)))) continue;
      if (top && top.closest("aside, nav")) underNav += 1;
      if (blocked.length < 6) blocked.push(`"${nameOf(el)}" is under ${top ? `${top.tagName.toLowerCase()}${top.closest("aside, nav") ? " (the navigation)" : ""} "${(top.innerText || "").slice(0, 24)}"` : "nothing"}`);
    }
    const rect = drawer.getBoundingClientRect();
    const edge = [];
    for (const fraction of [0.15, 0.35, 0.55, 0.75, 0.9]) {
      const x = Math.max(rect.left, 0) + 12;
      const y = rect.top + rect.height * fraction;
      if (y < 0 || y > window.innerHeight - 1) continue;
      const top = document.elementFromPoint(x, y);
      if (!top || !drawer.contains(top)) edge.push(`at ${Math.round(x)},${Math.round(y)}: ${top ? top.tagName.toLowerCase() : "nothing"}${top && top.closest("aside, nav") ? " (the navigation)" : ""}`);
    }
    return { controls, blocked, underNav, edge };
  });
  note(scenario, viewport.name, found.controls > 0 && found.blocked.length === 0, found.blocked.length ? `a control in the drawer cannot be clicked: ${found.blocked.join(" | ")}` : `every control in the drawer can be clicked (${found.controls} inputs, selects and buttons, each probed at its centre)`);
  note(scenario, viewport.name, found.underNav === 0 && found.edge.length === 0, found.edge.length || found.underNav ? `part of the drawer is under something else: ${found.edge.join(" | ")}${found.underNav ? ` (${found.underNav} controls under the navigation)` : ""}` : "no part of the drawer is under the navigation");
};

/* ON A LIST, EVERY ROW'S ACTIONS BUTTON IS ON SCREEN WITHOUT SCROLLING THE
   LIST SIDEWAYS: it lies inside its scrolling box, and that box has nothing
   wider than itself in it. */
const rowActionsOnScreen = async (page, scenario, viewport) => {
  const found = await page.evaluate(() => {
    const out = { buttons: 0, outside: [], overflow: [] };
    const boxes = new Set();
    for (const button of document.querySelectorAll('main button[aria-label^="Actions for "]')) {
      const r = button.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      out.buttons += 1;
      let box = button.parentElement;
      while (box && !["auto", "scroll"].includes(getComputedStyle(box).overflowX)) box = box.parentElement;
      if (!box) continue;
      boxes.add(box);
      const b = box.getBoundingClientRect();
      if ((r.right > b.right + 1 || r.left < b.left - 1) && out.outside.length < 4) out.outside.push(`"${button.getAttribute("aria-label")}" is ${Math.round(r.right - b.right)}px past the right edge of its list`);
    }
    for (const box of boxes) if (box.scrollWidth > box.clientWidth + 1) out.overflow.push(`${box.scrollWidth}px of list in a ${box.clientWidth}px box`);
    return out;
  });
  if (!found.buttons) return;
  note(scenario, viewport.name, found.outside.length === 0 && found.overflow.length === 0, found.outside.length || found.overflow.length ? `a row's Actions button needs the list scrolled sideways: ${[...found.outside, ...found.overflow].join(" | ")}` : `every row's Actions button is on screen without scrolling the list sideways (${found.buttons} rows)`);
};

const says = async (page, scenario, viewport, texts) => {
  const body = await wordsOn(page);
  for (const text of texts) note(scenario, viewport.name, body.includes(text.toLowerCase()), `says "${text}"`);
};
const doesNotSay = async (page, scenario, viewport, texts) => {
  const body = await wordsOn(page);
  for (const text of texts) note(scenario, viewport.name, !body.includes(text.toLowerCase()), `does not say "${text}"`);
};

const shot = async (page, scenario, viewport) => {
  await page.screenshot({ path: path.join(OUT, `${scenario}-${viewport.name}.png`) });
};

/* The first thing with these words that is actually displayed. */
const seen = (page, text) => page.getByText(text).filter({ visible: true }).first();

/* A row's action: the list's own "Actions for <name>" menu, then the item. */
const rowAction = async (page, name, action) => {
  const menu = page.getByRole("button", { name: `Actions for ${name}`, exact: true }).filter({ visible: true }).first();
  await menu.waitFor();
  await menu.click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
};

const openManagePlan = async (page) => {
  await page.goto("http://127.0.0.1:4173/companies");
  await seen(page, "Northwind Traders Ltd").waitFor();
  await page.getByRole("button", { name: "Manage", exact: true }).first().click();
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await seen(page, "Business phone Professional").waitFor();
};

const openPlans = async (page) => {
  await page.goto("http://127.0.0.1:4173/plans");
  await seen(page, "Business phone Starter").waitFor();
};

const SCENARIOS = [
  {
    name: "01-plans-list-new-server",
    run: async (page, viewport) => {
      await openPlans(page);
      await says(page, "01-plans-list-new-server", viewport, ["Active", "Deactivated", "On the pricing page", "Not shown: hidden", "Not shown: deactivated", "Not shown: no price", "On the pricing page: no price", "not set", "Free", "Quoted", "Companies on it", "128 companies, 120 active", "No company", "not known", "No fax rate card", "Support", "Contact centre", "14 plans", "could not read this plan's add-ons"]);
      await doesNotSay(page, "01-plans-list-new-server", viewport, ["Inactive", "worked out here", "$0.00"]);
      await layout(page, "01-plans-list-new-server", viewport);
    },
  },
  {
    name: "02-plans-list-old-server",
    server: "old",
    run: async (page, viewport) => {
      await openPlans(page);
      await says(page, "02-plans-list-old-server", viewport, ["On the pricing page *", "worked out here", "this server does not send them yet"]);
      await doesNotSay(page, "02-plans-list-old-server", viewport, ["Companies on it", "No company", "Not shown: no price", "included,"]);
      await layout(page, "02-plans-list-old-server", viewport);
    },
  },
  {
    name: "03-plans-filters",
    run: async (page, viewport) => {
      await openPlans(page);
      await page.getByLabel("Status").selectOption("deactivated");
      await says(page, "03-plans-filters", viewport, ["Business phone Legacy 2024", "1 of 14 listed", "Clear filters"]);
      await doesNotSay(page, "03-plans-filters", viewport, ["Business phone Starter"]);
      await page.getByLabel("Product line").selectOption("CX");
      await says(page, "03-plans-filters", viewport, ["No plan matches these filters."]);
      await layout(page, "03-plans-filters", viewport);
    },
  },
  {
    name: "04-pricing-page-view",
    run: async (page, viewport) => {
      await openPlans(page);
      await page.getByRole("tab", { name: "Pricing page" }).click();
      await seen(page, "Card 1").waitFor();
      await says(page, "04-pricing-page-view", viewport, ["Card 1", "Not on the page", "never shows a plan on this line", "never prints a price on the AI agents line", "Most popular", "Sold by sales", "Let's talk"]);
      await layout(page, "04-pricing-page-view", viewport);
    },
  },
  {
    name: "05-pricing-page-view-old-server",
    server: "old",
    run: async (page, viewport) => {
      await openPlans(page);
      await page.getByRole("tab", { name: "Pricing page" }).click();
      await seen(page, "Card 1").waitFor();
      await says(page, "05-pricing-page-view-old-server", viewport, ["the server did not say", "A plan with no price is not caught this way"]);
      await layout(page, "05-pricing-page-view-old-server", viewport);
    },
  },
  {
    name: "06-deactivate-says-first",
    run: async (page, viewport, ctx) => {
      await openPlans(page);
      await rowAction(page, "Business phone Professional", "Deactivate");
      await says(page, "06-deactivate-says-first", viewport, ['Deactivate "Business phone Professional"?', "comes off the public pricing page at once", "The 128 companies on this plan keep it", "Nobody new can buy it"]);
      note("06-deactivate-says-first", viewport.name, !ctx.sent["plan-status"], "nothing has been sent while the notice is up");
      await layout(page, "06-deactivate-says-first", viewport);
      await page.getByRole("button", { name: "Deactivate", exact: true }).click();
      await page.waitForTimeout(300);
      note("06-deactivate-says-first", viewport.name, ctx.sent["plan-status"] === `admin/plan/change-status/${F.ODD_IDS[3]}/D`, "confirming sends the status change, with the plan's id exactly as it came");
    },
  },
  {
    name: "07-delete-refused-with-companies",
    run: async (page, viewport) => {
      await openPlans(page);
      await rowAction(page, "Business phone Starter", "Delete");
      await says(page, "07-delete-refused-with-companies", viewport, ["cannot be deleted", "41 companies are on this plan", "Deactivate it instead"]);
      note("07-delete-refused-with-companies", viewport.name, (await page.getByRole("button", { name: "Delete plan" }).count()) === 0, "no Delete button is offered for a plan with companies on it");
      await layout(page, "07-delete-refused-with-companies", viewport);
    },
  },
  {
    name: "07a-last-row-menu",
    run: async (page, viewport) => {
      const name = "07a-last-row-menu";
      await openPlans(page);
      /* The last plan in the list is out of view until the list is scrolled. */
      const last = page.getByRole("button", { name: "Actions for AI agent pool", exact: true }).filter({ visible: true }).first();
      const before = await last.evaluate((el) => {
        let box = el.parentElement;
        while (box && !["auto", "scroll"].includes(getComputedStyle(box).overflowY)) box = box.parentElement;
        const r = el.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        return { below: r.top > b.bottom - 1, scrollable: box.scrollHeight > box.clientHeight + 1 };
      });
      note(name, viewport.name, before.below && before.scrollable, "the last row starts out of view, below the fold of its list");
      await last.click();
      const item = page.getByRole("menuitem", { name: "View prices", exact: true });
      await item.waitFor();
      await page.waitForTimeout(400);
      note(name, viewport.name, await item.isVisible(), "its menu is still open after the scroll that brought the row into view has settled");
      const where = await item.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth;
      });
      note(name, viewport.name, where, "and the menu is inside the window");
      await item.click();
      await seen(page, "Prices of AI agent pool").waitFor();
      await says(page, name, viewport, ["Prices of AI agent pool", "Every 3 months", "Annual"]);
      await page.getByRole("button", { name: "Close", exact: true }).click();
      /* The same on the Add-ons list. */
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await rowAction(page, "Room and desk devices", "Edit");
      await seen(page, "On each plan").waitFor();
      note(name, viewport.name, await page.getByLabel("Name").first().inputValue() === "Room and desk devices", "the last add-on's menu opens its form");
    },
  },
  {
    name: "07b-plans-refused",
    extra: { "admin/plan/list": () => ({ status: 403, body: { success: false, message: "Forbidden" } }) },
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/plans");
      await seen(page, "You do not have access to plans.").waitFor();
      await doesNotSay(page, "07b-plans-refused", viewport, ["Try again"]);
      await layout(page, "07b-plans-refused", viewport);
    },
  },
  {
    name: "07c-plans-failed-and-none",
    extra: { "admin/plan/list": () => ({ status: 500, body: { success: false, message: "Unable to fetch plans" } }), "admin/addon/list": () => F.page([]) },
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/plans");
      await seen(page, "The plans could not be loaded.").waitFor();
      await says(page, "07c-plans-failed-and-none", viewport, ["Unable to fetch plans", "Try again"]);
      await layout(page, "07c-plans-failed-and-none", viewport);
      await shot(page, "07c-plans-failed", viewport);
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "There are no add-ons yet.").waitFor();
      await layout(page, "07c-addons-none", viewport);
    },
  },
  {
    name: "08-plan-form-support-plan",
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/plans");
      await seen(page, "Business phone Starter").waitFor();
      await rowAction(page, "Support Advanced", "Edit");
      await seen(page, "Product and tier").waitFor();
      await page.waitForTimeout(700);
      const product = await page.evaluate(() => (document.getElementById("product") ? document.getElementById("product").innerText : ""));
      const chosen = product.split("Tier name")[0];
      note("08-plan-form-support-plan", viewport.name, /Support/.test(chosen) && !/Business phone/.test(chosen), "a Support (CX) plan opens as Support, not as Business phone");
      await says(page, "08-plan-form-support-plan", viewport, ["Sold by sales only", "Calling minutes included", "Texts included", "MMS included", "Leave empty for not set"]);
      await layout(page, "08-plan-form-support-plan", viewport, { drawer: true });
      await shot(page, "08-plan-form-support-plan-top", viewport);
      await page.locator("#includes").scrollIntoViewIfNeeded();
    },
  },
  {
    name: "09-plan-form-new",
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/plans");
      await seen(page, "Business phone Starter").waitFor();
      await page.getByRole("button", { name: /^Add( plan)?$/ }).filter({ visible: true }).first().click();
      await seen(page, "Product and tier").waitFor();
      await page.waitForTimeout(500);
      const product = await page.evaluate(() => (document.getElementById("product") ? document.getElementById("product").innerText : ""));
      note("09-plan-form-new", viewport.name, !/Business phone/.test(product.split("Tier name")[0]), "a new plan has no product line chosen for it");
      await layout(page, "09-plan-form-new", viewport, { drawer: true });
    },
  },
  {
    name: "10-addons-list-new-server",
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await says(page, "10-addons-list-new-server", viewport, ["$9.00 a number a month", "plus $5.00 once", "On sale", "Not sold here", "Deactivated", "Can be bought and does nothing", "2 included, 2 own price", "no fax rate card and cannot send fax", "not set", "3 can be bought and do nothing"]);
      await layout(page, "10-addons-list-new-server", viewport);
    },
  },
  {
    name: "11-addons-list-old-server",
    server: "old",
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await says(page, "11-addons-list-old-server", viewport, ["this server does not say yet"]);
      await doesNotSay(page, "11-addons-list-old-server", viewport, ["Can be bought and does nothing"]);
      await layout(page, "11-addons-list-old-server", viewport);
    },
  },
  {
    name: "11b-addon-deactivate-says-first",
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await rowAction(page, "Fax line", "Deactivate");
      await says(page, "11b-addon-deactivate-says-first", viewport, ['Deactivate "Fax line"?', "nobody can buy it", "go on being charged for it at each renewal"]);
      await layout(page, "11b-addon-deactivate-says-first", viewport);
    },
  },
  {
    name: "12-addon-form-fax",
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await rowAction(page, "Fax line", "Edit");
      await seen(page, "On each plan").waitFor();
      await seen(page, "Business phone Starter").waitFor();
      await says(page, "12-addon-form-fax", viewport, ["Pages included per line, per month", "Most pages in one fax", "Not set", "Position in the list", "Update add-on", "Saving sends them back unchanged", "Settings for plans that are not in the plan list"]);
      await layout(page, "12-addon-form-fax", viewport, { drawer: true });
      await shot(page, "12-addon-form-fax-top", viewport);
      await page.locator("#addon-plans").scrollIntoViewIfNeeded();
      await says(page, "12-addon-form-fax", viewport, ["Cannot send fax", "Set every plan listed to", "Set Business phone to", "Show deactivated plans (1)", "Own price $", "Deactivated", "Not shown"]);
      await layout(page, "12-addon-form-fax-plans", viewport, { drawer: true });
    },
  },
  {
    name: "13-addon-form-untouched-save",
    run: async (page, viewport, ctx) => {
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await rowAction(page, "Fax line", "Edit");
      await seen(page, "Business phone Starter").waitFor();
      await page.getByRole("button", { name: "Update add-on" }).click();
      await page.waitForTimeout(500);
      const sent = ctx.sent["admin/addon/upsert"];
      const stored = F.ADDONS_NEW_SERVER[0];
      const expected = stored.plan_overrides.map((o) => ({ plan_uuid: o.plan_uuid, state: o.state, override_price: o.override_price === null ? null : Number(o.override_price) }));
      note("13-addon-form-untouched-save", viewport.name, !!sent, "an untouched form can be saved once everything has loaded");
      note("13-addon-form-untouched-save", viewport.name, !!sent && JSON.stringify(sent.plan_overrides) === JSON.stringify(expected), "and what it sends for the plans is exactly what was loaded");
      note("13-addon-form-untouched-save", viewport.name, !!sent && sent.plan_overrides.some((o) => o.plan_uuid === F.ODD_IDS[2]) && sent.plan_overrides.some((o) => o.plan_uuid === F.ODD_IDS[3]), "with the plan ids that are not GUIDs exactly as the server gave them");
      note("13-addon-form-untouched-save", viewport.name, !!sent && JSON.stringify(sent.grants) === JSON.stringify(stored.grants) && sent.sort_order === 1 && sent.price === 9, "and the grants, the position and the price it was loaded with");
    },
  },
  {
    name: "14-addon-form-plans-still-loading",
    slowPlans: true,
    run: async (page, viewport, ctx) => {
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await rowAction(page, "Fax line", "Edit");
      await seen(page, "On each plan").waitFor();
      await says(page, "14-addon-form-plans-still-loading", viewport, ["The plan list has not loaded yet", "Waiting…"]);
      const disabled = await page.getByRole("button", { name: "Waiting…" }).isDisabled();
      note("14-addon-form-plans-still-loading", viewport.name, disabled, "Save is switched off while the plan list is loading");
      note("14-addon-form-plans-still-loading", viewport.name, !ctx.sent["admin/addon/upsert"], "and nothing was sent");
      await layout(page, "14-addon-form-plans-still-loading", viewport, { drawer: true });
    },
  },
  {
    name: "15-addon-form-bad-json",
    run: async (page, viewport, ctx) => {
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await rowAction(page, "International calling pool", "Edit");
      await seen(page, "Business phone Starter").waitFor();
      await page.getByLabel("Grants (JSON)").fill('{"intl_pool_minutes": "lots"}');
      await page.getByRole("button", { name: "Update add-on" }).click();
      await page.waitForTimeout(300);
      await says(page, "15-addon-form-bad-json", viewport, ['"intl_pool_minutes" must be a number', "to put right before this can be saved"]);
      note("15-addon-form-bad-json", viewport.name, !ctx.sent["admin/addon/upsert"], "malformed grants are not sent, and the form says why");
      await layout(page, "15-addon-form-bad-json", viewport, { drawer: true });
    },
  },
  {
    name: "16-addon-form-new",
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await page.getByRole("button", { name: "Add add-on" }).click();
      await seen(page, "On each plan").waitFor();
      const price = await page.getByLabel("Price, per month ($)").inputValue();
      const unit = await page.getByLabel("Charged").inputValue();
      note("16-addon-form-new", viewport.name, price === "" && unit === "", "a new add-on starts with no price and no unit typed for it");
      await layout(page, "16-addon-form-new", viewport, { drawer: true });
    },
  },
  {
    name: "16b-addon-form-refused-by-the-server",
    extra: { "admin/addon/upsert": () => ({ status: 422, body: { status: false, message: '"plan_overrides[1].plan_uuid" must be a valid GUID', errors: '"plan_overrides[1].plan_uuid" must be a valid GUID' } }) },
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await rowAction(page, "Fax line", "Edit");
      await seen(page, "Business phone Starter").waitFor();
      await page.getByRole("button", { name: "Update add-on" }).click();
      await seen(page, "The server refused the save").waitFor();
      await says(page, "16b-addon-form-refused-by-the-server", viewport, ['"plan_overrides[1].plan_uuid" must be a valid GUID', "that is the setting for Business phone Starter", "Nothing was saved."]);
      note("16b-addon-form-refused-by-the-server", viewport.name, await page.getByRole("button", { name: "Update add-on" }).isVisible(), "the form stays open after a refusal");
      await layout(page, "16b-addon-form-refused-by-the-server", viewport, { drawer: true });
    },
  },
  {
    name: "22-plan-form-addons-in-place",
    run: async (page, viewport, ctx) => {
      const name = "22-plan-form-addons-in-place";
      await openPlans(page);
      await rowAction(page, "Business phone Starter", "Edit");
      await seen(page, "Product and tier").waitFor();
      await page.locator("#plan-addons").scrollIntoViewIfNeeded();
      await seen(page, "Its own price:").waitFor();
      await says(page, name, viewport, ["This plan's add-ons", "at once for the pricing page", "goes on being charged the price on its own row", "Not sold stops further purchases", "$9.00 a number a month", "Own price $", "Set to Add-on, at this plan's own price", "No setting", "Can be bought and does nothing", "Nothing here is changed"]);
      note(name, viewport.name, await page.getByRole("button", { name: "Save add-on settings" }).isDisabled(), "with nothing changed there is nothing to save");
      await layout(page, name, viewport, { drawer: true });
      /* Fax line: from its own price of 8 to Included. AI Copilot: to Not sold. */
      await page.getByRole("radiogroup", { name: "How Business phone Starter sells Fax line" }).getByText("Included", { exact: true }).click();
      await page.getByRole("radiogroup", { name: "How Business phone Starter sells AI Copilot" }).getByText("Not sold", { exact: true }).click();
      await says(page, name, viewport, ["2 add-on settings changed and not saved", "Not saved yet - stored: $8.00", "Save 2 add-on settings"]);
      await shot(page, `${name}-changed`, viewport);
      /* Leaving asks first, and "no" stays. */
      page.leaveAnswer = false;
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.waitForTimeout(200);
      note(name, viewport.name, page.leaveAnswers.length === 1 && /2 add-on settings of this plan are not saved/.test(page.leaveAnswers[0]), "leaving the form with unsaved add-on settings asks first");
      note(name, viewport.name, await page.getByRole("button", { name: "Save 2 add-on settings" }).isVisible(), "and answering no keeps the form open");
      note(name, viewport.name, ctx.upserts.length === 0, "nothing has been sent yet");
      await page.getByRole("button", { name: "Save 2 add-on settings" }).click();
      await seen(page, "2 saved.").waitFor();
      const [fax, copilot] = ctx.upserts;
      const loadedFax = F.ADDONS_NEW_SERVER[0].plan_overrides.map((o) => ({ plan_uuid: o.plan_uuid, state: o.state, override_price: o.override_price === null ? null : Number(o.override_price) }));
      const expectedFax = loadedFax.map((o) => (o.plan_uuid === F.ODD_IDS[2] ? { plan_uuid: o.plan_uuid, state: "INCLUDED", override_price: null } : o));
      note(name, viewport.name, ctx.upserts.length === 2, `one request per changed row (${ctx.upserts.length} sent)`);
      note(name, viewport.name, !!fax && fax.addon_key === "fax" && JSON.stringify(fax.plan_overrides) === JSON.stringify(expectedFax), "the fax request carries every stored setting untouched and this plan's changed - under the plan's id as the server gave it");
      note(name, viewport.name, !!fax && fax.price === 9 && fax.name === "Fax line" && JSON.stringify(fax.grants) === JSON.stringify(F.ADDONS_NEW_SERVER[0].grants), "and the add-on itself as it is stored");
      note(name, viewport.name, !!copilot && copilot.addon_key === "ai-copilot" && copilot.plan_overrides.some((o) => o.plan_uuid === F.ODD_IDS[2] && o.state === "NOT_AVAILABLE") && copilot.plan_overrides.length === 2, "the other add-on gets its own request, with its own stored setting kept");
      await says(page, name, viewport, ["Saved: own price $8.00 → Included", "Saved: no setting ($10.00 a seat a month) → Not sold", "2 saved."]);
      note(name, viewport.name, await page.getByRole("button", { name: "Save add-on settings" }).isDisabled(), "and once saved there is nothing left to save");
      await layout(page, `${name}-saved`, viewport, { drawer: true });
    },
  },
  {
    name: "23-plan-form-addons-refused",
    refuseUpsert: (body) => (body.addon_key === "fax" ? '"plan_overrides[1].plan_uuid" must be a valid GUID' : null),
    run: async (page, viewport, ctx) => {
      const name = "23-plan-form-addons-refused";
      await openPlans(page);
      await rowAction(page, "Business phone Starter", "Edit");
      await seen(page, "Product and tier").waitFor();
      await page.locator("#plan-addons").scrollIntoViewIfNeeded();
      await seen(page, "Its own price:").waitFor();
      await page.getByRole("radiogroup", { name: "How Business phone Starter sells Fax line" }).getByText("Included", { exact: true }).click();
      await page.getByRole("radiogroup", { name: "How Business phone Starter sells AI Copilot" }).getByText("Not sold", { exact: true }).click();
      await page.getByRole("button", { name: "Save 2 add-on settings" }).click();
      await seen(page, "1 saved, 1 refused").waitFor();
      await says(page, name, viewport, ["The server refused this:", '"plan_overrides[1].plan_uuid" must be a valid GUID', "Nothing was saved for it.", "Saved: no setting ($10.00 a seat a month) → Not sold", "1 add-on setting changed and not saved"]);
      note(name, viewport.name, ctx.upserts.length === 2, "the refused row did not stop the other being sent");
      note(name, viewport.name, await page.getByRole("button", { name: "Save 1 add-on setting" }).isVisible(), "the refused row keeps its change, ready to be saved again");
      await layout(page, name, viewport, { drawer: true });
    },
  },
  {
    name: "24-addons-by-plan",
    run: async (page, viewport, ctx) => {
      const name = "24-addons-by-plan";
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await page.getByRole("tab", { name: "Add-ons by plan" }).click();
      await seen(page, "Business phone Starter").waitFor();
      await says(page, name, viewport, ["at once for the pricing page", "goes on being charged the price on its own row", "Not sold stops further purchases", "Included", "Not sold", "No setting", "Set to Add-on, at this plan's own price", "$8.00", "$9.00 a number a month", "Cannot send fax", "On sale", "Not on sale: deactivated", "Not on sale: not sold here", "Can be bought and does nothing", "Deactivated", "Not shown: hidden", "128 companies, 120 active", "Contact centre", "Nothing is changed"]);
      note(name, viewport.name, await page.getByRole("button", { name: "Save changes" }).isDisabled(), "an unchanged grid has nothing to save");
      await layout(page, name, viewport);
      /* The header row and the first column stay put while the grid scrolls. */
      const stuck = await page.evaluate(async () => {
        const table = document.querySelector("main table");
        const box = table.parentElement;
        const corner = table.querySelector("thead th");
        const firstRowHeader = table.querySelector("tbody tr:nth-child(2) th");
        const before = { corner: corner.getBoundingClientRect(), row: firstRowHeader.getBoundingClientRect(), box: box.getBoundingClientRect() };
        box.scrollLeft = 400;
        box.scrollTop = 300;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const after = { corner: corner.getBoundingClientRect(), row: firstRowHeader.getBoundingClientRect() };
        const result = {
          scrolled: box.scrollLeft > 0 && box.scrollTop > 0,
          headerStays: Math.abs(after.corner.top - before.corner.top) < 1,
          firstColumnStays: Math.abs(after.corner.left - before.corner.left) < 1 && Math.abs(after.row.left - before.row.left) < 1,
          boxWithinWindow: before.box.right <= window.innerWidth + 1,
          pageWide: document.documentElement.scrollWidth - window.innerWidth,
        };
        box.scrollLeft = 0;
        box.scrollTop = 0;
        return result;
      });
      note(name, viewport.name, stuck.scrolled, "the grid scrolls inside its own box");
      note(name, viewport.name, stuck.headerStays, "the header row stays in place while it does");
      note(name, viewport.name, stuck.firstColumnStays, "and so does the first column");
      note(name, viewport.name, stuck.boxWithinWindow && stuck.pageWide <= 1, "the box is inside the window and the page does not scroll sideways");
      await shot(page, `${name}-top`, viewport);
      /* Two cells of the same add-on: a plan whose id is not a GUID, and one more. */
      await page.getByRole("radiogroup", { name: "How Business phone Starter sells Fax line" }).getByText("Included", { exact: true }).click();
      await page.getByRole("radiogroup", { name: "How Sell Advanced sells Fax line" }).getByText("Not sold", { exact: true }).click();
      await says(page, name, viewport, ["2 cells changed and not saved", "Not saved - stored: $8.00", "Save 2 changes"]);
      note(name, viewport.name, ctx.upserts.length === 0, "nothing is sent while cells are only changed");
      /* Switching tab with unsaved cells asks first. */
      page.leaveAnswer = false;
      await page.getByRole("tab", { name: "Add-ons", exact: true }).click();
      await page.waitForTimeout(200);
      note(name, viewport.name, page.leaveAnswers.length === 1 && /2 add-on settings are changed and not saved/.test(page.leaveAnswers[0]) && (await page.getByRole("button", { name: "Save 2 changes" }).isVisible()), "leaving the grid with unsaved cells asks first, and no stays");
      await page.getByRole("button", { name: "Save 2 changes" }).click();
      await seen(page, "2 saved.").waitFor();
      const loaded = F.ADDONS_NEW_SERVER[0].plan_overrides.map((o) => ({ plan_uuid: o.plan_uuid, state: o.state, override_price: o.override_price === null ? null : Number(o.override_price) }));
      const first = loaded.map((o) => (o.plan_uuid === F.ODD_IDS[2] ? { plan_uuid: o.plan_uuid, state: "INCLUDED", override_price: null } : o));
      const second = [...first, { plan_uuid: F.uuid(8), state: "NOT_AVAILABLE", override_price: null }];
      note(name, viewport.name, ctx.upserts.length === 2, `one request per changed cell (${ctx.upserts.length} sent)`);
      note(name, viewport.name, JSON.stringify(ctx.upserts[0] && ctx.upserts[0].plan_overrides) === JSON.stringify(first), "the first carries only its own change, the non-GUID plan id as it came, and everything else as stored");
      note(name, viewport.name, JSON.stringify(ctx.upserts[1] && ctx.upserts[1].plan_overrides) === JSON.stringify(second), "the second starts from what the first left, and adds only its own");
      await says(page, name, viewport, ["Saved: own price $8.00 → Included", "2 saved."]);
      note(name, viewport.name, await page.getByRole("button", { name: "Save changes" }).isDisabled(), "and once saved there is nothing left to save");
      await layout(page, `${name}-saved`, viewport);
    },
  },
  {
    name: "25-addons-by-plan-refused-cell",
    refuseUpsert: (body) => {
      const at = body.plan_overrides.findIndex((o) => o.plan_uuid === F.ODD_IDS[2] && o.state === "INCLUDED");
      return at === -1 ? null : `"plan_overrides[${at}].plan_uuid" must be a valid GUID`;
    },
    run: async (page, viewport, ctx) => {
      const name = "25-addons-by-plan-refused-cell";
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await page.getByRole("tab", { name: "Add-ons by plan" }).click();
      await seen(page, "Business phone Starter").waitFor();
      await page.getByRole("radiogroup", { name: "How Business phone Starter sells Fax line" }).getByText("Included", { exact: true }).click();
      await page.getByRole("radiogroup", { name: "How Sell Advanced sells Fax line" }).getByText("Not sold", { exact: true }).click();
      await page.getByRole("button", { name: "Save 2 changes" }).click();
      await seen(page, "1 saved, 1 refused").waitFor();
      await says(page, name, viewport, ["The server refused this:", "must be a valid GUID", "Nothing was saved for it.", "1 cell changed and not saved", "Saved: no setting ($9.00 a number a month) → Not sold"]);
      note(name, viewport.name, ctx.upserts.length === 2 && !ctx.upserts[1].plan_overrides.some((o) => o.plan_uuid === F.ODD_IDS[2] && o.state === "INCLUDED"), "the refused cell did not ride along in the next request, and the other cell was saved");
      note(name, viewport.name, await page.getByRole("button", { name: "Save 1 change", exact: true }).isVisible(), "the refused cell keeps its change");
      await layout(page, name, viewport);
    },
  },
  {
    name: "26-addons-by-plan-filters-and-loading",
    slowPlans: true,
    run: async (page, viewport, ctx) => {
      const name = "26-addons-by-plan-filters-and-loading";
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await page.getByRole("tab", { name: "Add-ons by plan" }).click();
      await seen(page, "Loading every plan, every add-on and their settings").waitFor();
      note(name, viewport.name, (await page.getByRole("radiogroup").count()) === 0 && (await page.getByRole("button", { name: /^Save/ }).count()) === 0, "while the plans are loading there is nothing to change and nothing to save");
      note(name, viewport.name, ctx.upserts.length === 0, "and nothing was sent");
      await layout(page, name, viewport);
    },
  },
  {
    name: "27-addons-by-plan-filters",
    run: async (page, viewport) => {
      const name = "27-addons-by-plan-filters";
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await page.getByRole("tab", { name: "Add-ons by plan" }).click();
      await seen(page, "Business phone Starter").waitFor();
      await page.getByLabel("Active plans only").check();
      await doesNotSay(page, name, viewport, ["Business phone Legacy 2024"]);
      await page.getByLabel("Plans with companies only").check();
      await doesNotSay(page, name, viewport, ["Business phone Basic", "Sell Advanced"]);
      await says(page, name, viewport, ["Business phone Starter", "Sell Essentials"]);
      await page.getByLabel("Product line").selectOption("SELL");
      await doesNotSay(page, name, viewport, ["Business phone Starter"]);
      await says(page, name, viewport, ["Sell Essentials", "1 of 14 plans"]);
      await layout(page, name, viewport);
    },
  },
  {
    name: "28-addons-by-plan-old-server",
    server: "old",
    run: async (page, viewport) => {
      const name = "28-addons-by-plan-old-server";
      await page.goto("http://127.0.0.1:4173/add-ons");
      await seen(page, "Fax line").waitFor();
      await page.getByRole("tab", { name: "Add-ons by plan" }).click();
      await seen(page, "Business phone Starter").waitFor();
      await says(page, name, viewport, ["Plans with companies only (not known on this server)", "No setting", "Included"]);
      await doesNotSay(page, name, viewport, ["Can be bought and does nothing", "companies,"]);
      note(name, viewport.name, await page.getByLabel(/Plans with companies only/).isDisabled(), "the companies filter is off where the server does not count them");
      await layout(page, name, viewport);
    },
  },
  {
    name: "17-company-plan-change",
    run: async (page, viewport, ctx) => {
      await openManagePlan(page);
      await says(page, "17-company-plan-change", viewport, ["Current plan", "Show deactivated plans (1)", "Billing cycle", "Monthly"]);
      await doesNotSay(page, "17-company-plan-change", viewport, ["Business phone Legacy 2024"]);
      await page.getByRole("radio", { name: /Business phone Professional/ }).check();
      await says(page, "17-company-plan-change", viewport, ["What this change does", "At once", "Nothing is charged and nothing is refunded", "From its next renewal on 2026-11-02", "$25.00 a seat for a month, for 5 seats", "They stay held, at the price each was bought at", "Kept.", "Reason"]);
      await layout(page, "17-company-plan-change", viewport, { drawer: true });
      await shot(page, "17-company-plan-change-chosen", viewport);
      await page.getByPlaceholder("Reason for this change").fill("moved at the customer's request");
      await page.getByRole("button", { name: "Change plan" }).click();
      await page.getByRole("button", { name: "Change plan" }).first().click();
      await page.waitForTimeout(400);
      const sent = ctx.sent["admin/company-ops/plan"];
      note("17-company-plan-change", viewport.name, !!sent && sent.plan_uuid === F.ODD_IDS[3] && sent.licenses === 5 && sent.reason === "moved at the customer's request", "the change is sent with the plan's id exactly as the server gave it (not a GUID), the seats and the reason");
      await openManagePlan(page);
      await page.getByLabel(/Show deactivated plans/).check();
      await page.getByRole("radio", { name: /Business phone Legacy 2024/ }).check();
      await says(page, "17-company-plan-change", viewport, ["This plan is deactivated", "That plan is not active."]);
      const blocked = await page.getByRole("button", { name: "Change plan" }).isDisabled();
      note("17-company-plan-change", viewport.name, blocked, "a deactivated plan can be chosen only after asking for it, and cannot be saved");
    },
  },
  {
    name: "17b-company-plan-change-refused",
    extra: { "admin/company-ops/plan": () => ({ status: 422, body: { success: false, message: '"plan_uuid" must be a valid GUID' } }) },
    run: async (page, viewport) => {
      await openManagePlan(page);
      await page.getByRole("radio", { name: /Business phone Professional/ }).check();
      await page.getByPlaceholder("Reason for this change").fill("moved at the customer's request");
      await page.getByRole("button", { name: "Change plan" }).click();
      await page.getByRole("button", { name: "Change plan" }).first().click();
      await seen(page, "The server refused this change:").waitFor();
      await says(page, "17b-company-plan-change-refused", viewport, ['"plan_uuid" must be a valid GUID', "Nothing was changed."]);
      const reason = await page.getByPlaceholder("Reason for this change").inputValue();
      note("17b-company-plan-change-refused", viewport.name, reason === "moved at the customer's request", "the form stays open with the reason as it was typed");
      note("17b-company-plan-change-refused", viewport.name, await page.getByRole("radio", { name: /Business phone Professional/ }).isChecked(), "and the plan still chosen");
      await layout(page, "17b-company-plan-change-refused", viewport, { drawer: true });
    },
  },
  {
    name: "18-company-plan-change-old-server",
    server: "old",
    run: async (page, viewport) => {
      await openManagePlan(page);
      await page.getByRole("radio", { name: /Sell Essentials/ }).check();
      await says(page, "18-company-plan-change-old-server", viewport, ["This moves the company from the Business phone line to the Sell line.", "back on by that add-on's next renewal at the latest", "worked out here"]);
      await doesNotSay(page, "18-company-plan-change-old-server", viewport, ["Kept."]);
      await layout(page, "18-company-plan-change-old-server", viewport, { drawer: true });
    },
  },
  {
    name: "19-plan-change-plans-refused",
    extra: { "admin/plan/list": () => ({ status: 403, body: { success: false, message: "Forbidden" } }) },
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/companies");
      await seen(page, "Northwind Traders Ltd").waitFor();
      await page.getByRole("button", { name: "Manage", exact: true }).first().click();
      await page.getByRole("button", { name: "Plan", exact: true }).click();
      await seen(page, "You do not have access to plans.").waitFor();
      note("19-plan-change-plans-refused", viewport.name, await page.getByRole("button", { name: "Change plan" }).isDisabled(), "with the plan list refused, no plan change can be sent");
      await layout(page, "19-plan-change-plans-refused", viewport, { drawer: true });
    },
  },
  {
    name: "21-bulk-plan-change",
    run: async (page, viewport) => {
      await page.goto("http://127.0.0.1:4173/companies");
      await seen(page, "Northwind Traders Ltd").waitFor();
      const boxes = page.locator('tbody input[type="checkbox"]');
      if ((await boxes.count()) < 2) {
        note("21-bulk-plan-change", viewport.name, true, "(the companies list draws no row checkboxes - the bulk drawer was not drawn)");
        return;
      }
      await boxes.nth(0).check();
      await boxes.nth(1).check();
      await page.getByRole("button", { name: /Manage selected/ }).click();
      await page.getByRole("button", { name: "Plan", exact: true }).click();
      await seen(page, "Business phone Professional").waitFor();
      await page.getByRole("radio", { name: /Business phone Professional/ }).check();
      await says(page, "21-bulk-plan-change", viewport, ["At once, one company after another", "its own billing cycle and seats"]);
      await layout(page, "21-bulk-plan-change", viewport, { drawer: true });
    },
  },
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise((resolve) => server.listen(4173, "127.0.0.1", resolve));
  const browser = await chromium.launch();
  const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
  for (const scenario of SCENARIOS) {
    if (only && !only.some((prefix) => scenario.name.startsWith(prefix))) continue;
    for (const viewport of VIEWPORTS) {
      const ctx = { sent: {} };
      /* The stand-in server keeps what it is sent, as the real one does:
         an upsert replaces that add-on's per-plan settings, and the next
         list answers with them. */
      const kind = serverKinds[scenario.server || "new"];
      ctx.addons = JSON.parse(JSON.stringify(kind.addons));
      ctx.upserts = [];
      const extra = {
        "admin/addon/list": () => F.page(ctx.addons),
        "admin/addon/upsert": (request) => {
          const body = request.postDataJSON();
          ctx.sent["admin/addon/upsert"] = body;
          ctx.upserts.push(body);
          const refusal = scenario.refuseUpsert ? scenario.refuseUpsert(body) : null;
          if (refusal) return { status: 422, body: { status: false, message: refusal, errors: refusal } };
          const stored = ctx.addons.find((addon) => addon.uuid === body.uuid);
          if (stored) stored.plan_overrides = body.plan_overrides.map((o, i) => ({ uuid: `saved-${i}`, plan_uuid: o.plan_uuid, state: o.state, override_price: o.override_price === null ? null : o.override_price.toFixed(4) }));
          return { success: true, data: { message: "Add-on updated successfully" } };
        },
        /* The status change is a PUT with everything in its address. */
        __status: (pathname) => {
          ctx.sent["plan-status"] = pathname;
          return { success: true, data: { message: "Plan deactivated successfully" } };
        },
        "admin/company-ops/plan": (request) => {
          ctx.sent["admin/company-ops/plan"] = request.postDataJSON();
          return { success: true, message: "Plan changed.", data: { company: { ...F.COMPANIES[0], plan_uuid: request.postDataJSON().plan_uuid } } };
        },
        ...(scenario.extra || {}),
        ...(scenario.slowPlans
          ? {
              "admin/plan/list": async () => {
                await new Promise((resolve) => setTimeout(resolve, 20000));
                return F.page(F.PLANS_NEW_SERVER);
              },
            }
          : {}),
      };
      const { context, page, problems } = await open(browser, viewport, server, routeFor(scenario.server || "new", extra));
      try {
        await scenario.run(page, viewport, ctx);
        await shot(page, scenario.name, viewport);
      } catch (error) {
        note(scenario.name, viewport.name, false, `did not get through: ${String(error.message).split("\n")[0]}`);
        await shot(page, `${scenario.name}-FAILED`, viewport).catch(() => {});
      }
      /* A scenario that has the stand-in server refuse something expects the
         browser to say so in its console. */
      const real = problems.filter((problem) => !((scenario.extra || scenario.refuseUpsert) && /status of (403|422|500)|Request failed/.test(problem)));
      note(scenario.name, viewport.name, real.length === 0, real.length ? `browser errors: ${real.slice(0, 3).join(" || ")}` : "no browser errors");
      await context.close();
    }
  }
  await browser.close();
  server.close();
  const failed = results.filter((result) => !result.ok);
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(results, null, 2));
  console.log(`\n${results.length - failed.length} checks passed, ${failed.length} failed. Screenshots in ${OUT}`);
  process.exit(failed.length ? 1 : 0);
})();
