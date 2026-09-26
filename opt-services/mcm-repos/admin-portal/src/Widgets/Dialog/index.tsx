//@ts-nocheck
import React from "react";
import { Icon } from "../../assets";

const Dialog = ({
  title = "",
  show = false,
  onClose = () => {},
  onCloseText = "Cancel",
  onSubmit = () => {},
  onSubmitText = "Submit",
  children,
  mainClass = "max-w-[30%]",
  isSubmitDisabled = false,
  hideSubmit = false,
  hideCancel = false,
  showCloseIcon = false,
  isProfileSelector=false
}) => {
  if (!show) return null;
  return (
    <div className="fixed inset-0 flex justify-center bg-black/50 p-4 transition-opacity z-[50] overflow-hidden">
      <div
        className={`relative bg-white rounded-lg max-sm:p-4 p-6 shadow-lg h-fit max-h-[calc(100vh-2rem)] overflow-hidden m-auto flex flex-col gap-3 ${isProfileSelector ? "max-w-lg":"max-w-3xl"} ${mainClass} max-sm:w-full!`}
      >
        {/* {showCloseIcon && (
          <button
            onClick={onClose}
            className="absolute top-0 right-0 text-gray-500 hover:text-gray-700 p-4"
          >
            <Icon name="CloseIcon" className="w-4 h-3" />
          </button>
        )} */}
        <div className="w-full shrink-0 flex items-center justify-between gap-2">

        { <h5 className="text-xl! font-semibold ">{title ||''}</h5>}
                {showCloseIcon && (
          <button
            onClick={onClose}
            className=" text-gray-500 hover:text-gray-700 "
          >
            <Icon name="CloseIcon" className="w-4 h-3" />
          </button>
        )}
        </div>


        <div className="w-full min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">{children}</div>

        {/* Footer Buttons */}
        {/* <div className="flex justify-end gap-2 mt-5"> */}
        <div className="flex shrink-0 justify-end gap-2 ">
          {!hideCancel && (
            <button
              onClick={onClose}
              type="button"
              className="text-primary shadow-secondary/5 border outline-none bg-white hover:bg-white/80 hover:text-primary/80 rounded-lg shadow-md px-3 py-1 sm:py-1 md:py-1 lg:py-1.5 xl:py-1.5 min-[1600px]:py-2 border-primary font-semibold"
            >
              <p className="flex items-center justify-center gap-2">
                {onCloseText}
              </p>
            </button>
          )}

          {!hideSubmit && (
            <button
              disabled={isSubmitDisabled}
              onClick={onSubmit}
              type="button"
              className="text-white shadow-secondary/5 border outline-none bg-primary hover:bg-primary/80 rounded-lg shadow-md px-3 py-1 sm:py-1 md:py-1 lg:py-1.5 xl:py-1.5 min-[1600px]:py-2 border-grey-500/30 font-semibold"
            >
              <p className="flex items-center justify-center gap-2">
                {onSubmitText}
              </p>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default Dialog;
