import { isValidElement, type ReactNode } from "react";
import { useDispatch, useSelector } from "react-redux";
import { X } from "lucide-react";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { mayCloseDrawer } from "@/lib/leaveGuard";

/* The side drawer every screen opens its forms in.
 *
 * A column the height of the window: the title bar (3.5rem, when there is a
 * title), then the content, which gets all the height that is left - exactly
 * 100vh - 3.5rem under a title, as it always had - and lays itself out in it
 * (one scroll area of its own, and its buttons docked where they stay seen).
 *
 * The close button is an ordinary icon button inside the panel's top-right
 * corner, named "Close". It used to sit half outside the panel's left edge -
 * half off the screen on a phone. It is still the panel's own first button,
 * and it still asks first when a form in the drawer has something unsaved.
 *
 * A closed drawer waits off the screen, inert and hidden from a screen
 * reader: nothing in it can be reached by Tab or read out - not even Close.
 *
 * ON A PHONE many older forms size their body only from breakpoints of 640px
 * and up, so below that the body had no height and nothing scrolled: the end
 * of the form, Save with it, was cut off. Below 640px the content box
 * scrolls itself when what is in it is taller than the window. And no drawer
 * is narrower than a phone allows (22rem, or the window less 1rem): one
 * opened at "30%" was about 117px wide on a phone. Wider screens are as they
 * were. */

type DrawerConfig = { width?: string; headerClass?: string; titleExtraClass?: string; title?: string };
type DrawerState = { isOpen: boolean; isHeader: boolean; content: ReactNode; dynamicLabel: string | null };
type SideDrawerProps = {
  isOpenProp?: boolean | null;
  isHeaderProp?: boolean | null;
  contentProp?: ReactNode;
  drawerConfigProp?: DrawerConfig | null;
  onClose?: (() => void) | null;
};

/* A screen opened in the drawer brings its title and width as its `drawerConfig` prop. */
const configOf = (content: ReactNode): DrawerConfig | undefined => (isValidElement<{ drawerConfig?: DrawerConfig }>(content) ? content.props.drawerConfig : undefined);

const SideDrawer = ({ isOpenProp = null, isHeaderProp = null, contentProp = null, drawerConfigProp = null, onClose = null }: SideDrawerProps = {}) => {
  const dispatch = useDispatch();
  const { isOpen: isOpenRedux, isHeader: isHeaderRedux, content: contentRedux, dynamicLabel = null } = useSelector((state: { drawer: DrawerState }) => state.drawer);

  const isOpen = isOpenProp !== null ? isOpenProp : isOpenRedux;
  const isHeader = isHeaderProp !== null ? isHeaderProp : isHeaderRedux;
  const content = contentProp !== null ? contentProp : contentRedux;

  const { width = "", headerClass = "", titleExtraClass = "", title = "" } = drawerConfigProp || configOf(content) || {};
  const heading = `${title}${dynamicLabel ? ` (${dynamicLabel})` : ""}`;

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else if (mayCloseDrawer()) {
      /* A form with unsaved changes asks first (lib/leaveGuard). With nothing
         unsaved this closes exactly as it always has. */
      dispatch(setCloseDrawer());
    }
  };

  return (
    <>
      {isHeader && <div className={`fixed inset-0 bg-black/50 z-[50] transition-opacity ${isOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"}`}></div>}
      <div
        id="drawer-example"
        className={`fixed top-0 flex flex-col ${isHeader ? "z-[50]" : "z-[31]"} shadow-lg bg-white ${isOpen ? "translate-x-0 right-0" : "translate-x-full right-[-1rem]"} ${isHeader ? "m-0 h-full" : "xxl:h-[calc(100vh_-_4rem)] xl:h-[calc(100vh_-_3rem)] lg:h-[calc(100vh_-_3rem)] md:h-[calc(100vh_-_3rem)] sm:h-[calc(100vh_-_3rem)] xs:h-[calc(100vh_-_3rem)] transition-transform ease-in-out duration-300 xxl:mt-16 xl:mt-14 lg:mt-12 md:mt-12 sm:mt-12 xs:mt-12 backdrop-blur-md"}`}
        tabIndex={-1}
        aria-labelledby={title ? "drawer-label" : undefined}
        aria-hidden={isOpen ? undefined : true}
        inert={isOpen ? undefined : true}
        style={{
          width: `${width || "calc(100% - 5.2rem)"}`,
          minWidth: "min(calc(100vw - 1rem), 22rem)",
        }}
      >
        {title && (
          <div className={`flex h-14 shrink-0 items-center justify-between py-3 pl-4 pr-14 ${headerClass}`}>
            <h5 id="drawer-label" className={`w-full min-w-0 truncate font-semibold text-secondary ${titleExtraClass}`} title={heading}>
              {heading}
            </h5>
          </div>
        )}
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close"
          title="Close"
          className="absolute right-2.5 top-2.5 z-20 grid h-9 w-9 place-items-center rounded-lg text-grey-800 outline-none transition-colors hover:bg-grey-300 hover:text-secondary focus-visible:ring-2 focus-visible:ring-primary/50 motion-reduce:transition-none"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="min-h-0 flex-1 max-sm:overflow-y-auto max-sm:overscroll-contain">{content}</div>
      </div>
    </>
  );
};

export default SideDrawer;
