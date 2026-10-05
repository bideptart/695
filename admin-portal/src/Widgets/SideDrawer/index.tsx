//@ts-nocheck
import { useDispatch, useSelector } from "react-redux";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { X } from "lucide-react";
import { mayCloseDrawer } from "@/lib/leaveGuard";

const SideDrawer = ({ isOpenProp = null, isHeaderProp = null, contentProp = null, drawerConfigProp = null, onClose = null } = {}) => {
  const dispatch = useDispatch();
  const { isOpen: isOpenRedux, isHeader: isHeaderRedux, content: contentRedux, dynamicLabel = null } = useSelector(({ drawer }) => drawer);

  const isOpen = isOpenProp !== null ? isOpenProp : isOpenRedux;
  const isHeader = isHeaderProp !== null ? isHeaderProp : isHeaderRedux;
  const content = contentProp !== null ? contentProp : contentRedux;

  const { width = "", headerClass = "", titleExtraClass = "", title = "" } = drawerConfigProp || content?.props?.drawerConfig || {};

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
        className={`fixed top-0 ${isHeader ? "z-[50]" : "z-[31]"} shadow-lg bg-white ${isOpen ? "translate-x-0 right-0" : "translate-x-full right-[-1rem]"} ${isHeader ? "m-0 h-full" : "xxl:h-[calc(100vh_-_4rem)] xl:h-[calc(100vh_-_3rem)] lg:h-[calc(100vh_-_3rem)] md:h-[calc(100vh_-_3rem)] sm:h-[calc(100vh_-_3rem)] xs:h-[calc(100vh_-_3rem)] transition-transform ease-in-out duration-300 xxl:mt-16 xl:mt-14 lg:mt-12 md:mt-12 sm:mt-12 xs:mt-12 backdrop-blur-md"}`}
        tabIndex="-1"
        aria-labelledby="drawer-label"
        /* Closed, the panel waits off the screen: nothing in it can be
           reached by the keyboard or read out - not even its close button. */
        aria-hidden={isOpen ? undefined : true}
        inert={isOpen ? undefined : true}
        style={{
          width: `${width || "calc(100% - 5.2rem)"}`,
        }}
      >
        {/* The heading row, always 3.5rem: the title, when there is one, and
            room on the right for the close button - which sits inside the
            panel's top-right corner, where it can be reached on a phone. It
            used to hang half outside the panel's left edge, off the screen at
            390 px. It is still the panel's own first button (the tests find
            it so), and the content below is the rest of the height, as before. */}
        <div className={`flex h-14 items-center pl-3 pr-14 ${headerClass}`}>
          {title ? (
            <h5 id="drawer-label" className={`min-w-0 truncate font-semibold text-secondary ${titleExtraClass}`}>
              {title} {dynamicLabel ? `(${dynamicLabel})` : ""}
            </h5>
          ) : null}
        </div>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close"
          title="Close"
          className="absolute right-2 top-2.5 z-[2] grid h-9 w-9 place-items-center rounded-lg text-grey-700 outline-none transition-colors hover:bg-[#f2f5f9] hover:text-secondary focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none"
        >
          <X className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
        </button>
        <div className="h-[calc(100vh_-_3.5rem)]">{content}</div>
      </div>
    </>
  );
};

export default SideDrawer;
