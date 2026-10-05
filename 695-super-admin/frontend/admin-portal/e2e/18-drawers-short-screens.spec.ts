import fs from "node:fs";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { COMPANIES } from "./support/api-mock";
import { REAL_SHAPED_MEMBERS, REAL_SHAPED_NAME, REAL_SHAPED_UUID, realShapedCompany } from "./support/company-mock";
import { settle, SHOTS_DIR } from "./support/layout";
import { drawer, expect, test, type Office } from "./support/session";

/*
 * The drawers on SHORT screens.
 *
 * The browser tests held every drawer at every width, at the height that
 * width usually comes with - and never at a short one. A 1366x768 laptop with
 * the browser's own bars leaves about 615px of window, and there the Manage
 * drawer's tall fixed top left its tab about 150px: "Set status" scrolled
 * away, the reason and Apply below the fold. That passed review.
 *
 * Held here, at seven windows from a short laptop to a phone, for the Manage
 * drawer (every tab, two companies: one with everything filled in, and one
 * shaped like a real sign-up that was never finished - no plan status,
 * payment not verified, a long name and a long e-mail), Manage selected,
 * Add company and Assign number:
 *
 *   - the tab's action and the inputs it needs are wholly in the window,
 *     not cut off by a scroll box and not covered, WITHOUT SCROLLING anything;
 *     a switched-off action says why, next to it;
 *   - the tabs, the company's name and status, and Close are in sight;
 *   - exactly one element in the drawer scrolls up and down;
 *   - nothing scrolls sideways;
 *   - the close button is inside the panel;
 *   - scrolled to the end, the tabs, the name and the action are still there.
 *
 * And a status that is none of the four is said in words, never a dash.
 *
 * Pictures of each, at 1366x625 and 390x664, go to <E2E_SHOTS>/18-drawers-short-screens.
 * E2E_SHOT_TAG=before (with E2E_DIST at an old build) takes the same pictures
 * of the old drawers and checks nothing.
 */

type Size = { width: number; height: number };

const SIZES: Size[] = [
  { width: 1366, height: 625 },
  { width: 1280, height: 600 },
  { width: 1440, height: 720 },
  { width: 1536, height: 730 },
  { width: 1920, height: 940 },
  { width: 768, height: 900 },
  { width: 390, height: 664 },
];
/* E2E_SHOTS_ALL=1 takes the pictures at every size. */
const PICTURED = (size: Size) => !!process.env.E2E_SHOTS_ALL || (size.width === 1366 && size.height === 625) || (size.width === 390 && size.height === 664);

const SHOT_TAG = process.env.E2E_SHOT_TAG || "after";
const SHOTS = path.join(SHOTS_DIR, "18-drawers-short-screens");
const OPENED_AT = { width: 1280, height: 800 };

const WORLD = {
  companies: [...COMPANIES, realShapedCompany()],
  members: { [REAL_SHAPED_UUID]: REAL_SHAPED_MEMBERS },
};

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

const picture = async (page: Page, size: Size, name: string) => {
  if (!PICTURED(size)) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-${slug(name)}-${size.width}x${size.height}.png`) });
};

/* ---- opening each drawer (at a laptop size, then the window is resized) ---------------- */

const companyRow = (page: Page, name: string) => page.getByRole("main").locator("tbody tr").filter({ hasText: name }).first();

const openManage = async (page: Page, office: Office, name: string, world = WORLD) => {
  await page.setViewportSize(OPENED_AT);
  await office.open("/companies", world);
  await companyRow(page, name).getByRole("button", { name: "Manage" }).click();
  await expect(drawer(page).getByRole("heading", { name })).toBeVisible();
  return drawer(page);
};

const openBulk = async (page: Page, office: Office) => {
  await page.setViewportSize(OPENED_AT);
  await office.open("/companies", WORLD);
  await page.getByRole("checkbox", { name: `Select ${REAL_SHAPED_NAME}` }).check();
  await page.getByRole("checkbox", { name: "Select Acme Dental Group" }).check();
  await page.getByRole("button", { name: "Manage selected" }).click();
  await expect(drawer(page).getByText("2 companies selected")).toBeVisible();
  return drawer(page);
};

const openAddCompany = async (page: Page, office: Office) => {
  await page.setViewportSize(OPENED_AT);
  await office.open("/companies", WORLD);
  await page.getByRole("button", { name: "Add company" }).click();
  await expect(drawer(page).getByPlaceholder("Enter first name")).toBeAttached();
  return drawer(page);
};

/*
 * Assign number has no way in from the screen today: its entry in the row's
 * Actions menu is commented out on the Companies list (components/Company/
 * index.tsx), which still mounts the dialog. So it is opened the way that
 * entry would open it - the list's own setter for the dialog, the
 * `setDialogData` prop React holds for it - with the company the row would
 * give. Nothing else is touched.
 */
const openAssignNumber = async (page: Page, office: Office) => {
  await page.setViewportSize(OPENED_AT);
  await office.open("/companies", WORLD);
  await expect(companyRow(page, "Acme Dental Group")).toBeVisible();
  const opened = await page.evaluate(
    ({ uuid, name }) => {
      type Fiber = { child: Fiber | null; sibling: Fiber | null; memoizedProps: Record<string, unknown> | null };
      for (const section of Array.from(document.querySelectorAll("main section"))) {
        const key = Object.keys(section).find((name) => name.startsWith("__reactFiber$"));
        if (!key) continue;
        const dialogs: Fiber[] = [];
        for (let fiber = (section as unknown as Record<string, Fiber>)[key].child; fiber; fiber = fiber.sibling) {
          if (fiber.memoizedProps && "dahsboardDialogData" in fiber.memoizedProps && typeof fiber.memoizedProps.setDialogData === "function") dialogs.push(fiber);
        }
        /* The list mounts the "Log in to dashboard" dialog first and Assign number after it. */
        const assign = dialogs[dialogs.length - 1];
        if (assign) {
          (assign.memoizedProps!.setDialogData as (value: unknown) => void)({ dialogModal: true, dialogDataDetails: { uuid, name } });
          return true;
        }
      }
      return false;
    },
    { uuid: COMPANIES[0].uuid as string, name: "Acme Dental Group" },
  );
  expect(opened, "the Companies list mounts the Assign number dialog").toBe(true);
  const dialog = page.locator(".fixed.inset-0").filter({ has: page.getByPlaceholder("Enter DID Name") }).last();
  await expect(dialog.getByPlaceholder("Enter DID Name")).toBeVisible();
  return dialog;
};

const resize = async (page: Page, size: Size) => {
  await page.setViewportSize(size);
  await settle(page, 250);
};

/* ---- what is measured ------------------------------------------------------------- */

/** "" when the element is wholly in the window, not cut off by a box around it and not covered at its centre; otherwise why not. */
const sightOf = (locator: Locator) =>
  locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const where = `(${Math.round(r.left)},${Math.round(r.top)})-(${Math.round(r.right)},${Math.round(r.bottom)}) in ${window.innerWidth}x${window.innerHeight}`;
    if (r.width < 1 || r.height < 1) return "has no size";
    if (r.top < -0.5 || r.left < -0.5 || r.bottom > window.innerHeight + 0.5 || r.right > window.innerWidth + 0.5) return `is not wholly in the window ${where}`;
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const box = node.getBoundingClientRect();
      if (r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5 || r.left < box.left - 0.5 || r.right > box.right + 0.5) return `is cut off by the box it scrolls in ${where}`;
    }
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    if (top && top !== el && !el.contains(top) && !top.contains(el)) return `is covered at its centre by <${top.tagName.toLowerCase()}> "${(top.textContent || "").trim().slice(0, 30)}" ${where}`;
    return "";
  });

const expectInSight = async (things: Record<string, Locator>, where: string) => {
  const problems: Record<string, string> = {};
  for (const [name, locator] of Object.entries(things)) {
    const count = await locator.count();
    if (count === 0) {
      problems[name] = "is not there";
      continue;
    }
    const why = await sightOf(locator.first());
    if (why) problems[name] = why;
  }
  expect(problems, `${where}: not in sight without scrolling`).toEqual({});
};

/*
 * vertical   every box in the panel that is made to scroll up and down (overflow-y auto or scroll)
 * scrolling  those of them that hold more than they show - the ones that do scroll
 */
type Frame = { vertical: string[]; scrolling: string[]; scrolled: string[]; sideways: string[]; closeInside: boolean | null };

/** The panel's scroll boxes, anything already scrolled, anything wider than the window, and where Close is. */
const frameOf = (page: Page, panelSelector: string) =>
  page.evaluate((selector): Frame => {
    const panels = Array.from(document.querySelectorAll(selector));
    const panel = panels[panels.length - 1] as HTMLElement | undefined;
    if (!panel) return { vertical: ["no panel"], scrolling: [], scrolled: [], sideways: [], closeInside: null };
    const name = (el: Element) => `${el.tagName.toLowerCase()}${el.getAttribute("data-testid") ? `[${el.getAttribute("data-testid")}]` : ""}.${(el.getAttribute("class") || "").split(/\s+/).slice(0, 3).join(".")}`;
    const vertical: string[] = [];
    const scrolling: string[] = [];
    const scrolled: string[] = [];
    const sideways: string[] = [];
    for (const el of [panel, ...Array.from(panel.querySelectorAll("*"))]) {
      const style = getComputedStyle(el);
      if (style.display === "none") continue;
      if (style.overflowY === "auto" || style.overflowY === "scroll") {
        vertical.push(name(el));
        if (el.scrollHeight > el.clientHeight + 1) scrolling.push(name(el));
      }
      if (el.scrollTop > 0) scrolled.push(`${name(el)} scrollTop ${el.scrollTop}`);
      if ((style.overflowX === "auto" || style.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1 && el.getAttribute("data-testid") !== "drawer-tabs") sideways.push(`${name(el)} is ${el.scrollWidth - el.clientWidth}px too wide`);
    }
    if (document.documentElement.scrollWidth > window.innerWidth) sideways.push(`the page is ${document.documentElement.scrollWidth - window.innerWidth}px too wide`);
    const edge = panel.getBoundingClientRect();
    if (edge.right > window.innerWidth + 1 || edge.left < -1) sideways.push("the panel runs past the window");
    const close = panel.querySelector(":scope > button[aria-label='Close']");
    let closeInside: boolean | null = null;
    if (close) {
      const r = close.getBoundingClientRect();
      closeInside = r.left >= edge.left - 0.5 && r.right <= edge.right + 0.5 && r.top >= edge.top - 0.5 && r.bottom <= Math.min(edge.bottom, window.innerHeight) + 0.5 && r.right <= window.innerWidth;
    }
    return { vertical, scrolling, scrolled, sideways, closeInside };
  }, panelSelector);

const OPEN_PANEL = "#drawer-example.translate-x-0";

/* One scroll area: the drawer's own is made to scroll, and nothing else in the
   panel scrolls up and down - no box scrolling inside it. (Below 640px the
   side drawer's content box is a scroll box too, for older forms with none of
   their own; a form that fills it leaves it nothing to scroll.) */
const expectOneScrollArea = async (page: Page, where: string, panel = OPEN_PANEL, which = "drawer-scroll") => {
  const frame = await frameOf(page, panel);
  expect(frame.vertical.filter((box) => box.includes(`[${which}]`)), `${where}: the drawer's own scroll area`).toHaveLength(1);
  expect(frame.scrolling.filter((box) => !box.includes(`[${which}]`)), `${where}: anything else that scrolls up and down`).toEqual([]);
  expect(frame.scrolled, `${where}: nothing has been scrolled`).toEqual([]);
  expect(frame.sideways, `${where}: nothing scrolls sideways`).toEqual([]);
  return frame;
};

const expectClose = async (page: Page, where: string) => {
  const frame = await frameOf(page, OPEN_PANEL);
  expect(frame.closeInside, `${where}: Close is inside the panel`).toBe(true);
  await expect(page.locator(OPEN_PANEL).last().locator(":scope > button[aria-label='Close']")).toBeVisible();
};

/* Scroll the drawer's one scroll area to its end and back: what must stay, stays. */
const scrolledToTheEnd = async (scroller: Locator, keep: Record<string, Locator>, where: string) => {
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await settle(scroller.page(), 60);
  await expectInSight(keep, `${where}, scrolled to the end`);
  await scroller.evaluate((el) => {
    el.scrollTop = 0;
  });
  await settle(scroller.page(), 60);
};

/* ---- the Manage drawer -------------------------------------------------------------- */

const actionBar = (d: Locator) => d.getByTestId("action-bar");
const actionButton = (d: Locator) => actionBar(d).getByRole("button").last();

/** Each tab: what to do first, and the inputs its action needs. */
const MANAGE_TABS: { tab: string; prepare?: (d: Locator) => Promise<void>; inputs: (d: Locator) => Record<string, Locator> }[] = [
  {
    tab: "Status",
    prepare: async (d) => {
      await d.getByTestId("drawer-tab-body").getByRole("button", { name: "Suspend", exact: true }).click();
    },
    inputs: (d) => {
      const body = d.getByTestId("drawer-tab-body");
      return {
        Activate: body.getByRole("button", { name: "Activate", exact: true }),
        Suspend: body.getByRole("button", { name: "Suspend", exact: true }),
        Deactivate: body.getByRole("button", { name: "Deactivate", exact: true }),
      };
    },
  },
  {
    tab: "Plan",
    inputs: (d) => ({
      Seats: d.locator('input[inputmode="decimal"]').first(),
      "Find a plan": d.getByPlaceholder("Find a plan"),
      "the first plan": d.getByRole("radiogroup").getByRole("radio").first(),
    }),
  },
  {
    tab: "Validity",
    inputs: (d) => {
      const body = d.getByTestId("drawer-tab-body");
      return {
        "+7 days": body.getByRole("button", { name: "+7 days" }),
        "+365 days": body.getByRole("button", { name: "+365 days" }),
        "-30 days": body.getByRole("button", { name: "-30 days" }),
        "end date": body.locator('input[type="date"]'),
      };
    },
  },
  {
    tab: "Funds",
    inputs: (d) => {
      const body = d.getByTestId("drawer-tab-body");
      return {
        "Add funds": body.getByRole("button", { name: "Add funds", exact: true }),
        "Deduct funds": body.getByRole("button", { name: "Deduct funds", exact: true }),
        Amount: body.getByPlaceholder("0.00"),
        Reference: body.getByPlaceholder("Invoice or transfer ID"),
      };
    },
  },
  { tab: "History", inputs: () => ({}) },
];

const COMPANIES_HELD = ["Acme Dental Group", REAL_SHAPED_NAME];

test.describe("Short screens - Manage company", () => {
  test.skip(SHOT_TAG === "before", "Pictures of an old build only (E2E_SHOT_TAG=before).");
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const company of COMPANIES_HELD) {
    for (const size of SIZES) {
      test(`${company === REAL_SHAPED_NAME ? "a real-shaped sign-up" : company} at ${size.width}x${size.height}: every tab's action and its inputs in sight without scrolling`, async ({ page, office }) => {
        const d = await openManage(page, office, company);
        await resize(page, size);
        const heading = d.getByTestId("company-heading");
        for (const { tab, prepare, inputs } of MANAGE_TABS) {
          const where = `${company} at ${size.width}x${size.height}, ${tab}`;
          await d.getByTestId("drawer-tabs").getByRole("button", { name: tab, exact: true }).click();
          if (prepare) await prepare(d);
          await settle(page, 80);
          await expectOneScrollArea(page, where);
          await expectClose(page, where);
          const always = {
            "the company's name": heading.getByRole("heading"),
            "its status": d.getByTestId("company-status"),
            "the tabs": d.getByTestId("drawer-tabs"),
            [`the ${tab} tab`]: d.getByTestId("drawer-tabs").getByRole("button", { name: tab, exact: true }),
          };
          const action: Record<string, Locator> =
            tab === "History"
              ? {}
              : {
                  "the reason": d.getByPlaceholder("Reason for this change"),
                  "the action": actionButton(d),
                };
          await picture(page, size, `manage-${company === REAL_SHAPED_NAME ? "real-shaped" : slug(company)}-${tab}`);
          await expectInSight({ ...always, ...inputs(d), ...action }, where);
          if (tab !== "History") {
            /* Off until there is a reason (and, on most tabs, a choice): it says why, beside it. */
            await expect(actionButton(d)).toBeDisabled();
            const why = d.getByTestId("action-why");
            await expectInSight({ "why the action is off": why }, where);
            await expect(actionButton(d)).toHaveAttribute("aria-describedby", (await why.getAttribute("id")) as string);
          } else {
            await expect(actionBar(d)).toHaveCount(0);
          }
          await scrolledToTheEnd(d.getByTestId("drawer-scroll"), { ...always, ...action }, where);
        }
        /* Inputs and buttons at their own size: no 20px-high box on a phone. */
        await d.getByTestId("drawer-tabs").getByRole("button", { name: "Funds", exact: true }).click();
        for (const [name, locator] of Object.entries({ reason: d.getByPlaceholder("Reason for this change"), amount: d.getByPlaceholder("0.00"), action: actionButton(d) })) {
          const box = await locator.boundingBox();
          expect(box?.height ?? 0, `${company} at ${size.width}: the ${name} is ${box?.height}px high`).toBeGreaterThanOrEqual(34);
        }
        expect(office.api.unmocked).toEqual([]);
      });
    }
  }

  test("a status that is none of the four is said in words, never a dash", async ({ page, office }) => {
    const d = await openManage(page, office, REAL_SHAPED_NAME);
    const pill = d.getByTestId("company-status");
    /* E-mail verified, payment not: not the server's "registration pending" - and no status stored. */
    await expect(pill).toHaveText("No status");
    await expect(pill.locator("[title]").first()).toHaveAttribute("title", /^No status: the server sent no status/);
    await expect(d.getByTestId("company-heading")).not.toContainText("—");

    /* E-mail, payment and the free number all still to do: the server's own rule. */
    const pending = { companies: [...COMPANIES, realShapedCompany({ email_verified: false })], members: WORLD.members };
    const again = await openManage(page, office, REAL_SHAPED_NAME, pending);
    await expect(again.getByTestId("company-status")).toHaveText("Registration pending");

    /* An expired plan says how long ago it ended. */
    const dune = await openManage(page, office, "Dune Outbound");
    await expect(dune.getByTestId("company-status")).toHaveText("Expired · 4 days overdue");
  });

  test("the details: folded on a short screen, shown on a tall one, and the choice is kept for the session", async ({ page, office }) => {
    await page.setViewportSize({ width: 1366, height: 625 });
    await office.open("/companies", WORLD);
    await companyRow(page, "Acme Dental Group").getByRole("button", { name: "Manage" }).click();
    let d = drawer(page);
    const toggle = d.getByTestId("identity-details-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(d.getByRole("link", { name: "Open company" })).toBeHidden();
    /* The owner and the plan line are there, folded or not. */
    await expect(d.getByTestId("identity-owner-email")).toBeVisible();
    await expect(d.locator("dl").first()).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(d.getByRole("link", { name: "Open company" })).toBeVisible();
    /* Closed and opened again, on the same short screen: still shown. */
    await page.locator(`${OPEN_PANEL} > button[aria-label='Close']`).click();
    await expect(page.locator(OPEN_PANEL)).toHaveCount(0);
    await companyRow(page, "Bolt Logistics").getByRole("button", { name: "Manage" }).click();
    d = drawer(page);
    await expect(d.getByTestId("identity-details-toggle")).toHaveAttribute("aria-expanded", "true");
    await d.getByTestId("identity-details-toggle").click();
    await page.setViewportSize({ width: 1920, height: 1080 });
    await settle(page, 120);
    /* Folded by choice: a taller window does not undo it. */
    await expect(d.getByTestId("identity-details-toggle")).toHaveAttribute("aria-expanded", "false");
  });

  test("Close is a named button in the panel's top-right corner, and the keyboard works it", async ({ page, office }) => {
    await openManage(page, office, "Acme Dental Group");
    await resize(page, { width: 390, height: 664 });
    const close = page.locator(OPEN_PANEL).last().getByRole("button", { name: "Close", exact: true });
    await expect(close).toBeVisible();
    const [box, panel] = await Promise.all([close.boundingBox(), page.locator(OPEN_PANEL).last().boundingBox()]);
    /* Inside the panel, at its top-right - not hanging off its left edge. */
    expect(box!.x).toBeGreaterThanOrEqual(panel!.x);
    expect(box!.x + box!.width).toBeLessThanOrEqual(panel!.x + panel!.width);
    expect(box!.x).toBeGreaterThan(panel!.x + panel!.width / 2);
    expect(box!.y).toBeLessThan(panel!.y + 56);
    /* Nothing entered: Enter on it closes the drawer, as a click does. */
    await close.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(OPEN_PANEL)).toHaveCount(0);
    /* A closed drawer is hidden too: its Close is not left to be found by Tab or a screen reader. */
    await expect(page.getByRole("button", { name: "Close", exact: true })).toHaveCount(0);
  });

  test("with storage blocked the details still fold and unfold", async ({ page, office }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "sessionStorage", {
        get() {
          throw new DOMException("blocked", "SecurityError");
        },
      });
    });
    const d = await openManage(page, office, "Acme Dental Group");
    const toggle = d.getByTestId("identity-details-toggle");
    const was = await toggle.getAttribute("aria-expanded");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", was === "true" ? "false" : "true");
  });
});

/* ---- Close, at every width a back office is opened at ------------------------------------ */

/* Held here since the Companies list's own spec stopped holding the drawers
   (17-companies at fbf0b4e6): the close button of every Manage drawer is inside
   the panel, in the window, the top element where it is pressed, 36px, and
   closes the drawer - opened from the table, or from a card below 1024px. */
const CLOSE_WIDTHS: Size[] = [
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
];

test.describe("Drawers - Close is inside the panel at every width", () => {
  test.skip(SHOT_TAG === "before", "Pictures of an old build only (E2E_SHOT_TAG=before).");
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const size of CLOSE_WIDTHS) {
    test(`at ${size.width}x${size.height}: Close is inside the panel, in reach, and closes it`, async ({ page, office }) => {
      await page.setViewportSize(size);
      await office.open("/companies");
      const entries = page.getByRole("main").locator("tbody tr:visible, ul[aria-label='Companies'] > li:visible");
      await entries.filter({ hasText: "Acme Dental Group" }).getByRole("button", { name: "Manage" }).click();
      const panel = drawer(page);
      await expect(panel.getByRole("heading", { name: "Acme Dental Group" })).toBeVisible();
      await settle(page, 350);
      const close = panel.getByRole("button", { name: "Close", exact: true });
      const at = await close.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const p = (el.closest("#drawer-example") as HTMLElement).getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          inside: r.left >= p.left && r.right <= p.right && r.top >= p.top,
          inWindow: r.left >= 0 && r.right <= window.innerWidth && r.top >= 0,
          onTop: top === el || el.contains(top),
          size: Math.round(r.width),
        };
      });
      expect(at).toEqual({ inside: true, inWindow: true, onTop: true, size: 36 });
      await close.click();
      await expect(page.locator(OPEN_PANEL)).toHaveCount(0);
    });
  }
});

/* ---- Manage selected ----------------------------------------------------------------- */

const BULK_TABS: { tab: string; inputs: (d: Locator) => Record<string, Locator> }[] = [
  {
    tab: "Status",
    inputs: (d) => {
      const body = d.getByTestId("drawer-tab-body");
      return {
        Activate: body.getByRole("button", { name: "Activate", exact: true }),
        Suspend: body.getByRole("button", { name: "Suspend", exact: true }),
        Deactivate: body.getByRole("button", { name: "Deactivate", exact: true }),
      };
    },
  },
  {
    tab: "Plan",
    inputs: (d) => ({
      "Keep each company's seats": d.getByRole("button", { name: "Keep each company's seats" }),
      "Set for all": d.getByRole("button", { name: "Set for all" }),
      "Find a plan": d.getByPlaceholder("Find a plan"),
      "the first plan": d.getByRole("radiogroup").getByRole("radio").first(),
    }),
  },
  {
    tab: "Validity",
    inputs: (d) => {
      const body = d.getByTestId("drawer-tab-body");
      return { "+7 days": body.getByRole("button", { name: "+7 days" }), "-30 days": body.getByRole("button", { name: "-30 days" }), "end date": body.locator('input[type="date"]') };
    },
  },
  {
    tab: "Funds",
    inputs: (d) => {
      const body = d.getByTestId("drawer-tab-body");
      return {
        "Add funds": body.getByRole("button", { name: "Add funds", exact: true }),
        "Deduct funds": body.getByRole("button", { name: "Deduct funds", exact: true }),
        Amount: body.getByPlaceholder("0.00"),
        Reference: body.getByPlaceholder("Invoice or transfer ID"),
      };
    },
  },
];

test.describe("Short screens - Manage selected, Add company, Assign number", () => {
  test.skip(SHOT_TAG === "before", "Pictures of an old build only (E2E_SHOT_TAG=before).");
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const size of SIZES) {
    test(`Manage selected at ${size.width}x${size.height}: every tab's action and its inputs in sight`, async ({ page, office }) => {
      const d = await openBulk(page, office);
      await resize(page, size);
      for (const { tab, inputs } of BULK_TABS) {
        const where = `Manage selected at ${size.width}x${size.height}, ${tab}`;
        await d.getByTestId("drawer-tabs").getByRole("button", { name: tab, exact: true }).click();
        await settle(page, 80);
        await expectOneScrollArea(page, where);
        await expectClose(page, where);
        const always = { "how many are selected": d.getByText("2 companies selected"), "the tabs": d.getByTestId("drawer-tabs") };
        const action = { "the reason": d.getByPlaceholder("Reason for this change"), "the action": actionButton(d) };
        await picture(page, size, `bulk-${tab}`);
        await expectInSight({ ...always, ...inputs(d), ...action, "why the action is off": d.getByTestId("action-why") }, where);
        await expect(actionButton(d)).toBeDisabled();
        await scrolledToTheEnd(d.getByTestId("drawer-scroll"), { ...always, ...action }, where);
      }
      /* The status line of a company with none says so in words. */
      await d.getByTestId("drawer-tabs").getByRole("button", { name: "Status", exact: true }).click();
      await expect(d.getByRole("listitem").filter({ hasText: REAL_SHAPED_NAME })).toContainText("No status ·");
    });

    test(`Add company at ${size.width}x${size.height}: Continue in sight, one scroll area, every field reachable`, async ({ page, office }) => {
      const d = await openAddCompany(page, office);
      await resize(page, size);
      const where = `Add company at ${size.width}x${size.height}`;
      await expectOneScrollArea(page, where);
      await expectClose(page, where);
      const action = { Cancel: actionBar(d).getByRole("button", { name: "Cancel" }), Continue: actionBar(d).getByRole("button", { name: "Continue" }) };
      await picture(page, size, "add-company");
      await expectInSight({ heading: d.getByRole("heading", { name: "Add company" }), "First Name": d.getByPlaceholder("Enter first name"), ...action }, where);
      /* The last field is one scroll away, with Continue still beside it. */
      await d.getByTestId("drawer-scroll").evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await settle(page, 60);
      await expectInSight({ License: d.getByText("License", { exact: true }), heading: d.getByRole("heading", { name: "Add company" }), ...action }, `${where}, scrolled to the end`);
      for (const [name, locator] of Object.entries({ "Postal Code": d.getByPlaceholder("Enter postal code"), Continue: action.Continue })) {
        const box = await locator.boundingBox();
        expect(box?.height ?? 0, `${where}: ${name} is ${box?.height}px high`).toBeGreaterThanOrEqual(34);
      }
    });

    test(`Assign number at ${size.width}x${size.height}: Submit and every field in sight`, async ({ page, office }) => {
      const dialog = await openAssignNumber(page, office);
      await resize(page, size);
      const where = `Assign number at ${size.width}x${size.height}`;
      const panel = dialog.locator(":scope > div").first();
      await picture(page, size, "assign-number");
      await expectInSight(
        {
          "DID Name": dialog.getByPlaceholder("Enter DID Name"),
          "DID Number": dialog.locator("input.form-control").first(),
          Country: dialog.getByRole("button", { name: "Select", exact: true }),
          State: dialog.getByPlaceholder("Enter State"),
          City: dialog.getByPlaceholder("Enter City"),
          "DID Cost": dialog.getByPlaceholder("Enter DID Cost"),
          "DID Period": dialog.getByRole("button", { name: "Select Period" }),
          Cancel: dialog.getByRole("button", { name: "Cancel" }),
          Submit: dialog.getByRole("button", { name: "Submit" }),
        },
        where,
      );
      const scrollers = await panel.evaluate((root) =>
        [root, ...Array.from(root.querySelectorAll("*"))].filter((el) => ["auto", "scroll"].includes(getComputedStyle(el).overflowY) && getComputedStyle(el).display !== "none").length,
      );
      expect(scrollers, `${where}: the elements that scroll up and down`).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${where}: the page scrolls sideways`).toBeLessThanOrEqual(0);
      const box = await panel.boundingBox();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= size.width, `${where}: the dialog is inside the window`).toBe(true);
      for (const [name, locator] of Object.entries({ State: dialog.getByPlaceholder("Enter State"), Submit: dialog.getByRole("button", { name: "Submit" }) })) {
        const height = (await locator.boundingBox())?.height ?? 0;
        expect(height, `${where}: ${name} is ${height}px high`).toBeGreaterThanOrEqual(34);
      }
    });
  }
});

/* ---- Pictures of an old build ---------------------------------------------------------- */

test.describe("Short screens - pictures only", () => {
  test.skip(SHOT_TAG !== "before", "Set E2E_SHOT_TAG=before (and E2E_DIST at an old build) to take the pictures of the old drawers.");

  for (const size of SIZES.filter(PICTURED)) {
    test(`the drawers at ${size.width}x${size.height}`, async ({ page, office }) => {
      for (const company of COMPANIES_HELD) {
        const d = await openManage(page, office, company);
        await resize(page, size);
        await page.waitForTimeout(500);
        for (const { tab } of MANAGE_TABS) {
          await d.getByRole("button", { name: tab, exact: true }).click();
          await settle(page, 120);
          await picture(page, size, `manage-${company === REAL_SHAPED_NAME ? "real-shaped" : slug(company)}-${tab}`);
        }
      }
      const bulk = await openBulk(page, office);
      await resize(page, size);
      for (const { tab } of BULK_TABS) {
        await bulk.getByRole("button", { name: tab, exact: true }).click();
        await settle(page, 120);
        await picture(page, size, `bulk-${tab}`);
      }
      await openAddCompany(page, office);
      await resize(page, size);
      await picture(page, size, "add-company");
      await openAssignNumber(page, office);
      await resize(page, size);
      await picture(page, size, "assign-number");
    });
  }
});
