//@ts-nocheck
import { CloseIcon } from "../../assets/Icons";

const SideDialog = ({ isHeader = false, isOpen = false, onClose = null, content = null, width = "", headerClass = "", titleExtraClass = "", title = "", headerIconClass = "h-6 w-6 text-white bg-red border rounded-full", dynamicLabel = null } = {}) => {
  const handleClose = () => {
    if (onClose) {
      onClose();
    }
  };

  return (
    <>
      {isHeader && <div className={`fixed inset-0 bg-black/50 z-[50] transition-opacity ${isOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"}`}></div>}
      <div
        id="drawer-example"
        className={`fixed top-0 ${isHeader ? "z-[50]" : "z-[31]"} shadow-lg bg-white ${isOpen ? "translate-x-0 right-0" : "translate-x-full right-[-1rem]"} ${isHeader ? "m-0 h-[100%]" : "xxl:h-[calc(100vh_-_4rem)] xl:h-[calc(100vh_-_3rem)] lg:h-[calc(100vh_-_3rem)] md:h-[calc(100vh_-_3rem)] sm:h-[calc(100vh_-_3rem)] xs:h-[calc(100vh_-_3rem)] transition-transform ease-in-out duration-300 xxl:mt-16 xl:mt-14 lg:mt-12 md:mt-12 sm:mt-12 xs:mt-12 backdrop-blur-md"}`}
        tabIndex="-1"
        aria-labelledby="drawer-label"
        style={{
          width: `${width}`,
        }}
      >
        {title && (
          <div className={`flex items-center justify-between px-4 py-3 ${headerClass}`}>
            <h5 id="drawer-label" className={`font-semibold text-secondary w-full ${titleExtraClass}`}>
              {title} {dynamicLabel ? `(${dynamicLabel})` : ""}
            </h5>
          </div>
        )}
        <button onClick={handleClose} className={`p-2 text-white rounded-full flex absolute left-[-.8rem] hover:bg-red/80 ${headerIconClass} ${isHeader ? "top-0" : "top-0"}`}>
          <CloseIcon className="h-full w-full" />
        </button>
        <div>{content}</div>
      </div>
    </>
  );
};

export default SideDialog;
