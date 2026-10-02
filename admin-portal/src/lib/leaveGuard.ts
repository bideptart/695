/* "You have changes that are not saved" - asked before a drawer is closed or
 * a page is left, by whoever holds the changes.
 *
 * A screen with unsaved changes registers a guard: a function that answers
 * with the question to ask ("3 add-on settings are not saved. Leave without
 * saving them?") or null when there is nothing to lose. Whatever is about to
 * close the screen asks `mayLeave()` first. One guard at a time: the screen
 * that is open.
 *
 * It is kept out of React so the side drawer - which the screens do not own -
 * can ask it with one line.
 */

type Guard = () => string | null;

let guard: Guard | null = null;

/** Registers the open screen's guard. The answer is the function that takes
    it away again - and only if it is still the one registered. */
export const setLeaveGuard = (next: Guard): (() => void) => {
  guard = next;
  return () => {
    if (guard === next) guard = null;
  };
};

/** The question to ask before leaving, or null when nothing would be lost. */
export const leaveQuestion = (): string | null => (guard ? guard() : null);

/** Whether to go ahead: true when nothing is unsaved, else what the person
    answers. `ask` is the browser's own confirm unless one is given. */
export const mayLeave = (ask: (question: string) => boolean = (question) => window.confirm(question)): boolean => {
  const question = leaveQuestion();
  return question === null || ask(question);
};
