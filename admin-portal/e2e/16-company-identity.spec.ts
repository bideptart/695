import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, expectNothingEscaped, drawer, rowWith } from "./support/session";
import { COMPANY, dayFromNow } from "./support/api-mock";
import { settle, SHOTS_DIR } from "./support/layout";

/*
 * Manage a company: who it is.
 *
 * The top of the Manage drawer says which company this is and who holds it:
 * the account owner (the company's earliest user, when it is an
 * administrator made by sign-up or by a super-admin) with their e-mail and
 * phone, a copyable id, how long it has been a customer, where it is, its
 * users and numbers, the verified marks, and the ways into its own screens.
 *
 * Held here: every word of it comes from an answer; one that fails or is
 * empty says so in its own place and the tabs carry on; the drawer never
 * scrolls sideways at any width; nothing is asked twice inside a minute.
 */

const WIDTHS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1100, height: 760 },
  { width: 1280, height: 800 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 },
];

const SHOT_TAG = process.env.E2E_SHOT_TAG || "after";
const SHOTS = path.join(SHOTS_DIR, "16-company-identity");

const table = (page: Page) => page.locator("table").first();

const openManage = async (page: Page, company: string) => {
  await expect(table(page).locator("tbody tr")).toHaveCount(5);
  await rowWith(table(page), company).getByRole("button", { name: "Manage" }).click();
  const manage = drawer(page);
  await expect(manage.getByRole("heading", { name: company })).toBeVisible();
  return manage;
};

/** No skeleton left in the identity block. */
const identityReady = async (page: Page) => {
  const block = drawer(page).getByTestId("company-identity");
  await expect(block).toBeVisible();
  await expect(block.locator("[aria-busy='true']")).toHaveCount(0);
  await expect(block.getByTestId("identity-place").locator(".animate-pulse")).toHaveCount(0);
  return block;
};

test.describe("Manage a company - who it is", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("the account owner, how to reach them, and what tells the company apart", async ({ page, office, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const api = await office.open("/companies");
    await openManage(page, "Acme Dental Group");
    const block = await identityReady(page);

    const owner = block.getByTestId("identity-owner");
    await expect(owner).toHaveAttribute("data-kind", "owner");
    await expect(owner.getByTestId("identity-owner-name")).toHaveText("Priya Raman");
    await expect(owner.getByTestId("identity-owner-label")).toHaveText("Account owner");
    await expect(owner.getByTestId("identity-owner-email")).toHaveText("priya.raman@acme-dental.test.invalid");
    await expect(owner.getByTestId("identity-owner-email")).toHaveAttribute("href", "mailto:priya.raman@acme-dental.test.invalid");
    await expect(owner.getByTestId("identity-owner-phone")).toHaveText("+1 415 555 0142");
    await expect(owner.getByTestId("identity-owner-why")).toContainText("signed the company up");

    await expect(block.getByTestId("identity-place")).toHaveText("Austin, TX, United States");
    await expect(block.getByTestId("identity-since")).toContainText("Customer since");
    await expect(block.getByTestId("identity-people")).toHaveText("2 users");
    await expect(block.getByTestId("identity-numbers")).toHaveText("6 numbers");
    await expect(block.getByTestId("identity-marks")).toContainText("E-mail verified");
    await expect(block.getByTestId("identity-marks")).toContainText("Payment verified");
    await expect(block.getByTestId("identity-cycle")).toHaveText("Monthly · Not a trial");

    /* The plan facts as they always were. */
    await expect(block.locator("dl")).toContainText("Business Professional");
    await expect(block.locator("dl")).toContainText(dayFromNow(18));
    await expect(block.locator("dl")).toContainText("$250.40");

    /* Copy: the whole e-mail, and the whole id. */
    await block.getByTestId("identity-copy-email").click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("priya.raman@acme-dental.test.invalid");
    await block.getByTestId("identity-copy-id").click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(COMPANY.ACME);

    /* What was asked: the earliest user, and the record - once each. */
    expect(api.bodies("admin/company/member/list")).toEqual([{ company_uuid: COMPANY.ACME, page: 1, limit: 1, sort_col: "id", sort_dir: "ASC" }]);
    expect(api.to("admin/company/info").map((call) => call.path)).toEqual([`admin/company/info/${COMPANY.ACME}`]);
    expectNothingEscaped(office);
  });

  test("closed and opened again inside a minute, nothing is asked again", async ({ page, office }) => {
    const api = await office.open("/companies");
    await openManage(page, "Acme Dental Group");
    await identityReady(page);
    /* The drawer's own close button. */
    await drawer(page).getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.locator("#drawer-example.translate-x-0")).toHaveCount(0);
    await openManage(page, "Acme Dental Group");
    await identityReady(page);
    expect(api.count("admin/company/member/list")).toBe(1);
    expect(api.to("admin/company/info")).toHaveLength(1);
  });

  test("a first user who is not an administrator is the earliest user, said why", async ({ page, office }) => {
    await office.open("/companies");
    await openManage(page, "Bolt Logistics");
    const block = await identityReady(page);
    const owner = block.getByTestId("identity-owner");
    await expect(owner).toHaveAttribute("data-kind", "earliest");
    await expect(owner.getByTestId("identity-owner-label")).toHaveText("Earliest user");
    await expect(owner.getByTestId("identity-owner-why")).toContainText("not an administrator");
    await expect(owner.getByTestId("identity-owner-name")).toHaveText("Lars Berg");
    await expect(block).not.toContainText("Account owner");
  });

  test("a company set up by a super-admin: its first administrator is the owner", async ({ page, office }) => {
    await office.open("/companies");
    await openManage(page, "Ember Clinic");
    const block = await identityReady(page);
    await expect(block.getByTestId("identity-owner-label")).toHaveText("Account owner");
    await expect(block.getByTestId("identity-owner-why")).toContainText("super-admin");
    await expect(block.getByTestId("identity-place")).toHaveText("London, United Kingdom");
  });

  test("no users on record is said in words", async ({ page, office }) => {
    await office.open("/companies");
    await openManage(page, "Cedar Support Co");
    const block = await identityReady(page);
    await expect(block.getByTestId("identity-owner-none")).toContainText("No users on record");
    await expect(block.getByTestId("identity-place")).toHaveText("No address on record");
    await expect(block.getByTestId("identity-people")).toHaveText("0 users");
  });

  test("the member list fails: Not available there, the tabs carry on", async ({ page, office }) => {
    office.allowConsole(/status of 500/);
    await office.open("/companies", { fails: ["admin/company/member/list"] });
    const manage = await openManage(page, "Acme Dental Group");
    const block = await identityReady(page);
    await expect(block.getByTestId("identity-owner-missing")).toContainText("Not available");
    await expect(block.getByTestId("identity-owner-missing").getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(block.getByTestId("identity-place")).toHaveText("Austin, TX, United States");
    await manage.getByRole("button", { name: "Funds", exact: true }).click();
    await expect(manage.getByText("Amount ($)")).toBeVisible();
    /* Not signed out, and still on the list. */
    await expect(page).toHaveURL(/\/companies$/);
  });

  test("the company record fails: the address says Not available, the owner is still there", async ({ page, office }) => {
    office.allowConsole(/status of 500/);
    await office.open("/companies", { fails: ["admin/company/info"] });
    await openManage(page, "Acme Dental Group");
    const block = await identityReady(page);
    await expect(block.getByTestId("identity-place")).toHaveText("Not available");
    await expect(block.getByTestId("identity-owner-name")).toHaveText("Priya Raman");
    /* The list row's own count does not need the record. */
    await expect(block.getByTestId("identity-people")).toHaveText("2 users");
  });

  test("a very long e-mail is cut to fit, whole in its tooltip, and still copies whole", async ({ page, office, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await office.open("/companies");
    await openManage(page, "Dune Outbound");
    const block = await identityReady(page);
    const email = block.getByTestId("identity-owner-email");
    const long = "maximiliana.featherstonehaugh-montgomery.accounts-payable@dune-outbound-telemarketing.test.invalid";
    await expect(email).toHaveAttribute("title", long);
    expect(await email.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await block.getByTestId("identity-copy-email").click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(long);
  });

  test("Open company and View members go to the company's own screens and close the drawer", async ({ page, office }) => {
    await office.open("/companies");
    await openManage(page, "Acme Dental Group");
    const block = await identityReady(page);
    await expect(block.getByRole("link", { name: "View members" })).toHaveAttribute("href", `/company-info/${COMPANY.ACME}/members`);
    await block.getByRole("link", { name: "Open company" }).click();
    await expect(page).toHaveURL(new RegExp(`/company-info/${COMPANY.ACME}/dashboard$`));
    await expect(page.locator("#drawer-example.translate-x-0")).toHaveCount(0);
  });

  test("with something unsaved, leaving by Open company asks first, and staying keeps it", async ({ page, office }) => {
    await office.open("/companies");
    const manage = await openManage(page, "Acme Dental Group");
    await manage.getByRole("button", { name: "Funds", exact: true }).click();
    await manage.getByPlaceholder("0.00").fill("12.5");
    let asked = "";
    page.once("dialog", (dialog) => {
      asked = dialog.message();
      void dialog.dismiss();
    });
    await manage.getByRole("link", { name: "Open company" }).click();
    await expect.poll(() => asked).not.toBe("");
    await expect(page).toHaveURL(/\/companies$/);
    await expect(manage.getByPlaceholder("0.00")).toHaveValue("12.5");
  });
});

test.describe("Manage a company - who it is, at every width", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  for (const company of ["Acme Dental Group", "Dune Outbound"]) {
    test(`${company}: the drawer never scrolls sideways and nothing spills out of it`, async ({ page, office }) => {
      await office.open("/companies");
      await openManage(page, company);
      await identityReady(page);
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const size of WIDTHS) {
        await page.setViewportSize(size);
        await settle(page, 200);
        const found = await page.evaluate(() => {
          const panel = document.querySelector("#drawer-example") as HTMLElement | null;
          const block = document.querySelector("[data-testid='company-identity']") as HTMLElement | null;
          if (!panel || !block) return ["the drawer or its identity block is not there"];
          const issues: string[] = [];
          if (document.documentElement.scrollWidth > window.innerWidth) issues.push("the page scrolls sideways");
          if (block.scrollWidth > block.clientWidth + 1) issues.push(`the identity block is ${block.scrollWidth - block.clientWidth}px too wide`);
          const edge = panel.getBoundingClientRect();
          for (const el of Array.from(block.querySelectorAll("a, button, h3, span, dd, dt, code"))) {
            const r = el.getBoundingClientRect();
            if (r.width < 1) continue;
            if (r.right > Math.min(edge.right, window.innerWidth) + 1) issues.push(`${el.tagName.toLowerCase()} "${(el.textContent || "").trim().slice(0, 30)}" runs past the right edge`);
          }
          return issues.slice(0, 6);
        });
        expect(found, `${company} at ${size.width}px`).toEqual([]);
        await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-${company.split(" ")[0].toLowerCase()}-${size.width}.png`) });
      }
      expectNothingEscaped(office);
    });
  }
});

/* Only the pictures: run on the old build (E2E_DIST, E2E_SHOT_TAG=before) to see what was there. */
test.describe("Manage a company - pictures only", () => {
  test("a picture at every width", async ({ page, office }) => {
    test.skip(SHOT_TAG !== "before", "Set E2E_SHOT_TAG=before to take the pictures of an old build.");
    await office.open("/companies");
    await openManage(page, "Acme Dental Group");
    await page.waitForTimeout(800);
    fs.mkdirSync(SHOTS, { recursive: true });
    for (const size of WIDTHS) {
      await page.setViewportSize(size);
      await settle(page, 300);
      await page.screenshot({ path: path.join(SHOTS, `${SHOT_TAG}-acme-${size.width}.png`) });
    }
  });
});
