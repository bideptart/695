/* The one route blocker of the back office.
 *
 * A screen with unsaved changes registers a guard (lib/leaveGuard). The
 * things that close a screen ask that guard themselves - the drawer's close
 * button, Cancel, a link in the navigation, sign-out. What is left is a
 * change of page nobody asked about: the browser's Back and Forward, and any
 * link or redirect that does not know about the guard. This stops such a
 * change while something is unsaved, asks the screen's own question, and
 * either lets it through - closing the drawer, so that "leave" leaves - or
 * puts the person back where they were, with their changes.
 *
 * The router supports one blocker at a time, so it is mounted once, by the
 * private layout, and the screens do not bring their own.
 */
import { useEffect } from "react";
import { useDispatch } from "react-redux";
import { useBlocker, type BlockerFunction } from "react-router";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { blocksLeaving, mayLeave } from "@/lib/leaveGuard";

/* A change of the address on the same page (a filter, a tab) is not leaving. */
const leavesThePage: BlockerFunction = ({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname && blocksLeaving();

const LeaveBlocker = () => {
  const dispatch = useDispatch();
  const blocker = useBlocker(leavesThePage);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (mayLeave()) {
      dispatch(setCloseDrawer());
      blocker.proceed();
    } else {
      blocker.reset();
    }
  }, [blocker, dispatch]);
  return null;
};

export default LeaveBlocker;
