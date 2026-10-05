import fs from "node:fs";
import path from "node:path";
import { coveredControls, settle, SHOTS_DIR, sidewaysOverflow } from "./support/layout";
import { because, chooseFromMenu, drawer, expect, pending, test, type Office } from "./support/session";

/*
 * Every drawer, at every width a back office is opened at.
 *
 * A drawer here is fixed to the right edge of the window and as wide as its
 * screen asks. The navigation is fixed to the left edge, 252px wide from
 * 1024px up. A drawer opened without the dimmed backdrop lies UNDER the
 * navigation, so one that asks for more than the room beside it slides under
 * it, and the left of the form is on the page and cannot be read or pressed.
 * That shipped once (938ded62): the plan form from 1024 to 1366 and the
 * add-on form at 1024 and 1100. Since 2213ea71 both forms open above the
 * navigation, over a backdrop, as Manage does. "The page does not scroll
 * sideways" does not see such a thing, and neither does a check at 390, 768,
 * 1280 and 1920 alone.
 *
 * So, for each drawer at each of eight widths: every input, select, text box,
 * checkbox and button inside the open drawer must be the top element at its
 * own centre (support/layout.ts coveredControls) - on every tab of a drawer
 * that has tabs - and the page must not scroll sideways.
 */

type Page = import("@playwright/test").Page;

const SIZES = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1100, height: 760 },
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

const OPEN = "#drawer-example.translate-x-0";
/* The companies on the Companies list: table rows from 1024 px, a card each below. */
const companyEntries = (page: Page) => page.getByRole("main").locator("tbody tr:visible, ul[aria-label='Companies'] > li:visible");

const entry = (page: Page, name: string) =>
  page
    .getByRole("main")
    .locator("tbody tr:visible, li:visible")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();

type Drawer = {
  name: string;
  /** Opens it; gives the tabs to walk, if it has any. */
  open: (page: Page, office: Office) => Promise<string[]>;
};

const DRAWERS: Drawer[] = [
  {
    name: "plan form",
    open: async (page, office) => {
      await office.open("/plans");
      await expect(entry(page, "Business Professional")).toBeVisible();
      await chooseFromMenu(page, entry(page, "Business Professional"), "Edit");
      await expect(drawer(page).locator('input[name="plan_name"]')).toHaveValue("Business Professional");
      /* Its add-ons section has loaded too. */
      await expect(drawer(page).getByRole("radiogroup").first()).toBeAttached();
      return [];
    },
  },
  {
    name: "add-on form",
    open: async (page, office) => {
      await office.open("/add-ons");
      await expect(entry(page, "Paper-free fax")).toBeVisible();
      await chooseFromMenu(page, entry(page, "Paper-free fax"), "Edit");
      await expect(drawer(page).getByRole("listitem").filter({ hasText: "Business Partner" }).first()).toBeVisible();
      return [];
    },
  },
  {
    name: "Manage company",
    open: async (page, office) => {
      await office.open("/companies");
      /* From 1024 px a table row; below, the company's card (17-companies). */
      const row = companyEntries(page).filter({ hasText: "Acme Dental Group" });
      await row.getByRole("button", { name: "Manage" }).click();
      await expect(drawer(page).getByRole("heading", { name: "Acme Dental Group" })).toBeVisible();
      return ["Status", "Plan", "Validity", "Funds", "History"];
    },
  },
  {
    name: "Manage selected companies",
    open: async (page, office) => {
      await office.open("/companies");
      await expect(companyEntries(page)).toHaveCount(5);
      await page.getByRole("checkbox", { name: "Select Bolt Logistics" }).check();
      await page.getByRole("checkbox", { name: "Select Dune Outbound" }).check();
      await page.getByRole("button", { name: "Manage selected" }).click();
      await expect(drawer(page)).toBeVisible();
      return ["Status", "Plan", "Validity", "Funds"];
    },
  },
];

/* What is known to fail on the source as it stands, and why - so the rest of
   the grid of drawers and widths is held green and a known one is a word away
   from being held too. Empty since 2213ea71: the plan form (1024, 1100, 1280,
   1366) and the add-on form (1024, 1100) were here at 938ded62. */
const KNOWN: Record<string, { widths: number[]; defect: string }> = {};

for (const which of DRAWERS) {
  test.describe(`Drawer: ${which.name}`, () => {
    for (const size of SIZES) {
      const title = `at ${size.width}x${size.height} every control is the top element at its own centre`;
      const body = async ({ page, office }: { page: Page; office: Office }) => {
        await page.setViewportSize(size);
        const tabs = await which.open(page, office);
        await settle(page, 350); // the drawer slides in

        const folder = path.join(SHOTS_DIR, "13-drawers");
        fs.mkdirSync(folder, { recursive: true });
        await page.screenshot({ path: path.join(folder, `${which.name.replace(/\s+/g, "-").toLowerCase()}-${size.width}.png`) });

        const covered: Record<string, unknown> = {};
        const look = async (label: string) => {
          const found = await coveredControls(page, OPEN);
          if (found.length) covered[label] = found;
        };
        if (tabs.length === 0) await look("the form");
        for (const tab of tabs) {
          await drawer(page).getByRole("button", { name: tab, exact: true }).click();
          await settle(page, 60);
          await look(`the ${tab} tab`);
        }
        expect(covered, `${which.name} at ${size.width}px: controls that are not the top element at their own centre`).toEqual({});
        expect(await sidewaysOverflow(page), "the page scrolls sideways").toBe(0);
        expect(office.api.unmocked).toEqual([]);
      };
      const known = KNOWN[which.name];
      if (known && known.widths.includes(size.width)) pending(title, because(known.defect), body);
      else test(title, body);
    }
  });
}
