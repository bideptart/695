import { PLAN } from "./support/api-mock";
import { atEveryWidth } from "./support/layout";
import { chooseFromMenu, drawer, expect, test, type Office } from "./support/session";
import { answer, followLink, pressLogo, refuseAll, signOut, stillSignedIn } from "./support/leaving";

/*
 * The plan form (docs/BACK-OFFICE-PLANS.md, section A, last item): every
 * product line is offered and a plan keeps the line it has; fields for
 * included minutes, texts, MMS and "sold by sales only".
 *
 * "Not set" is not 0: an allowance nobody set is an empty box and is sent as
 * null; a stored 0 is shown as the 0 it is.
 *
 * The form's "This plan's add-ons" section has its own file, 04.
 */

type Page = import("@playwright/test").Page;


const planEntry = (page: Page, name: string) =>
  page
    .getByRole("main")
    .locator("tbody tr:visible, li:visible")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();

/** Open the form on a plan, from the list's own Edit. */
const openForm = async (page: Page, office: Office, name: string, options = {}) => {
  const api = await office.open("/plans", options);
  await expect(planEntry(page, name)).toBeVisible();
  await chooseFromMenu(page, planEntry(page, name), "Edit");
  const form = drawer(page);
  await expect(form.getByRole("button", { name: "Update plan" })).toBeVisible();
  /* Filled in once the rate-card lists have answered. */
  await expect(form.locator('input[name="plan_name"]')).toHaveValue(name);
  return { api, form };
};

const save = async (form: ReturnType<typeof drawer>, api: Awaited<ReturnType<Office["open"]>>) => {
  await form.getByRole("button", { name: "Update plan" }).click();
  await expect.poll(() => api.count("admin/plan/create")).toBe(1);
  return api.lastBody("admin/plan/create")!;
};

/* The three allowances, by the words a field for them would carry. */
const minutes = (form: ReturnType<typeof drawer>) => form.getByRole("textbox", { name: /minutes/i }).first();
const texts = (form: ReturnType<typeof drawer>) => form.getByRole("textbox", { name: /texts|sms/i }).first();
const mms = (form: ReturnType<typeof drawer>) => form.getByRole("textbox", { name: /mms/i }).first();

test.describe("Plan form - the product line", () => {
  test("offers the Support line and the Contact centre line as two different lines", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    const product = form.locator("section#product").getByRole("button").first();
    await product.click();
    const options = form.locator("section#product").getByRole("menuitem");
    await expect(options.filter({ hasText: /^Support$/ })).toHaveCount(1);
    await expect(options.filter({ hasText: /^Contact centre$/ })).toHaveCount(1);
    await expect(options.filter({ hasText: /^Business phone$/ })).toHaveCount(1);
  });

  test("a Support plan opens on Support and is saved as CX", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Support Essentials");
    await expect(form.locator("section#product").getByRole("button").first()).toContainText("Support");
    const sent = await save(form, api);
    expect(sent).toMatchObject({ uuid: PLAN.CX_ESSENTIALS, product_line: "CX" });
  });

  test("a Contact centre plan stays a Contact centre plan", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Contact Centre Classic");
    await expect(form.locator("section#product").getByRole("button").first()).toContainText("Contact centre");
    const sent = await save(form, api);
    expect(sent).toMatchObject({ uuid: PLAN.CC_CLASSIC, product_line: "SUPPORT" });
  });
});

test.describe("Plan form - what the plan includes each month", () => {
  test("has a field for minutes, texts and MMS, opened on the plan's own figures", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    await expect(minutes(form)).toHaveValue("500");
    await expect(texts(form)).toHaveValue("250");
    /* A stored 0 is the 0 it is - it is not "not set". */
    await expect(mms(form)).toHaveValue("0");
  });

  test("an allowance nobody set is an empty box, and an unchanged form sends it back as null - not 0", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Sell Essentials");
    await expect(minutes(form)).toHaveValue("");
    await expect(texts(form)).toHaveValue("");
    await expect(mms(form)).toHaveValue("");
    const sent = await save(form, api);
    expect(sent.free_calls).toBeNull();
    expect(sent.free_sms).toBeNull();
    expect(sent.free_outbound_mms).toBeNull();
  });

  test("what is typed is what is sent; the others go back as they were", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Starter");
    await minutes(form).fill("650");
    const sent = await save(form, api);
    expect(sent).toMatchObject({ uuid: PLAN.BIZ_STARTER, free_calls: 650, free_sms: 250, free_outbound_mms: 0 });
  });

  test("a stored 0 goes back as 0, and clearing a box sends null", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Support Essentials");
    await expect(minutes(form)).toHaveValue("0");
    await texts(form).fill("");
    const sent = await save(form, api);
    expect(sent.free_calls).toBe(0);
    expect(sent.free_sms).toBeNull();
  });
});

test.describe("Plan form - sold by sales only", () => {
  test("is a field of the form, opened as the plan has it and sent as it is left", async ({ page, office }) => {
    /* Wide enough that the form is clear of the navigation: at 1280 this box
       lies under it and cannot be clicked - that defect is pinned in 13-drawers. */
    await page.setViewportSize({ width: 1600, height: 900 });
    const { api, form } = await openForm(page, office, "Business Starter");
    const salesOnly = form.getByRole("checkbox", { name: /sold by sales/i });
    await expect(salesOnly).not.toBeChecked();
    await salesOnly.check({ timeout: 8_000 });
    const sent = await save(form, api);
    expect(Number(sent.sales_led)).toBe(1);
  });

  test("a plan already sold by sales opens ticked and stays so", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Sell Enterprise");
    await expect(form.getByRole("checkbox", { name: /sold by sales/i })).toBeChecked();
  });
});

test.describe("Plan form - what it sends", () => {
  test("Add plan opens an empty form; saving it empty says what is wrong and posts nothing", async ({ page, office }) => {
    const api = await office.open("/plans");
    await expect(planEntry(page, "Business Starter")).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Add plan", exact: true }).click();
    const form = drawer(page);
    for (const section of ["Product and tier", "Basics", "Pricing page", "Seats and numbers", "Storage", "Rate cards", "Plan includes", "Countries", "Features"]) {
      await expect(form.getByRole("heading", { name: section, exact: true })).toBeVisible();
    }
    /* Nothing is chosen for a new plan: whoever makes it says which line it is on. */
    await expect(form.locator("section#product").getByRole("button").first()).not.toContainText("Business phone");
    await expect.poll(() => api.count("admin/rate/list")).toBe(5);

    await form.getByRole("button", { name: "Save plan" }).click();
    await expect(form.getByRole("alert").first()).toContainText(/fields? needs? attention/);
    await expect(form.getByText(/to fix before this can be saved/)).toBeVisible();
    expect(api.count("admin/plan/create")).toBe(0);
  });

  test("an unchanged plan saves as it was loaded", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Starter");
    const sent = await save(form, api);
    expect(sent).toMatchObject({
      uuid: PLAN.BIZ_STARTER,
      plan_name: "Business Starter",
      product_line: "BUSINESS",
      tier: "Starter",
      tier_rank: 1,
      billing_model: "PER_SEAT",
      licenses: 25,
      status: "A",
      show_on_pricing: 1,
      is_trial: 0,
      trial_period: 0,
      did_count: 1,
      outbound_ratecard_uuid: "rc-call-na",
      sms_rate_card_uuid: "rc-sms-na",
      mms_rate_card_uuid: "rc-mms-na",
      fax_rate_card_uuid: "rc-fax-na",
      free_calls: 500,
      free_sms: 250,
      free_outbound_mms: 0,
    });
    const costs = sent.cost as { type: string; original_price: number; discount_price: number; discount_enabled: boolean }[];
    expect(costs.find((row) => row.type === "MONTHLY")?.original_price).toBe(17.35);
    expect(costs.find((row) => row.type === "YEARLY")).toMatchObject({ discount_price: 166.56, discount_enabled: true });
    await expect(drawer(page)).toHaveCount(0);
  });

  test("a deactivated plan stays deactivated when it is opened and saved", async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Legacy 2024");
    const sent = await save(form, api);
    expect(sent).toMatchObject({ uuid: PLAN.BIZ_LEGACY, status: "D" });
  });
});

test.describe("Plan form - leaving with the plan itself changed asks first", () => {
  /* The form's "This plan's add-ons" section has asked since a39c2a7d (04).
     The plan's own fields - its name, price, seats, product line, sold by
     sales - were not guarded: any way out lost the edit without a word. */
  const name = (form: ReturnType<typeof drawer>) => form.locator('input[name="plan_name"]');
  const changeName = async (page: Page, office: Office) => {
    const opened = await openForm(page, office, "Business Starter");
    await name(opened.form).fill("Business Starter Plus");
    return opened;
  };
  const QUESTION = /Changes to this plan are not saved/;

  test("a navigation link followed by the keyboard asks; No keeps the form and what was typed", async ({ page, office }) => {
    const { api, form } = await changeName(page, office);
    const asked = answer(page, false);
    await followLink(page, "Companies");
    await expect.poll(() => asked.length, "the browser was asked before leaving").toBe(1);
    expect(asked[0]).toMatch(QUESTION);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/plans$/);
    await expect(name(form)).toHaveValue("Business Starter Plus");
    expect(api.count("admin/plan/create")).toBe(0);
  });

  test("a navigation link followed by the keyboard asks; Yes leaves, closes the form and sends nothing", async ({ page, office }) => {
    const { api } = await changeName(page, office);
    const asked = answer(page, true);
    await followLink(page, "Companies");
    await expect(page).toHaveURL(/\/companies$/);
    expect(asked, "asked once - not once by the link and again by the change of screen").toHaveLength(1);
    await expect(drawer(page)).toHaveCount(0);
    expect(api.count("admin/plan/create")).toBe(0);
  });

  test("the browser's Back button asks; No keeps the screen, the form and what was typed", async ({ page, office }) => {
    /* Arrive at Plans from another screen, so that Back is a change of screen and not a page load. */
    const api = await office.open("/companies");
    await page.locator("aside").getByRole("link", { name: "Plans", exact: true }).click();
    await expect(planEntry(page, "Business Starter")).toBeVisible();
    await chooseFromMenu(page, planEntry(page, "Business Starter"), "Edit");
    const form = drawer(page);
    await expect(name(form)).toHaveValue("Business Starter");
    await expect.poll(() => api.count("admin/rate/list")).toBe(5);
    await name(form).fill("Business Starter Plus");
    const asked = answer(page, false);
    await page.goBack();
    await expect.poll(() => asked.length, "the browser was asked before leaving").toBe(1);
    expect(asked[0]).toMatch(QUESTION);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/plans$/);
    await expect(name(form)).toHaveValue("Business Starter Plus");
  });

  test("sign-out asks; No signs nobody out and keeps the form", async ({ page, office }) => {
    const { form } = await changeName(page, office);
    const asked = answer(page, false);
    await signOut(page);
    await expect.poll(() => asked.length, "the browser was asked before signing out").toBe(1);
    expect(asked[0]).toMatch(QUESTION);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/plans$/);
    expect(await stillSignedIn(page)).toBe(true);
    await expect(name(form)).toHaveValue("Business Starter Plus");
  });

  test("sign-out asks; Yes signs out and sends nothing", async ({ page, office }) => {
    const { api } = await changeName(page, office);
    const asked = answer(page, true);
    await signOut(page);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('input[type="password"]')).toBeVisible();
    expect(asked).toHaveLength(1);
    expect(await stillSignedIn(page)).toBe(false);
    expect(api.count("admin/plan/create")).toBe(0);
  });

  test("the logo, which goes back to the organisations, asks; No stays", async ({ page, office }) => {
    const { form } = await changeName(page, office);
    const asked = answer(page, false);
    await pressLogo(page);
    await expect.poll(() => asked.length, "the browser was asked before leaving").toBe(1);
    expect(asked[0]).toMatch(QUESTION);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/plans$/);
    expect(await stillSignedIn(page)).toBe(true);
    await expect(name(form)).toHaveValue("Business Starter Plus");
  });

  test("Cancel and the drawer's own close button ask; No keeps the form and what was typed", async ({ page, office }) => {
    const { form } = await changeName(page, office);
    const asked = refuseAll(page);
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => asked.length).toBe(1);
    await form.locator("xpath=./button").first().click();
    await expect.poll(() => asked.length).toBe(2);
    expect(asked.every((question) => QUESTION.test(question))).toBe(true);
    await expect(name(form)).toHaveValue("Business Starter Plus");
  });

  test("Cancel asks; Yes closes the form and sends nothing", async ({ page, office }) => {
    const { api, form } = await changeName(page, office);
    const asked = answer(page, true);
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toHaveLength(1);
    expect(api.count("admin/plan/create")).toBe(0);
  });

  for (const [what, change] of [
    ["the monthly price", async (form: ReturnType<typeof drawer>) => form.locator('input[name="monthly_cost.original_price"]').fill("19")],
    ["the seats", async (form: ReturnType<typeof drawer>) => form.locator('input[name="licenses"]').fill("30")],
    ["an included allowance", async (form: ReturnType<typeof drawer>) => minutes(form).fill("650")],
    ["sold by sales only", async (form: ReturnType<typeof drawer>) => form.getByRole("checkbox", { name: /sold by sales/i }).check()],
    [
      "the product line",
      async (form: ReturnType<typeof drawer>) => {
        await form.locator("section#product").getByRole("button").first().click();
        await form.locator("section#product").getByRole("menuitem").filter({ hasText: /^Sell$/ }).click();
      },
    ],
  ] as const) {
    test(`${what} changed is a change too: Cancel asks`, async ({ page, office }) => {
      const { form } = await openForm(page, office, "Business Starter");
      await change(form);
      const asked = answer(page, false);
      await form.getByRole("button", { name: "Cancel" }).click();
      await expect.poll(() => asked.length).toBe(1);
      expect(asked[0]).toMatch(QUESTION);
      await expect(form.getByRole("button", { name: "Update plan" })).toBeVisible();
    });
  }

  test("a form nobody changed asks nothing: Cancel closes it, and a navigation link leaves", async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    const asked = refuseAll(page);
    /* Looked at, clicked into and tabbed through - and not changed. */
    await name(form).click();
    await page.keyboard.press("Tab");
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toEqual([]);

    await chooseFromMenu(page, planEntry(page, "Business Starter"), "Edit");
    await expect(name(drawer(page))).toHaveValue("Business Starter");
    await followLink(page, "Companies");
    await expect(page).toHaveURL(/\/companies$/);
    expect(asked).toEqual([]);
  });

  test("a name typed and put back as it was asks nothing", async ({ page, office }) => {
    const { form } = await changeName(page, office);
    await name(form).fill("Business Starter");
    const asked = refuseAll(page);
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toEqual([]);
  });

  test("saving does not ask, sends what was typed, and nothing is asked afterwards", async ({ page, office }) => {
    const { api, form } = await changeName(page, office);
    const asked = refuseAll(page);
    const sent = await save(form, api);
    expect(sent).toMatchObject({ uuid: PLAN.BIZ_STARTER, plan_name: "Business Starter Plus" });
    await expect(drawer(page)).toHaveCount(0);
    await followLink(page, "Companies");
    await expect(page).toHaveURL(/\/companies$/);
    expect(asked).toEqual([]);
  });

  test("a new plan with something typed asks; an empty new plan does not", async ({ page, office }) => {
    const api = await office.open("/plans");
    await expect(planEntry(page, "Business Starter")).toBeVisible();
    const asked = refuseAll(page);
    await page.getByRole("main").getByRole("button", { name: "Add plan", exact: true }).click();
    await expect.poll(() => api.count("admin/rate/list")).toBe(5);
    await drawer(page).getByRole("button", { name: "Cancel" }).click();
    await expect(drawer(page)).toHaveCount(0);
    expect(asked).toEqual([]);

    await page.getByRole("main").getByRole("button", { name: "Add plan", exact: true }).click();
    const form = drawer(page);
    await name(form).fill("Business Team");
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toMatch(/This new plan is not saved/);
    await expect(name(form)).toHaveValue("Business Team");
    expect(api.count("admin/plan/create")).toBe(0);
  });
});

test.describe("Plan form - at every width", () => {
  /* Was pending at 938ded62 (the drawer slid under the navigation at 1280); the form opens above it since 2213ea71. */
  test(
    "the page never scrolls sideways, nothing is cut off or covered, and Save stays in the window",
    async ({ page, office }, testInfo) => {
      const { form } = await openForm(page, office, "Business Professional");
      await atEveryWidth(page, office, testInfo, "plan form", {
        clipped: "assert",
        within: "#drawer-example.translate-x-0",
        check: async () => {
          await expect(form.getByRole("button", { name: "Update plan" })).toBeInViewport();
          await expect(form.getByRole("button", { name: "Cancel" })).toBeInViewport();
        },
      });
    },
  );
});
