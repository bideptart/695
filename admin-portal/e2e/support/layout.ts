import fs from "node:fs";
import path from "node:path";
import { expect, type Page, type TestInfo } from "@playwright/test";
import type { Office } from "./session";

/*
 * The same screen at the four widths people open the back office at.
 *
 * What is asserted is geometry and silence, not appearance:
 *   - the PAGE never scrolls sideways (document.documentElement.scrollWidth <=
 *     window.innerWidth) - a wide table scrolls inside its own container;
 *   - no console error;
 *   - no request the mock was not taught.
 * and a full-page screenshot is kept per width, for a person to look at.
 *
 * "The page does not scroll sideways" is a weak promise on this portal: the
 * private layout clips its content (overflow-hidden), so a screen too wide for
 * a phone does not scroll - it is cut off. `outOfReach` finds exactly that:
 * things with words or controls in them that lie beyond the window and that no
 * scrolling container can bring back - and things that are in the window but
 * lie under the fixed navigation. `coveredControls`, further down, is the
 * stricter check for a drawer: every control the top element at its centre.
 */

export const WIDTHS = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "laptop", width: 1280, height: 800 },
  { name: "wide", width: 1920, height: 1080 },
] as const;

export const SHOTS_DIR = path.resolve(process.env.E2E_SHOTS || path.join("e2e", ".artifacts", "screens"));

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

/** Wider than the window? How far, in pixels (0 when it fits). */
export const sidewaysOverflow = (page: Page) => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));

/** Two frames, so a resize handler and the layout after it have both run. */
export const settle = (page: Page, ms = 120) =>
  page.evaluate(
    (pause) =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, pause)));
      }),
    ms,
  );

export type OutOfReach = {
  what: string;
  where: "beyond the right edge" | "beyond the left edge" | "below the window" | "under the navigation";
  edge: number;
  window: number;
};

/**
 * Words and controls that lie beyond the window and cannot be scrolled to:
 * past the right (or left) edge with no ancestor that scrolls sideways, or
 * below the bottom edge with no ancestor that scrolls down and a page that
 * does not scroll either - and ones that are in the window but lie under the
 * portal's fixed navigation or header (a drawer wider than the room beside
 * the navigation slides under it). `within` narrows the search to one part of the page
 * (a selector). A closed drawer, which sits off-screen on purpose, is never
 * counted.
 */
export const outOfReach = (page: Page, within = "main"): Promise<OutOfReach[]> =>
  page.evaluate((selector) => {
    type Found = { what: string; where: "beyond the right edge" | "beyond the left edge" | "below the window" | "under the navigation"; edge: number; window: number };
    const root = document.querySelector(selector) || document.body;
    const windowWidth = window.innerWidth;
    const windowHeight = window.innerHeight;
    const pageScrollsDown = document.documentElement.scrollHeight > windowHeight + 1;
    const found: Found[] = [];
    const scrolls = (el: Element | null, axis: "x" | "y"): boolean => {
      for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
        const style = getComputedStyle(node);
        const overflow = axis === "x" ? style.overflowX : style.overflowY;
        const room = axis === "x" ? node.scrollWidth > node.clientWidth + 1 : node.scrollHeight > node.clientHeight + 1;
        if ((overflow === "auto" || overflow === "scroll") && room) return true;
      }
      return false;
    };
    const candidates = root.querySelectorAll("button, a, input, select, textarea, th, td, h1, h2, h3, p, span, small, label, dd, dt, li");
    for (const el of Array.from(candidates)) {
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue;
      const own = Array.from(el.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent || "")
        .join("")
        .trim();
      const control = /^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
      if (!own && !control) continue;
      if (el.closest("#drawer-example.translate-x-full, [aria-hidden='true'], .sr-only")) continue;

      let where: Found["where"] | null = null;
      let edge = 0;
      if (rect.right > windowWidth + 2 && !scrolls(el.parentElement, "x")) {
        where = "beyond the right edge";
        edge = Math.round(rect.right);
      } else if (rect.right < 0 && !scrolls(el.parentElement, "x")) {
        where = "beyond the left edge";
        edge = Math.round(rect.right);
      } else if (rect.top >= windowHeight - 1 && !pageScrollsDown && !scrolls(el.parentElement, "y")) {
        where = "below the window";
        edge = Math.round(rect.top);
      } else if (rect.left >= 0 && rect.right <= windowWidth && rect.top >= 0 && rect.bottom <= windowHeight) {
        /* In the window - but is it the thing one would touch there? The
           portal's navigation and header are fixed and sit above a drawer:
           a control under them is on the page and cannot be reached. */
        const x = rect.left + Math.min(rect.width / 2, 12);
        const y = rect.top + rect.height / 2;
        /* Scrolled out of a box of its own is not covered: it can be scrolled back. */
        let scrolledOut = false;
        for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
          if (getComputedStyle(node).overflow === "visible") continue;
          const box = node.getBoundingClientRect();
          if (x < box.left || x > box.right || y < box.top || y > box.bottom) {
            scrolledOut = true;
            break;
          }
        }
        const top = scrolledOut ? null : document.elementFromPoint(x, y);
        const chrome = top ? top.closest("aside, header") : null;
        if (chrome && getComputedStyle(chrome).position === "fixed" && !chrome.contains(el) && !root.contains(chrome)) {
          where = "under the navigation";
          edge = Math.round(rect.left);
        }
      }
      if (!where) continue;
      const words = (own || (el as HTMLInputElement).placeholder || el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 50);
      found.push({ what: `${el.tagName.toLowerCase()} "${words}"`, where, edge, window: where === "below the window" ? windowHeight : windowWidth });
      if (found.length >= 8) break;
    }
    return found;
  }, within);

/** Is the element wholly inside the window? */
export const insideWindow = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= window.innerHeight + 1 && r.right <= window.innerWidth + 1;
    });

export type WidthCheck = (size: (typeof WIDTHS)[number]) => Promise<void>;

export type EveryWidthOptions = {
  /** Runs at each width after the layout has settled, before the screenshot. */
  check?: WidthCheck;
  /**
   * "assert": nothing may be cut off out of reach.
   * "record": what is cut off is written into the test's annotations (and
   *           cut-off.jsonl) and the test goes on.
   * "off":    not looked at.
   */
  clipped?: "assert" | "record" | "off";
  /** The part of the page `clipped` looks at. */
  within?: string;
};

/**
 * Run the screen through every width. Call it once the screen under test is
 * on the page (a drawer open, a list loaded): it resizes the window, it does
 * not reload.
 */
export async function atEveryWidth(page: Page, office: Office, testInfo: TestInfo, name: string, options: EveryWidthOptions = {}) {
  const folder = path.join(SHOTS_DIR, slug(path.basename(testInfo.file).replace(/\.spec\.ts$/, "")));
  fs.mkdirSync(folder, { recursive: true });
  const before = page.viewportSize();

  for (const size of WIDTHS) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await settle(page);

    /* The picture first: when one of the checks below fails, it is the evidence. */
    await page.screenshot({ path: path.join(folder, `${slug(name)}-${size.width}.png`), fullPage: true });

    const overflow = await sidewaysOverflow(page);
    expect(overflow, `${name} at ${size.width}px: the page scrolls sideways by ${overflow}px`).toBe(0);

    if (options.clipped && options.clipped !== "off") {
      const cut = await outOfReach(page, options.within);
      if (options.clipped === "assert") {
        expect(cut, `${name} at ${size.width}px: cut off beyond the window with nothing to scroll`).toEqual([]);
      } else if (cut.length) {
        fs.appendFileSync(
          path.join(SHOTS_DIR, "cut-off.jsonl"),
          `${JSON.stringify({ spec: path.basename(testInfo.file), screen: name, width: size.width, height: size.height, cut })}\n`,
        );
        testInfo.annotations.push({
          type: "cut-off",
          description: `${name} at ${size.width}x${size.height}: ${cut.map((entry) => `${entry.what} is ${entry.where} (${entry.edge}px of ${entry.window})`).join("; ")}`,
        });
      }
    }

    if (options.check) await options.check(size);

    expect(office.api.unmocked, `${name} at ${size.width}px: requests the mock was never taught`).toEqual([]);
    expect(office.consoleErrors(), `${name} at ${size.width}px: console errors`).toEqual([]);
  }

  if (before) {
    await page.setViewportSize(before);
    await settle(page);
  }
}

export type Covered = { what: string; why: string };

/**
 * Every input, select, text box, checkbox and button inside an open drawer (or
 * any other part of the page) must be the top element at its own centre: what
 * a person would press there is that control, and not the navigation, the
 * header or anything else lying over it.
 *
 * Each control is first brought into view inside whatever scrolls it - a
 * control further down a form is not "covered", it is further down. A control
 * hidden for the eye and worked through its label (a radio button drawn as a
 * word) is held to its label. What is switched off (`disabled`) is still
 * looked at - it has to be seen to be understood - and, since a switched-off
 * control takes no pointer, passes when what lies at its centre is the part
 * of the drawer it sits in.
 *
 * Gives what is covered and by what, at most `most` of them.
 */
export const coveredControls = (page: Page, within: string, most = 12): Promise<Covered[]> =>
  page.evaluate(
    ({ selector, limit }) => {
      const root = document.querySelector(selector);
      if (!root) return [{ what: selector, why: "is not on the page" }];
      const found: { what: string; why: string }[] = [];
      const describe = (el: Element) => {
        const input = el as HTMLInputElement;
        const words = (el.getAttribute("aria-label") || input.name || input.placeholder || (el.textContent || "").trim() || "").replace(/\s+/g, " ").slice(0, 48);
        const kind = el.tagName === "INPUT" ? `input[${input.type}]` : el.tagName.toLowerCase();
        return `${kind} "${words || (el.tagName === "BUTTON" ? "(a button with no name - the drawer's close button has none)" : "")}"`;
      };
      for (const control of Array.from(root.querySelectorAll("input, select, textarea, button"))) {
        const style = getComputedStyle(control);
        if (style.display === "none" || style.visibility === "hidden") continue;
        if ((control as HTMLInputElement).type === "hidden") continue;
        let target: Element = control;
        const own = control.getBoundingClientRect();
        if (own.width <= 2 || own.height <= 2) {
          /* Drawn as its label. */
          const label = control.closest("label");
          if (!label) continue;
          target = label;
        }
        target.scrollIntoView({ block: "center", inline: "nearest" });
        const rect = target.getBoundingClientRect();
        if (rect.width <= 2 || rect.height <= 2) continue;
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) {
          found.push({ what: describe(control), why: `its centre (${Math.round(x)}, ${Math.round(y)}) is outside the ${window.innerWidth}x${window.innerHeight} window` });
        } else {
          const top = document.elementFromPoint(x, y);
          /* Itself, something inside it - or, for a control that takes no
             pointer (switched off), the part of the drawer it sits in: nothing
             foreign lies over it. */
          const ownPlace = top !== null && (target === top || target.contains(top) || (root.contains(top) && top.contains(target)));
          if (!ownPlace) {
            const chrome = top ? top.closest("aside, header") : null;
            const by = chrome && !root.contains(chrome) ? `the ${chrome.tagName === "ASIDE" ? "navigation" : "header"}` : top ? `<${top.tagName.toLowerCase()}> "${(top.textContent || "").trim().replace(/\s+/g, " ").slice(0, 30)}"` : "nothing";
            found.push({ what: describe(control), why: `at its centre (${Math.round(x)}, ${Math.round(y)}) lies ${by}` });
          }
        }
        if (found.length >= limit) break;
      }
      return found;
    },
    { selector: within, limit: most },
  );
