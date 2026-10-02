import { PLAN } from "./support/api-mock";
import { atEveryWidth, outOfReach } from "./support/layout";
import { because, chooseFromMenu, drawer, expect, pending, test, type Office } from "./support/session";

/*
 * The plan form - what it must do (docs/BACK-OFFICE-PLANS.md, section A, last
 * item): the Support line is offered and a plan keeps the line it has; fields
 * for included minutes, texts, MMS and "sold by sales only"; a section showing
 * this plan's add-ons, with the way to change them.
 *
 * "Not set" is not 0: an allowance nobody set is an empty box and is sent as
 * null; a stored 0 is shown as the 0 it is.
 *
 * (That a Support plan is not saved as Business phone is also pinned in
 * 03-plan-form.spec.ts, as the defect of today's form.)
 */

type Page = import("@playwright/test").Page;

const NOT_MERGED = because("Not in ffa400d5. Section A of docs/BACK-OFFICE-PLANS.md (the plan form); built in the plans work in progress, not merged yet.");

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
  pending("offers the Support line and the Contact centre line as two different lines", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    const product = form.locator("section#product").getByRole("button").first();
    await product.click();
    const options = form.locator("section#product").getByRole("menuitem");
    await expect(options.filter({ hasText: /^Support$/ })).toHaveCount(1);
    await expect(options.filter({ hasText: /^Contact centre$/ })).toHaveCount(1);
    await expect(options.filter({ hasText: /^Business phone$/ })).toHaveCount(1);
  });

  pending("a Support plan opens on Support and is saved as CX", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Support Essentials");
    await expect(form.locator("section#product").getByRole("button").first()).toContainText("Support");
    const sent = await save(form, api);
    expect(sent).toMatchObject({ uuid: PLAN.CX_ESSENTIALS, product_line: "CX" });
  });

  pending("a Contact centre plan stays a Contact centre plan", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Contact Centre Classic");
    await expect(form.locator("section#product").getByRole("button").first()).toContainText("Contact centre");
    const sent = await save(form, api);
    expect(sent).toMatchObject({ uuid: PLAN.CC_CLASSIC, product_line: "SUPPORT" });
  });
});

test.describe("Plan form - what the plan includes each month", () => {
  pending("has a field for minutes, texts and MMS, opened on the plan's own figures", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    await expect(minutes(form)).toHaveValue("500");
    await expect(texts(form)).toHaveValue("250");
    /* A stored 0 is the 0 it is - it is not "not set". */
    await expect(mms(form)).toHaveValue("0");
  });

  pending("an allowance nobody set is an empty box, and an unchanged form sends it back as null - not 0", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Sell Essentials");
    await expect(minutes(form)).toHaveValue("");
    await expect(texts(form)).toHaveValue("");
    await expect(mms(form)).toHaveValue("");
    const sent = await save(form, api);
    expect(sent.free_calls).toBeNull();
    expect(sent.free_sms).toBeNull();
    expect(sent.free_outbound_mms).toBeNull();
  });

  pending("what is typed is what is sent; the others go back as they were", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Starter");
    await minutes(form).fill("650");
    const sent = await save(form, api);
    expect(sent).toMatchObject({ uuid: PLAN.BIZ_STARTER, free_calls: 650, free_sms: 250, free_outbound_mms: 0 });
  });

  pending("a stored 0 goes back as 0, and clearing a box sends null", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Support Essentials");
    await expect(minutes(form)).toHaveValue("0");
    await texts(form).fill("");
    const sent = await save(form, api);
    expect(sent.free_calls).toBe(0);
    expect(sent.free_sms).toBeNull();
  });
});

test.describe("Plan form - sold by sales only", () => {
  pending("is a field of the form, opened as the plan has it and sent as it is left", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Starter");
    const salesOnly = form.getByRole("checkbox", { name: /sold by sales/i });
    await expect(salesOnly).not.toBeChecked();
    /* A box that is on the page and cannot be clicked is not a field of the form. */
    await salesOnly.check({ timeout: 8_000 });
    const sent = await save(form, api);
    expect(Number(sent.sales_led)).toBe(1);
  });

  pending("a plan already sold by sales opens ticked and stays so", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Sell Enterprise");
    await expect(form.getByRole("checkbox", { name: /sold by sales/i })).toBeChecked();
  });
});

test.describe("Plan form - this plan's add-ons", () => {
  type Form = ReturnType<typeof drawer>;
  const addons = (form: Form) => form.locator("section").filter({ has: form.page().getByRole("heading", { name: /add-ons/i }) }).first();
  /* One add-on in the section, however the section is laid out: a table row or a list item. */
  const addon = (form: Form, name: string) => addons(form).locator("tr, li").filter({ hasText: name }).first();
  /* The state an add-on is in on this plan: the choice that is on, where the
     section offers the choice, else the word printed. */
  const expectState = async (form: Form, name: string, state: "Add-on" | "Included" | "Not sold") => {
    const entry = addon(form, name);
    await expect(entry).toBeVisible();
    if (await entry.getByRole("radio").count()) await expect(entry.getByRole("radio", { name: state, exact: true })).toBeChecked();
    else await expect(entry).toContainText(state === "Not sold" ? /not sold/i : state);
  };

  pending("shows the state and price of each add-on on this plan", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    /* Starter has its own price for fax; everything else is at the add-on's own. */
    await expectState(form, "Paper-free fax", "Add-on");
    await expect(addon(form, "Paper-free fax")).toContainText("$5.60");
    await expect(addon(form, "Call notes")).toContainText("$11.00");
    await expect(addon(form, "International calling pool")).toContainText("$13.80");
    await expect(addon(form, "Texting brand registration")).toContainText(/sold separately|not sold here|Registered on the Numbers page/i);
  });

  pending("says Included and Not sold where the plan is set so", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Sell Essentials");
    await expectState(form, "Call notes", "Included");
    await expectState(form, "Live wallboard", "Not sold");
    await expectState(form, "Paper-free fax", "Add-on");
  });

  pending("tells a stored Add-on setting from no setting at all", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    const fax = (await addon(form, "Paper-free fax").innerText()).replace(/\s+/g, " ");
    const notes = (await addon(form, "Call notes").innerText()).replace(/\s+/g, " ");
    expect(fax).toMatch(/own price/i);
    expect(notes).toMatch(/no setting/i);
  });

  pending("has a way to where the add-ons are changed", NOT_MERGED, async ({ page, office }) => {
    const { form } = await openForm(page, office, "Business Starter");
    await expect(addon(form, "Paper-free fax")).toBeVisible();
    await addons(form).getByRole("button", { name: /add-ons page/i }).or(addons(form).getByRole("link", { name: /add-ons/i })).first().click();
    await expect(page).toHaveURL(/\/add-ons$/);
  });

  pending("saving the plan does not touch the add-ons' settings", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Starter");
    await expect(addon(form, "Paper-free fax")).toBeVisible();
    const sent = await save(form, api);
    expect(sent).not.toHaveProperty("addons");
    expect(sent).not.toHaveProperty("plan_overrides");
    expect(api.count("admin/addon/upsert")).toBe(0);
  });

  pending("a server without the additions: the section shows what it can or says it cannot, and the form still saves", NOT_MERGED, async ({ page, office }) => {
    const { api, form } = await openForm(page, office, "Business Starter", { serverWithoutAdditions: true });
    /* Either the settings read from the add-on list itself, or a sentence that this server does not say. */
    await expect(addons(form)).toContainText(/Paper-free fax|does not send|not sent/i);
    const sent = await save(form, api);
    expect(sent).toMatchObject({ uuid: PLAN.BIZ_STARTER, product_line: "BUSINESS" });
  });
});

test.describe("Plan form - at every width", () => {
  pending("the page never scrolls sideways, nothing is cut off, and Save stays in the window", NOT_MERGED, async ({ page, office }, testInfo) => {
    const { form } = await openForm(page, office, "Business Professional");
    await atEveryWidth(page, office, testInfo, "plan form (new)", {
      clipped: "assert",
      within: "#drawer-example.translate-x-0",
      check: async () => {
        await expect(form.getByRole("button", { name: "Update plan" })).toBeInViewport();
        await expect(form.getByRole("button", { name: "Cancel" })).toBeInViewport();
      },
    });
  });

  pending("on a small laptop (1100 wide, the navigation showing) the form is not under the navigation", NOT_MERGED, async ({ page, office }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    const { form } = await openForm(page, office, "Business Professional");
    await expect(form.getByRole("button", { name: "Update plan" })).toBeInViewport();
    expect(await outOfReach(page, "#drawer-example.translate-x-0")).toEqual([]);
  });
});
