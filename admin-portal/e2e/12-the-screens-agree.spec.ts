import { COMPANY } from "./support/api-mock";
import { because, drawer, expect, pending, test, type Office } from "./support/session";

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
      await expect(planEntry(page, plan), `Plan Details calls the line "${onDetails}"`).toContainText(onDetails);
    };
    if (plan === "Sell Essentials") {
      pending(title, because('DEFECT (feature/back-office 938ded62): Plan Details calls the SELL line "Sales dialer" (CompanyPlanDetails/overview.ts LINE_WORDS); the Plans list, the plan picker and the grid call it "Sell" (lib/planState PRODUCT_LINES). The same holds for AI: "AI agent" against "AI agents".'), body);
    } else {
      test(title, body);
    }
  }

  pending(
    "a yearly company's billing cycle is called the same on Plan Details as in the plan change",
    because('DEFECT (feature/back-office 938ded62): Plan Details calls a 12-month cycle "Annual" (overview.ts cycleWords); the plan change calls it "Yearly" (lib/planState CYCLES).'),
    async ({ page, office }) => {
    const onDetails = await termOnDetails(page, office, COMPANY.BOLT, /cycle/i);
    await office.open("/companies");
    await page.getByRole("main").locator("tbody tr").filter({ hasText: "Bolt Logistics" }).getByRole("button", { name: "Manage" }).click();
    const manage = drawer(page);
    await manage.getByRole("button", { name: "Plan", exact: true }).click();
    /* The cycle as the plan change prints it: the words beside its own "Billing cycle" label. */
    const field = manage.getByText("Billing cycle", { exact: true }).first().locator("xpath=..");
    await expect(field).toBeVisible();
    await expect(field, `Plan Details calls the cycle "${onDetails}"`).toContainText(onDetails);
    },
  );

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
