import { expect, test, type Page } from '@playwright/test';
import { FAX_LINE, mockApi, signedIn } from './support/api-mock';

/*
 * The fax screens, at the sizes people actually open them on.
 *
 * Every journey before this one runs at one desktop size and asks "does the
 * flow work". None asks "can you reach it": a Send button pushed below the
 * fold of a phone, a dialog taller than the screen with no way to scroll, a
 * thread that grows the page instead of scrolling inside itself. Those were
 * found by rendering the screens, not by reading them, so they are checked the
 * same way.
 *
 * What is asserted is geometry, not appearance:
 *   - the page never scrolls sideways
 *   - a long list scrolls inside its own column, and the page behind it does not
 *   - the control you need next is inside the window
 *   - a dialog fits the window, or scrolls inside it
 */

const SIZES = [
  { name: 'small phone', width: 360, height: 640 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'small laptop', width: 1024, height: 768 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'desktop', width: 1920, height: 1080 },
] as const;

/** FAX_SHOTS=<dir> keeps a picture of every screen at every size, for a person to look at. */
const shot = async (page: Page, name: string) => {
  if (!process.env.FAX_SHOTS) return;
  const size = page.viewportSize();
  await page.screenshot({ path: `${process.env.FAX_SHOTS}/${size?.width}x${size?.height}-${name}.png`, fullPage: name === 'people' });
};

/** Wider than the window? Returns how far, in pixels (0 when it fits). */
const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));

/** The page behind an app screen should not scroll: its columns do. */
const pageScrollsVertically = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight > 1);

/** Is the element wholly inside the window? */
const insideWindow = async (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= window.innerHeight + 1 && r.right <= window.innerWidth + 1;
  });

/** Can the element scroll its own content, and does it stop at the window? */
const scrollsInside = async (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const style = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      overflowY: style.overflowY,
      taller: el.scrollHeight - el.clientHeight > 1,
      endsInWindow: r.bottom <= window.innerHeight + 1,
    };
  });

const openInbox = async (page: Page, fax: Parameters<typeof mockApi>[1] extends infer O ? (O extends { fax?: infer F } ? F : never) : never) => {
  await mockApi(page, { fax });
  await signedIn(page);
  await page.goto('/inbox');
  await expect(page.getByText('Fax number')).toBeVisible();
};

for (const size of SIZES) {
  test.describe(`fax on a ${size.name} (${size.width}x${size.height})`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });
    const compact = size.width < 1280;

    test('the conversation list scrolls inside its column', async ({ page }) => {
      await openInbox(page, { threads: 40, faxesPerThread: 4 });
      await expect(page.locator('.mcm-row').first()).toBeVisible();
      await shot(page, 'list');

      expect(await sidewaysOverflow(page), 'the page scrolls sideways').toBe(0);
      expect(await pageScrollsVertically(page), 'the page itself scrolls; the list should').toBe(false);

      /* Forty conversations do not fit any of these windows, so the last one is
         only reachable if the list itself scrolls. */
      const last = page.locator('.mcm-row').last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      expect(await pageScrollsVertically(page), 'reaching the last conversation scrolled the page').toBe(false);
    });

    test('a long thread scrolls inside itself and the header stays put', async ({ page }) => {
      await openInbox(page, { threads: 6, faxesPerThread: 24 });
      await page.locator('.mcm-row').first().click();
      await expect(page.locator('.mcm-thread')).toBeVisible();
      await expect(page.locator('.mcm-bub').first()).toBeVisible();
      await shot(page, 'thread');

      expect(await sidewaysOverflow(page), 'the page scrolls sideways').toBe(0);
      expect(await pageScrollsVertically(page), 'the page itself scrolls; the thread should').toBe(false);

      const thread = await scrollsInside(page, '.mcm-thread');
      expect(['auto', 'scroll'], `the thread cannot scroll (overflow-y: ${thread.overflowY})`).toContain(thread.overflowY);
      expect(thread.taller, '24 faxes should not fit; the thread is not being constrained').toBe(true);
      expect(thread.endsInWindow, 'the thread runs past the bottom of the window').toBe(true);

      /* Scroll to the oldest fax: the header, with its back and refresh
         controls, must still be there. */
      await page.locator('.mcm-thread').evaluate((el) => { el.scrollTop = 0; });
      expect(await insideWindow(page, '.mcm-thread-head'), 'the thread header scrolled away').toBe(true);

      /* Who the thread is with has to be readable at every size. On a phone the
         "From" chip used to take the whole row and the number was squeezed to
         nothing. */
      const number = page.locator('.mcm-thread-head .mcm-thread-num .mcm-num').first();
      await expect(number).toBeVisible();
      const shown = await number.evaluate((el) => ({ clipped: el.scrollWidth - el.clientWidth > 1, width: el.getBoundingClientRect().width }));
      expect(shown.width, 'the other party\'s number has no room in the header').toBeGreaterThan(80);
      expect(shown.clipped, 'the other party\'s number is cut off').toBe(false);
      const fromChip = page.locator('.mcm-thread-head .mcm-chip');
      /* Not asserted at exactly 1024: that is the breakpoint itself, and which
         side it falls on depends on the scrollbar. */
      if (size.width < 1024) await expect(fromChip).toBeHidden();
      else if (size.width > 1024) await expect(fromChip).toBeVisible();
      if (compact) {
        await expect(page.getByRole('button', { name: 'Back to fax conversations' })).toBeVisible();
      }

      /* No bubble is wider than the thread it sits in - the long file name. */
      const widest = await page.evaluate(() => {
        const thread = document.querySelector('.mcm-thread')!.getBoundingClientRect();
        return Math.max(...[...document.querySelectorAll('.mcm-bub')].map((b) => b.getBoundingClientRect().right - thread.right));
      });
      expect(widest, 'a fax bubble is wider than the thread').toBeLessThanOrEqual(1);
    });

    test('the newest fax is not hidden behind the "New fax" button', async ({ page }) => {
      await openInbox(page, { threads: 3, faxesPerThread: 24 });
      await page.locator('.mcm-row').first().click();
      await expect(page.locator('.mcm-bub').first()).toBeVisible();
      await page.locator('.mcm-thread').evaluate((el) => { el.scrollTop = el.scrollHeight; });

      const overlap = await page.evaluate(() => {
        const button = document.querySelector('button[title="Send new fax"]')!.getBoundingClientRect();
        const bubbles = [...document.querySelectorAll('.mcm-bub')];
        const last = bubbles[bubbles.length - 1].getBoundingClientRect();
        const w = Math.min(button.right, last.right) - Math.max(button.left, last.left);
        const h = Math.min(button.bottom, last.bottom) - Math.max(button.top, last.top);
        return w > 0 && h > 0 ? Math.round(w * h) : 0;
      });
      expect(overlap, 'the floating button covers part of the newest fax').toBe(0);
    });

    test('the composer keeps Send inside the window', async ({ page }) => {
      await openInbox(page, { threads: 3, faxesPerThread: 4 });
      /* Scoped to the inbox column: on a wide window the app header has a
         "New" of its own. */
      await page.locator('.mcm-col-head').getByRole('button', { name: 'New', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Send New Fax' }).click();
      await expect(page.getByText('New fax', { exact: true })).toBeVisible();

      expect(await sidewaysOverflow(page), 'the page scrolls sideways').toBe(0);
      await expect(page.getByRole('button', { name: 'Send Fax' })).toBeInViewport();
      await expect(page.getByRole('button', { name: 'Cancel' })).toBeInViewport();
      await expect(page.getByRole('button', { name: 'Close new fax' })).toBeInViewport();
      /* The From line shows the fax number in full, and its flag once. */
      await expect(page.locator('.mcm-addr').first()).toContainText(FAX_LINE);
      /* Flags are emoji here (src/components/flag), so they are counted in the text. */
      const flags = await page.locator('.mcm-addr').first().evaluate(
        (el) => ((el as HTMLElement).innerText.match(/[\u{1F1E6}-\u{1F1FF}]{2}/gu) || []).length,
      );
      expect(flags, 'the From line should show the flag once').toBe(1);

      await page.locator('#fax-file-upload').setInputFiles({
        name: 'A rather long file name for a scanned contract, version three.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 3/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'),
      });
      await expect(page.locator('.mcm-doc')).toBeVisible();
      await shot(page, 'composer');
      expect(await sidewaysOverflow(page), 'attaching a long file name made the page scroll sideways').toBe(0);
      await expect(page.getByRole('button', { name: 'Send Fax' })).toBeInViewport();
      expect(await insideWindow(page, '.mcm-doc'), 'the attached document card runs out of the window').toBe(true);
    });

    test('"Add a fax line" fits the window and its button can be reached', async ({ page }) => {
      await mockApi(page, { fax: { numbersOnOffer: 12 } });
      await signedIn(page);
      await page.goto('/admin-settings/people');
      await expect(page.getByText('Grace Hopper').first()).toBeVisible();
      await shot(page, 'people');
      expect(await sidewaysOverflow(page), 'the People page scrolls sideways').toBe(0);

      await page.getByRole('button', { name: /actions for Grace Hopper/i }).click();
      await page.getByRole('menuitem', { name: 'Add a fax line' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText('Add a fax line')).toBeVisible();
      await expect(dialog.getByRole('button', { name: /^\+1212555/ }).first()).toBeVisible();
      await shot(page, 'dialog');

      const box = await dialog.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return {
          fits: r.top >= -1 && r.left >= -1 && r.bottom <= window.innerHeight + 1 && r.right <= window.innerWidth + 1,
          scrolls: ['auto', 'scroll'].includes(style.overflowY) && el.scrollHeight - el.clientHeight > 1,
          overflowsItself: el.scrollHeight - el.clientHeight > 1,
          overflowY: style.overflowY,
        };
      });
      expect(box.fits, 'the dialog is larger than the window').toBe(true);
      if (box.overflowsItself) {
        expect(box.scrolls, `the dialog's content is cut off and it cannot scroll (overflow-y: ${box.overflowY})`).toBe(true);
      }

      await dialog.getByRole('button', { name: /^\+1212555/ }).first().click();
      const proceed = dialog.getByRole('button', { name: 'Continue to payment' });
      await proceed.scrollIntoViewIfNeeded();
      await expect(proceed).toBeInViewport();
      await expect(proceed).toBeEnabled();
      await expect(dialog.getByText('Due today')).toBeVisible();
      expect(await sidewaysOverflow(page), 'the dialog made the page scroll sideways').toBe(0);
    });
  });
}
