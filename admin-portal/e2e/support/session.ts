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
  /**
   * Change the scenario under a screen that is already open, without leaving
   * it: from here on the application's requests are answered by a new mock
   * (a new world, and a new recorder - which is what this gives back).
   */
  remock(options?: MockOptions): Promise<Recorder>;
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
    /* Every mock this test installed. A later one is laid OVER the earlier
       ones - Playwright asks the newest route first - and the earlier are
       never taken away: taking a mock away while the application is alive
       leaves a moment in which a request of its goes unanswered by anybody. */
    const recorders: Recorder[] = [];

    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(`uncaught: ${error.message}`));

    const office: Office = {
      async open(path, options = {}) {
        recorder = await mockApi(page, options);
        recorders.push(recorder);
        await page.goto(path);
        return recorder;
      },
      async remock(options = {}) {
        recorder = await mockApi(page, options);
        recorders.push(recorder);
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
    expect(
      recorders.flatMap((entry) => entry.unmocked),
      "requests the mock was never taught (each was aborted, none reached a server)",
    ).toEqual([]);
    expect(office.consoleErrors(), "console errors during the test").toEqual([]);
  },
});

export { expect };

/** A refusal with the server's own sentence: 422 { success: false, message }. */
export const refusalOf = (message: string, status = 422) => refusal(message, status);

/*
 * A test that fails on purpose: a DEFECT in the source as it stands, written
 * as the test of the correct behaviour and declared `fixme` with the defect
 * named - so the suite is green, the defect is on the record in the place
 * that will notice when it is fixed, and turning the test on is one word.
 *
 * It reads:  pending("what it must do", because("DEFECT: what it does instead"), async ({ page, office }) => { ... })
 *
 * E2E_FIXME=run turns every one of them into a real test: a fix is checked by
 * running with it and seeing the pending test pass - then `pending` becomes
 * `test`. The same switch tries the specs on work that is not merged yet
 * (e2e/try.sh).
 */
/* Called from the spec, so the test is reported at its own line. */
export const pending = (process.env.E2E_FIXME === "run" ? test : test.fixme) as typeof test;

/** Why a pending test is pending - kept on the test as an annotation. */
export const because = (reason: string) => ({ annotation: { type: "pending", description: reason } });

/* ---- finding things on screens that carry no test ids ------------------------- */

/** The side drawer (Widgets/SideDrawer), whichever of its two uses is open. */
export const drawer = (page: Page) => page.locator("#drawer-example.translate-x-0").last();

/**
 * Everything a row, a card or a cell says: what is printed on it and its
 * tooltips. The compact lists keep a first line in sight and the rest of the
 * sentence in a tooltip; a test that asks "is it said at all" reads both, and
 * one that asks "is it in sight" reads the text alone.
 */
export const saysAnywhere = (entry: ReturnType<Page["locator"]>) =>
  entry.evaluate((el) =>
    [el.textContent || "", el.getAttribute("title") || "", ...Array.from(el.querySelectorAll("[title]")).map((node) => node.getAttribute("title") || "")].join(" | "),
  );

/**
 * The product line a plan is listed under on the Plans list: the heading row
 * of its group in the table (since a39c2a7d the line is said once, above its
 * plans), or the line under its name on a card.
 */
export const planLineOnList = (entry: ReturnType<Page["locator"]>) =>
  entry.evaluate((el) => {
    if (el.tagName === "LI") return (el.querySelector("button + span")?.textContent || "").split(" · ")[0].trim();
    const heading = el.closest("tbody")?.querySelector("th[scope='colgroup']");
    return (heading?.textContent || "").split(" · ")[0].trim();
  });

/** A row of a table on the page (or in a part of it), found by words in it. */
export const rowWith = (scope: Page | ReturnType<Page["locator"]>, words: string | RegExp) => scope.locator("tbody tr").filter({ hasText: words }).first();

/**
 * Choose from the actions menu of a row or card (a button named "Actions for
 * <name>" and a menu of menu items). The row is brought into view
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
