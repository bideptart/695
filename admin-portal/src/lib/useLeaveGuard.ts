/* A screen's side of "you have changes that are not saved".
 *
 * While `question` is a sentence the screen has something to lose: every way
 * out of it asks that sentence first (lib/leaveGuard says who asks), and the
 * browser itself asks before the window is closed or reloaded. With `null`
 * there is nothing to lose and nothing is asked. A form in the side drawer
 * says so (`"drawer"`): closing the drawer asks about it and not about the
 * page underneath.
 */
import { useEffect } from "react";
import { setLeaveGuard, type Where } from "./leaveGuard";

export const useLeaveGuard = (question: string | null, where: Where = "page"): void => {
  useEffect(() => {
    if (question === null) return undefined;
    const remove = setLeaveGuard(() => question, where);
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      remove();
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [question, where]);
};
