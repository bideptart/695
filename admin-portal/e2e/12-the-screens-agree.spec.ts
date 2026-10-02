import { COMPANY } from "./support/api-mock";
import { drawer, expect, planLineOnList, test, type Office } from "./support/session";

/*
 * The screens agree with each other.
 *
 * The Plans list, the Add-on form, the plan change and a company's Plan
 * Details are built by different people at the same time. Each can be right
 * about the document and still tell the administrator two different things
 * about the same company. These tests open two screens and hold one to the
 * other.
 */

type Page = import("@playwright/test").Page;


const planEntry = (page: Page, name: string) =>
  page
    .getByRole("main")
    .locator("tbody tr:visible, li:visible")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();

/** The value printed beside a label in Plan Details' terms. */
const termOnDetails = async (page: Page, office: Office, company: string, label: RegExp) => {
  await office.open(`/company-info/${company}/plan-details`);
  const terms = page.locator("section").filter({ has: page.getByRole("heading", { name: /plan and its terms|the plan$/i }) }).last();
  const row = terms.locator("dt").filter({ hasText: label }).first().locator("xpath=..");
  await expect(row).toBeVisible();
  return (await row.locator("dd").innerText()).replace(/\s+/g, " ").trim();
};

test.describe("The same company, the same words", () => {
  for (const [company, plan] of [
    [COMPANY.DUNE, "Sell Essentials"],
    [COMPANY.CEDAR, "Support Essentials"],
    [COMPANY.ACME, "Business Professional"],
  ] as const) {
    const title = `the product line of ${plan} is called the same on Plan Details as on the Plans list`;
    const body = async ({ page, office }: { page: Page; office: Office }) => {
      const onDetails = await termOnDetails(page, office, company, /line/i);
      await office.open("/plans");
      await expect(planEntry(page, plan)).toBeVisible();
      /* The Plans list says a line once, as the heading of its group (a39c2a7d) - not on the row, where the plan's own name would have answered for it. */
      expect(await planLineOnList(planEntry(page, plan)), `Plan Details calls the line "${onDetails}"`).toBe(onDetails);
    };
    /* Sell was pending at 938ded62 ("Sales dialer" on Plan Details); one set of words since 2213ea71. */
    test(title, body);
  }

  /* Was pending at 938ded62 ("Annual" on Plan Details, "Yearly" in the plan change); "Annual" on every screen since 2213ea71. */
  test("a twelve-month company's billing cycle is called the same on Plan Details as in the plan change and on the Companies list", async ({ page, office }) => {
    const onDetails = await termOnDetails(page, office, COMPANY.BOLT, /cycle/i);
    expect(onDetails).toBe("Annual");
    await office.open("/companies");
    const row = page.getByRole("main").locator("tbody tr").filter({ hasText: "Bolt Logistics" });
    await expect(row, `Plan Details calls the cycle "${onDetails}"`).toContainText(onDetails);
    await row.getByRole("button", { name: "Manage" }).click();
    const manage = drawer(page);
    await manage.getByRole("button", { name: "Plan", exact: true }).click();
    /* The cycle as the plan change prints it: the words beside its own "Billing cycle" label. */
    const field = manage.getByText("Billing cycle", { exact: true }).first().locator("xpath=..");
    await expect(field).toBeVisible();
    await expect(field, `Plan Details calls the cycle "${onDetails}"`).toContainText(onDetails);
    await expect(manage).not.toContainText(/yearly/i);
  });

  test("Plan Details says where the plan is changed, and that way is there", async ({ page, office }) => {
    await office.open(`/company-info/${COMPANY.ACME}/plan-details`);
    await expect(page.locator("body")).toContainText(/Manage/);
    await office.open("/companies");
    await page.getByRole("main").locator("tbody tr").filter({ hasText: "Acme Dental Group" }).getByRole("button", { name: "Manage" }).click();
    await drawer(page).getByRole("button", { name: "Plan", exact: true }).click();
    await expect(drawer(page).getByRole("radiogroup").first()).toBeVisible();
  });

  test("a number sold to a company opens that company's Plan Details from the stock", async ({ page, office }) => {
    await office.open("/did-inventory");
    const row = page.getByRole("main").locator("tbody tr").filter({ hasText: "14155551003" }).first();
    await expect(row).toContainText("Acme Dental Group");
    await row.getByRole("link").first().click();
    await expect(page).toHaveURL(new RegExp(`/company-info/${COMPANY.ACME}/plan-details$`));
    await expect(page.getByRole("heading", { name: /plan details/i })).toBeVisible();
  });
});
