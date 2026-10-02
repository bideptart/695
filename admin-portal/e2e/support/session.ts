import { test as base, expect, type Page } from "@playwright/test";
import { ADMIN, mockApi, ORG_LOGO_LARGE, ORG_LOGO_SMALL, ORG_UUID, refusal, TOKEN, type MockOptions, type Recorder } from "./api-mock";

/*
 * Every test starts as a signed-in administrator, and nobody signs in.
 *
 * HOW THE BACK OFFICE DECIDES SOMEBODY IS SIGNED IN (read from the source):
 *
 *   src/services/redux/store.ts     redux-persist keeps the whole store, less
 *                                   the drawer, in localStorage under the key
 *                                   `persist:root` - each slice a JSON string
 *                                   inside a JSON object.
 *   src/components/Layout/PrivateLayout/PrivateRoute.tsx
 *                                   lets a route through when the `user`
 *                                   slice's `user` carries a token
 *                                   (`access_token`, `token`, `result.token`
 *                                   or `data.result.token`), and then asks
 *                                   for localStorage `organisation_uuid`: with
 *                                   no organisation chosen every route but
 *                                   /organisations is sent there.
 *   src/services/axios/apiInstance.tsx
 *                                   sends that token as `Authorization:
 *                                   Bearer` and the organisation as
 *                                   `X-ORG-ID`. A 401 clears storage and
 *                                   reloads - which is why the mock never
 *                                   answers 401 unless a test asks for it.
 *
 * So the session is two localStorage entries. They are put there as the
 * browser context's storage state - once, before the first document - and not
 * by an init script: an init script runs again on every reload, and would
 * sign somebody back in after the application had signed them out.
 *
 * The values are made up (e2e/support/api-mock.ts). No request is made to get
 * them and the token is good for nothing.
 */

const persisted = JSON.stringify({
  auth: JSON.stringify({ user: null }),
  user: JSON.stringify({
    user: {
      token: TOKEN,
      uuid: ADMIN.uuid,
      first_name: ADMIN.first_name,
      last_name: ADMIN.last_name,
      name: ADMIN.name,
      email: ADMIN.email,
      auth: { role: "super_admin", role_description: "Administrator" },
    },
    userInfo: null,
    showMessagePreview: false,
  }),
  _persist: JSON.stringify({ version: 1, rehydrated: true }),
});

export const signedInState = (origin: string) => ({
  cookies: [],
  origins: [
    {
      origin,
      localStorage: [
        { name: "persist:root", value: persisted },
        { name: "organisation_uuid", value: ORG_UUID },
        { name: "organisation_large_logo", value: ORG_LOGO_LARGE },
        { name: "organisation_small_logo", value: ORG_LOGO_SMALL },
      ],
    },
  ],
});

export const signedOutState = { cookies: [], origins: [] };

export type Office = {
  /** Install the mock (with a scenario) and open a path. */
  open(path: string, options?: MockOptions): Promise<Recorder>;
  /** The recorder of the last `open`. */
  readonly api: Recorder;
  /**
   * A console error this test expects - the browser's own line for a 500 the
   * test asked the mock for, say. Everything else fails the test.
   */
  allowConsole(pattern: RegExp): void;
  /** Console errors so far that nothing allowed. */
  consoleErrors(): string[];
};

/** Fail now - with the list - if anything went where the mock could not answer. */
export const expectNothingEscaped = (office: Office) => {
  expect(office.api.unmocked, "requests the mock was never taught (each was aborted, none reached a server)").toEqual([]);
  expect(office.consoleErrors(), "console errors").toEqual([]);
};

export const test = base.extend<{ office: Office }>({
  storageState: async ({ baseURL }, use) => {
    await use(signedInState(new URL(baseURL || "http://localhost:4173").origin));
  },

  office: async ({ page }, use) => {
    const errors: string[] = [];
    const allowed: RegExp[] = [];
    let recorder: Recorder | null = null;

    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(`uncaught: ${error.message}`));

    const office: Office = {
      async open(path, options = {}) {
        if (recorder) await page.unrouteAll({ behavior: "ignoreErrors" });
        recorder = await mockApi(page, options);
        await page.goto(path);
        return recorder;
      },
      get api() {
        if (!recorder) throw new Error("office.open() has not been called yet");
        return recorder;
      },
      allowConsole: (pattern) => void allowed.push(pattern),
      consoleErrors: () => errors.filter((line) => !allowed.some((pattern) => pattern.test(line))),
    };

    await use(office);

    /* After every test, whatever it asserted: nothing escaped, nothing broke. */
    if (recorder) {
      expect((recorder as Recorder).unmocked, "requests the mock was never taught (each was aborted, none reached a server)").toEqual([]);
    }
    expect(office.consoleErrors(), "console errors during the test").toEqual([]);
  },
});

export { expect };

/** A refusal with the server's own sentence: 422 { success: false, message }. */
export const refusalOf = (message: string, status = 422) => refusal(message, status);

/*
 * A test for behaviour that is NOT in the build yet.
 *
 * It is written against docs/BACK-OFFICE-PLANS.md and declared `fixme`, with
 * the reason, so the suite stays green on today's source and the test is one
 * word away from running when the fix merges.
 *
 * It reads:  pending("what it must do", because("why it does not yet"), async ({ page, office }) => { ... })
 *
 * E2E_FIXME=run turns every one of them into a real test. That is how a build
 * of work in progress is tried: build it, point E2E_DIST at it, run with
 * E2E_FIXME=run, and read which already pass.
 */
/* Called from the spec, so the test is reported at its own line. */
export const pending = (process.env.E2E_FIXME === "run" ? test : test.fixme) as typeof test;

/** Why a pending test is pending - kept on the test as an annotation. */
export const because = (reason: string) => ({ annotation: { type: "pending", description: reason } });

/* ---- finding things on screens that carry no test ids ------------------------- */

/**
 * The input under a label. The portal's TextInput and CustomSelect print their
 * label as a <p>, not a <label for>, so nothing ties the two together for
 * getByLabel; this walks from the words to the control beside them.
 */
export const fieldUnder = (scope: Page | ReturnType<Page["locator"]>, label: string) =>
  scope
    .locator(`xpath=.//p[normalize-space(.)="${label}" or normalize-space(.)="${label}*"]/ancestor::div[1]/following-sibling::div[1]`)
    .first();

export const inputUnder = (scope: Page | ReturnType<Page["locator"]>, label: string) => fieldUnder(scope, label).locator("input, textarea").first();

/** The button of a CustomSelect under a label (it shows the chosen option). */
export const selectUnder = (scope: Page | ReturnType<Page["locator"]>, label: string) => fieldUnder(scope, label).locator("button").first();

/** The side drawer (Widgets/SideDrawer), whichever of its two uses is open. */
export const drawer = (page: Page) => page.locator("#drawer-example.translate-x-0").last();

/** A row of a table on the page (or in a part of it), found by words in it. */
export const rowWith = (scope: Page | ReturnType<Page["locator"]>, words: string | RegExp) => scope.locator("tbody tr").filter({ hasText: words }).first();

/**
 * Open a row's action menu (Widgets/FormSelect as an action dropdown: a
 * three-dot button with no name, last in the row) and choose from it.
 */
export const chooseRowAction = async (row: ReturnType<Page["locator"]>, action: string) => {
  await row.locator("td").last().locator("button").first().click();
  await row.locator('[role="menu"]').first().getByText(action, { exact: true }).click();
};

/**
 * Choose from the actions menu of a row or card (the new lists: a button named
 * "Actions for <name>" and a menu of menu items). The row is brought into view
 * first and given a frame: a menu that closes itself when anything scrolls
 * would otherwise be closed by the scroll that reached its own button.
 */
export const chooseFromMenu = async (page: Page, entry: ReturnType<Page["locator"]>, action: string) => {
  const button = entry.getByRole("button", { name: /actions/i }).first();
  await button.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await button.click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
};

/** The row or card of one thing in a list, by its name - today's tables and the new lists alike. */
export const listEntry = (page: Page, name: string) =>
  page
    .getByRole("main")
    .locator("tbody tr:visible, li:visible")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();

/**
 * Choose a row's action whichever menu the list has: the new one (a button
 * named "Actions for ...") or today's (a three-dot button with no name).
 * For the tests that must hold on both sides of a merge.
 */
export const chooseAction = async (page: Page, name: string, action: string) => {
  const entry = listEntry(page, name);
  await expect(entry).toBeVisible();
  if (await entry.getByRole("button", { name: /actions/i }).count()) return chooseFromMenu(page, entry, action);
  return chooseRowAction(entry, action);
};
