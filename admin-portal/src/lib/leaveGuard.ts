/* "You have changes that are not saved" - asked before a drawer is closed or
 * a page is left, by whoever holds the changes.
 *
 * A screen with unsaved changes registers a guard: a function that answers
 * with the question to ask ("3 add-on settings are not saved. Leave without
 * saving them?") or null when there is nothing to lose. Whatever is about to
 * close the screen asks `mayLeave()` first: the side drawer's close button, a
 * form's Cancel, a link in the navigation, sign-out. A change of page that
 * nobody asked about - the browser's Back, a link somewhere else - is stopped
 * by the one route blocker (Widgets/SideDrawer/LeaveBlocker), which asks the
 * same question.
 *
 * Guards stack, and each says where its screen is: a form in the side drawer,
 * or the page underneath. Closing the drawer asks only about what is in the
 * drawer (`mayCloseDrawer`) - the page under it stays, with its own changes.
 * Leaving the page asks about everything that would be lost, the newest
 * screen first (`mayLeave`).
 *
 * It is kept out of React so the side drawer and the navigation - which the
 * screens do not own - can ask it with one line.
 */

type Guard = () => string | null;
export type Where = "page" | "drawer";

const guards: { guard: Guard; where: Where }[] = [];

/** Registers a screen's guard. The answer is the function that takes it away
    again - that one, whichever others have come and gone since. */
export const setLeaveGuard = (next: Guard, where: Where = "page"): (() => void) => {
  const entry = { guard: next, where };
  guards.push(entry);
  return () => {
    const at = guards.indexOf(entry);
    if (at !== -1) guards.splice(at, 1);
  };
};

/** Every question there is to ask, the newest screen's first; with `where`,
    only that part's. Empty when nothing would be lost. */
export const leaveQuestions = (where?: Where): string[] => {
  const questions: string[] = [];
  for (let at = guards.length - 1; at >= 0; at -= 1) {
    if (where && guards[at].where !== where) continue;
    const question = guards[at].guard();
    if (question !== null) questions.push(question);
  }
  return questions;
};

/** The first question to ask before leaving, or null when nothing would be
    lost. */
export const leaveQuestion = (where?: Where): string | null => leaveQuestions(where)[0] ?? null;

type Ask = (question: string) => boolean;
const confirmInTheBrowser: Ask = (question) => window.confirm(question);

/* When somebody last answered "yes, leave". The click that asked is the same
   click that then changes the page, and the route blocker must not ask the
   same person the same question a second time for it. */
let agreedAt = Number.NEGATIVE_INFINITY;
export const AGREED_FOR_MS = 500;

/** Whether to leave the page: true when nothing is unsaved, else what the
    person answers - to every screen's question in turn, and one "no" stays.
    `ask` is the browser's own confirm unless one is given. */
export const mayLeave = (ask: Ask = confirmInTheBrowser, now: number = Date.now()): boolean => {
  const questions = leaveQuestions();
  if (questions.length === 0) return true;
  if (!questions.every((question) => ask(question))) return false;
  agreedAt = now;
  return true;
};

/** Whether to close the side drawer: asks only about what is in the drawer.
    The page under it is not being left. `except` is a question not to ask -
    a form that is about to SAVE its own changes does not ask about them,
    only about what the save leaves behind. */
export const mayCloseDrawer = (ask: Ask = confirmInTheBrowser, except: string | null = null): boolean =>
  leaveQuestions("drawer")
    .filter((question) => question !== except)
    .every((question) => ask(question));

/** For the route blocker: whether a change of page has to be stopped and
    asked about - something is unsaved, and nobody has just agreed to leave
    it. */
export const blocksLeaving = (now: number = Date.now()): boolean => leaveQuestion() !== null && now - agreedAt > AGREED_FOR_MS;
