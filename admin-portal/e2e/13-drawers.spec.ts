import fs from "node:fs";
import path from "node:path";
import { coveredControls, settle, SHOTS_DIR, sidewaysOverflow } from "./support/layout";
import { because, chooseFromMenu, drawer, expect, pending, test, type Office } from "./support/session";

/*
 * Every drawer, at every width a back office is opened at.
 *
 * A drawer here is fixed to the right edge of the window and as wide as its
 * screen asks. The navigation is fixed to the left edge, 252px wide from
 * 1024px up, and - for a drawer opened without the dimmed backdrop - lies
 * ABOVE the drawer. So a drawer that asks for more than the room beside the
 * navigation slides under it, and the left of the form is on the page and
 * cannot be read or pressed. That shipped once: the plan form at 1280 and the
 * add-on form below 1276. "The page does not scroll sideways" does not see
 * it, and neither does a check at 390, 768, 1280 and 1920 alone.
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
      const row = page.getByRole("main").locator("tbody tr").filter({ hasText: "Acme Dental Group" });
      await row.getByRole("button", { name: "Manage" }).click();
      await expect(drawer(page).getByRole("heading", { name: "Acme Dental Group" })).toBeVisible();
      return ["Status", "Plan", "Validity", "Funds", "History"];
    },
  },
  {
    name: "Manage selected companies",
    open: async (page, office) => {
      await office.open("/companies");
      await expect(page.getByRole("main").locator("tbody tr")).toHaveCount(5);
      await page.getByRole("checkbox", { name: "Select Bolt Logistics" }).check();
      await page.getByRole("checkbox", { name: "Select Dune Outbound" }).check();
      await page.getByRole("button", { name: "Manage selected" }).click();
      await expect(drawer(page)).toBeVisible();
      return ["Status", "Plan", "Validity", "Funds"];
    },
  },
];

/* What is known to fail on the source as it stands, and why - so the rest of
   the grid of drawers and widths is held green and these are one word away
   from being held too. */
const KNOWN: Record<string, { widths: number[]; defect: string }> = {
  "plan form": {
    widths: [1024, 1100, 1280, 1366],
    defect:
      "DEFECT (feature/back-office 938ded62): the plan form's drawer is min(100vw - 1rem, 72rem) wide and, opened without a backdrop, sits at z-31 under the navigation (z-35, 252px). From 1024 to about 1403px wide its left edge - the close button, labels, the Product and Pricing model selects, the checkboxes - is under the navigation.",
  },
  "add-on form": {
    widths: [1024, 1100],
    defect:
      "DEFECT (feature/back-office 938ded62): the add-on form's drawer is min(100vw - 1rem, 64rem) wide at z-31, under the navigation (z-35, 252px). From 1024 to about 1275px wide its left edge - Key, Price, Charged, Position, the close button - is under the navigation.",
  },
};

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
