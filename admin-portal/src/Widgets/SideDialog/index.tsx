import type { ReactNode } from "react";
import { X } from "lucide-react";

/* A side panel opened over another one (the DID rate details). Its close
   button is an ordinary icon button inside the panel's top-right corner,
   named "Close" - as the side drawer's is; it used to sit half outside the
   panel's left edge. */
type SideDialogProps = {
  isHeader?: boolean;
  isOpen?: boolean;
  onClose?: (() => void) | null;
  content?: ReactNode;
  width?: string;
  headerClass?: string;
  titleExtraClass?: string;
  title?: string;
  dynamicLabel?: string | null;
};

const SideDialog = ({ isHeader = false, isOpen = false, onClose = null, content = null, width = "", headerClass = "", titleExtraClass = "", title = "", dynamicLabel = null }: SideDialogProps = {}) => {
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
        tabIndex={-1}
        aria-hidden={isOpen ? undefined : true}
        inert={isOpen ? undefined : true}
        aria-labelledby="drawer-label"
        style={{
          width: `${width}`,
        }}
      >
        {title && (
          <div className={`flex items-center justify-between py-3 pl-4 pr-14 ${headerClass}`}>
            <h5 id="drawer-label" className={`font-semibold text-secondary w-full ${titleExtraClass}`}>
              {title} {dynamicLabel ? `(${dynamicLabel})` : ""}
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
        <div>{content}</div>
      </div>
    </>
  );
};

export default SideDialog;
