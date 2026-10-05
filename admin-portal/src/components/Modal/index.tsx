//@ts-nocheck
import React, { useEffect, useRef } from "react";
import CommonButton from "../CommonButton";

const CrossIcon = ({ width = 14, height = 14 }) => (
  <svg
    width={width}
    height={height}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path
      d="M18 6L6 18"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M6 6L18 18"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export default function Modal({
  children,
  payloadprop = {},
  handleClose,
  title = "",
  shouldCloseOnClickOutside = false,
  headerComponent: HeaderComponent = () => null,
  footerComponent: FooterComponent = () => null,
  size = "500",
  height = "500",
  radius = "sm",
  showCrossIcon = true,
  bodyBg = true,
}) {
  const modalRef = useRef();
  //console.log({ payloadprop });
  useEffect(() => {
    if (modalRef.current) {
      const refrence = modalRef.current;
      refrence.showModal();
    }
  }, [modalRef]);

  return (
    <div className="position--fixed left--0 top--0 w--full h--full bg--black-400 z-index--sm d--flex align-items--center">
      <dialog
        data-modal
        ref={modalRef}
        className={`dialog-main  p-l--md p-r--md p-b--md  w--xs h-min--${height} w-min--${size}  w-max--${size} m--auto border-full--black-100 radius--${radius}`}
        onClick={(e) => {
          if (!shouldCloseOnClickOutside) {
            e.stopPropagation();
          }
        }}
        onClose={() => handleClose()}
      >
        <dialog-head className="dialog-head h-min--50  m-b--md d--flex align-items--center justify-content--between border-bottom--black-100">
          {HeaderComponent ? (
            <HeaderComponent />
          ) : (
            <div className="font--md font--600">{title}</div>
          )}
          {showCrossIcon && (
            <CommonButton
              type="button"
              variant="transparent"
              color="black"
              className="flex items-center justify-center p-2 text-gray-600 font-semibold text-lg rounded-full hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-gray-300"
              onClick={() => handleClose()}
            >
              <CrossIcon width={14} height={14} />
            </CommonButton>
          )}
        </dialog-head>
        <dialog-body className="dialog-body ">
          {/* <div className={` h--full ${bodyBg && "p--md "} radius--sm`}>{children}</div> */}
          <div className={` h--full radius--sm`}>{children}</div>
        </dialog-body>
        {FooterComponent ? (
          <dialog-footer className="modal-foot h-max--50 h-min--50 p-l--md p-r--md d--flex align-items--center justify-content--between border-top--black-100">
            {FooterComponent}
          </dialog-footer>
        ) : null}
      </dialog>
    </div>
  );
}
