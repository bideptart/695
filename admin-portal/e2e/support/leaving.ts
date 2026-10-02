import type { Page } from "@playwright/test";

/*
 * The ways out of a screen, and the question the browser is asked on the way.
 *
 * A form in the side drawer lies over a backdrop: the navigation and the
 * header are under it and the mouse cannot reach them. The keyboard can, so
 * that is how these follow a link, sign out and press the logo - the same
 * click handlers, whatever is drawn on top.
 */

/** Answer the browser's own question ONCE, and keep what it asked. */
export const answer = (page: Page, accept: boolean) => {
  const asked: string[] = [];
  page.once("dialog", (dialog) => {
    asked.push(dialog.message());
    void (accept ? dialog.accept() : dialog.dismiss());
  });
  return asked;
};

/** Say No to every question from here on, and keep each one. */
export const refuseAll = (page: Page) => {
  const asked: string[] = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog.message());
    void dialog.dismiss();
  });
  return asked;
};

/** A link of the left navigation, followed by the keyboard. */
export const followLink = async (page: Page, name: string) => {
  await page.locator("aside").getByRole("link", { name, exact: true }).focus();
  await page.keyboard.press("Enter");
};

/** Sign out from the header's menu, by the keyboard. */
export const signOut = async (page: Page) => {
  const profile = page.getByRole("banner").locator('button[aria-haspopup="menu"]');
  if ((await profile.getAttribute("aria-expanded")) !== "true") {
    await profile.focus();
    await page.keyboard.press("Enter");
  }
  await page.getByRole("menuitem", { name: "Logout" }).focus();
  await page.keyboard.press("Enter");
};

/** The logo in the header's corner, which goes back to the organisations. */
export const pressLogo = async (page: Page) => {
  await page.getByRole("banner").getByTitle("Back to Organisations").focus();
  await page.keyboard.press("Enter");
};

/** Whether the session the test started with is still in the browser. */
export const stillSignedIn = (page: Page) =>
  page.evaluate(() => Boolean(localStorage.getItem("organisation_uuid")) && /"token\\?":/.test(localStorage.getItem("persist:root") || ""));
