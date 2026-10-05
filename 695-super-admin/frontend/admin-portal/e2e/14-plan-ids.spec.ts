import { ADDON, COMPANY, NOT_A_GUID, PLAN, type Setting } from "./support/api-mock";
import { chooseFromMenu, drawer, expect, test, type Office } from "./support/session";

/*
 * A plan's id is an opaque key.
 *
 * Three live plans - the ones most companies are on - have ids with the shape
 * of a GUID and letters outside hex. The server takes an id as any 1 to 64 of
 * [A-Za-z0-9_-]. A screen that checks an id as a GUID, tidies it, trims it or
 * changes its case sends something the server does not know, or refuses to
 * send at all.
 *
 * Two of the mock's plans are such plans: Business Professional (the plan most
 * of the mock's companies are on) and Support Essentials. Each test here does
 * one thing to one of them and holds the request to the id, letter for letter
 * - and then reads every request the screen made and checks that the id never
 * appears in any other spelling.
 */

type Page = import("@playwright/test").Page;
type Api = Awaited<ReturnType<Office["open"]>>;

const PRO = "a7c0e1d2-f3g4-5678-h9j0-12345678wxyz";
const SUPPORT = "k1m2n3p4-q5r6-7890-s1t2-uvw345678xyz";

const entry = (page: Page, name: string) =>
  page
    .getByRole("main")
    .locator("tbody tr:visible, li:visible")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();

/** Every spelling of the id in everything that was sent: only the exact one may be there. */
const expectNoOtherSpelling = (api: Api, id: string) => {
  const sent = JSON.stringify(api.calls.map((call) => [call.path, call.query, call.body]));
  const loose = new RegExp(id.replace(/-/g, "[-_ ]?"), "gi");
  const spellings = [...new Set(sent.match(loose) || [])];
  expect(spellings, `every spelling of ${id} in what was sent`).toEqual([id]);
};

test.describe("The mock's plans", () => {
  test("two have ids that are not GUIDs, and one of them is the plan most companies are on", async () => {
    const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect([...NOT_A_GUID]).toEqual([PRO, SUPPORT]);
    for (const id of NOT_A_GUID) {
      expect(guid.test(id), `${id} is not a GUID`).toBe(false);
      expect(/^[0-9a-z]{8}-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{12}$/.test(id), `${id} has the shape of one`).toBe(true);
    }
    expect(PLAN.BIZ_PRO).toBe(PRO);
    expect(PLAN.CX_ESSENTIALS).toBe(SUPPORT);
  });
});

for (const [name, id] of [
  ["Business Professional", PRO],
  ["Support Essentials", SUPPORT],
] as const) {
  test.describe(`${name} (${id})`, () => {
    test("deactivate and activate: the id is in the address as it is", async ({ page, office }) => {
      const api = await office.open("/plans");
      await expect(entry(page, name)).toBeVisible();
      await chooseFromMenu(page, entry(page, name), "Deactivate");
      await page.getByRole("button", { name: "Deactivate", exact: true }).click();
      await expect.poll(() => api.count("admin/plan/change-status")).toBe(1);
      expect(api.to("admin/plan/change-status")[0]).toMatchObject({ method: "PUT", path: `admin/plan/change-status/${id}/D` });
      await expect(entry(page, name)).toContainText("Deactivated");

      await chooseFromMenu(page, entry(page, name), "Activate");
      await page.getByRole("button", { name: "Activate", exact: true }).click();
      await expect.poll(() => api.count("admin/plan/change-status")).toBe(2);
      expect(api.to("admin/plan/change-status")[1].path).toBe(`admin/plan/change-status/${id}/A`);
      expectNoOtherSpelling(api, id);
    });

    test("edit and save: the id is in the body as it is", async ({ page, office }) => {
      const api = await office.open("/plans");
      await expect(entry(page, name)).toBeVisible();
      await chooseFromMenu(page, entry(page, name), "Edit");
      const form = drawer(page);
      await expect(form.locator('input[name="plan_name"]')).toHaveValue(name);
      await form.getByRole("button", { name: "Update plan" }).click();
      await expect.poll(() => api.count("admin/plan/create")).toBe(1);
      expect(api.lastBody("admin/plan/create")!.uuid).toBe(id);
      expectNoOtherSpelling(api, id);
    });

    test("its name opens its details at an address that carries the id as it is", async ({ page, office }) => {
      await office.open("/plans");
      await expect(entry(page, name)).toBeVisible();
      await entry(page, name).getByRole("button", { name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/company-plan-details/${id}$`));
      await expect(page.getByRole("main").getByText(name).first()).toBeVisible();
    });

    test("the plan form's add-ons: a row saved for it names it as it is", async ({ page, office }) => {
      const api = await office.open("/plans");
      await expect(entry(page, name)).toBeVisible();
      await chooseFromMenu(page, entry(page, name), "Edit");
      const form = drawer(page);
      const wallboard = form.getByRole("radiogroup", { name: `How ${name} sells Live wallboard`, exact: true });
      await wallboard.scrollIntoViewIfNeeded();
      await wallboard.locator("label").filter({ hasText: /^Not sold$/ }).click();
      await form.getByRole("button", { name: /^Save 1 add-on setting$/ }).click();
      await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
      const sent = api.lastBody("admin/addon/upsert")!;
      expect(sent.uuid).toBe(ADDON.WALLBOARD);
      expect((sent.plan_overrides as Setting[]).find((setting) => setting.state === "NOT_AVAILABLE" && setting.plan_uuid === id)).toEqual({ plan_uuid: id, state: "NOT_AVAILABLE", override_price: null });
      expectNoOtherSpelling(api, id);
    });

    test("the add-on form's table: a setting saved for it names it as it is", async ({ page, office }) => {
      const api = await office.open("/add-ons");
      await expect(entry(page, "International calling pool")).toBeVisible();
      await chooseFromMenu(page, entry(page, "International calling pool"), "Edit");
      const form = drawer(page);
      const row = form.getByRole("listitem").filter({ hasText: name }).first();
      await row.scrollIntoViewIfNeeded();
      await row.locator("label").filter({ hasText: /^Included$/ }).click();
      await form.getByRole("button", { name: "Update add-on" }).click();
      await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
      expect(api.lastBody("admin/addon/upsert")!.plan_overrides).toEqual([{ plan_uuid: id, state: "INCLUDED", override_price: null }]);
      expectNoOtherSpelling(api, id);
    });

    test("the Add-ons by plan grid: a cell saved for it names it as it is", async ({ page, office }) => {
      const api = await office.open("/add-ons");
      await page.getByRole("main").getByRole("tab", { name: "Add-ons by plan" }).click();
      const cell = page.getByRole("main").getByRole("radiogroup", { name: `How ${name} sells International calling pool`, exact: true });
      await cell.scrollIntoViewIfNeeded();
      await cell.locator("label").filter({ hasText: /^Not sold$/ }).click();
      await page.getByRole("main").getByRole("button", { name: "Save 1 change" }).click();
      await expect.poll(() => api.count("admin/addon/upsert")).toBe(1);
      expect(api.lastBody("admin/addon/upsert")!.plan_overrides).toEqual([{ plan_uuid: id, state: "NOT_AVAILABLE", override_price: null }]);
      expectNoOtherSpelling(api, id);
    });

    test("a company moved onto it: plan_uuid is the id as it is, with the seats and the reason", async ({ page, office }) => {
      const api = await office.open("/companies");
      await page.getByRole("main").locator("tbody tr").filter({ hasText: "Dune Outbound" }).getByRole("button", { name: "Manage" }).click();
      const manage = drawer(page);
      await manage.getByRole("button", { name: "Plan", exact: true }).click();
      const option = manage.getByRole("radiogroup").first().getByRole("listitem").filter({ hasText: name }).first();
      await option.scrollIntoViewIfNeeded();
      await option.getByRole("radio").check();
      await manage.getByPlaceholder("Reason for this change").fill("Renewed on another plan");
      await manage.getByRole("button", { name: "Change plan" }).click();
      await manage.getByRole("button", { name: "Change plan" }).click();
      await expect.poll(() => api.count("admin/company-ops/plan")).toBe(1);
      expect(api.lastBody("admin/company-ops/plan")).toEqual({ uuid: COMPANY.DUNE, plan_uuid: id, licenses: 8, reason: "Renewed on another plan" });
      expectNoOtherSpelling(api, id);
    });
  });
}
