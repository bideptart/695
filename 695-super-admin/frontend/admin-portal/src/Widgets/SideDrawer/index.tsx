//@ts-nocheck
import { useDispatch, useSelector } from "react-redux";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { CloseIcon } from "@/assets/Icons";
import { mayCloseDrawer } from "@/lib/leaveGuard";

const SideDrawer = ({ isOpenProp = null, isHeaderProp = null, contentProp = null, drawerConfigProp = null, onClose = null } = {}) => {
  const dispatch = useDispatch();
  const { isOpen: isOpenRedux, isHeader: isHeaderRedux, content: contentRedux, dynamicLabel = null } = useSelector(({ drawer }) => drawer);

  const isOpen = isOpenProp !== null ? isOpenProp : isOpenRedux;
  const isHeader = isHeaderProp !== null ? isHeaderProp : isHeaderRedux;
  const content = contentProp !== null ? contentProp : contentRedux;

  const { width = "", headerClass = "", titleExtraClass = "", title = "", headerIconClass = "h-6 w-6 text-white bg-red border rounded-full" } = drawerConfigProp || content?.props?.drawerConfig || {};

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
        style={{
          width: `${width || "calc(100% - 5.2rem)"}`,
        }}
      >
        {title && (
          <div className={`flex items-center justify-between p-3 h-14 ${headerClass}`}>
            <h5 id="drawer-label" className={`font-semibold text-secondary w-full ${titleExtraClass}`}>
              {title} {dynamicLabel ? `(${dynamicLabel})` : ""}
            </h5>
          </div>
        )}
        <button onClick={handleClose} className={`p-2 text-white rounded-full flex absolute left-[-.8rem] hover:bg-red/80 ${headerIconClass} ${isHeader ? "top-0" : "top-0"}`}>
          <CloseIcon className="h-full w-full" />
        </button>
        <div className="h-[calc(100vh_-_3.5rem)]">{content}</div>
      </div>
    </>
  );
};

export default SideDrawer;
