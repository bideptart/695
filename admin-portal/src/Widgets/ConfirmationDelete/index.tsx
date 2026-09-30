import { FullPageLoader } from "@/components";

//@ts-nocheck
const ConfirmationAlert = ({
  show,
  onClose,
  onConfirm,
  message,
  isLoading = false,
  btnText = "Submit",
  /** `danger` (default) = destructive/red; `success` = approve/positive */
  variant = "danger",
}: any) => {
  if (!show) return null;

  const isSuccess = variant === "success";
  const iconWrapClass = isSuccess
    ? "bg-emerald-100"
    : "bg-red-100";
  const iconClass = isSuccess ? "text-emerald-600" : "text-red-600";
  const confirmBtnClass = isSuccess
    ? "bg-[#009FC9] hover:bg-[#008bb0]"
    : "bg-red-600 hover:bg-red-500";
  const iconPath = isSuccess
    ? "M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
    : "M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z";

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-grey-500/75 transition-opacity z-[50]">
      {isLoading && <FullPageLoader />}
      <div className="rounded-lg p-6 w-screen overflow-y-auto">
        <div className="flex min-h-full items-end justify-center p-4 text-center sm:items-center sm:p-0">
          <div className="relative transform overflow-hidden rounded-lg bg-white text-left shadow-xl transition-all sm:my-8 sm:w-full sm:max-w-lg">
            <div className="bg-white px-4 pt-5 pb-4 sm:p-6 sm:pb-4">
              <div className="sm:flex sm:items-start">
                <div
                  className={`mx-auto flex size-12 shrink-0 items-center justify-center rounded-full sm:mx-0 sm:size-10 ${iconWrapClass}`}
                >
                  <svg
                    className={`size-6 ${iconClass}`}
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth="1.5"
                    stroke="currentColor"
                    aria-hidden="true"
                    data-slot="icon"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d={iconPath}
                    />
                  </svg>
                </div>
                <div className="mt-3 text-center sm:mt-0 sm:ml-4 sm:text-left">
                  <h3
                    className="text-base font-semibold text-grey-900"
                    id="modal-title"
                  >
                    Confirm
                  </h3>
                  <div className="mt-2">
                    <p className="text-sm text-grey-500">{message}</p>
                  </div>
                </div>
              </div>
            </div>
            <div className="bg-grey-50 px-4 py-3 sm:flex sm:flex-row-reverse sm:px-6">
              <button
                type="button"
                className={`inline-flex w-full justify-center rounded-md px-3 py-2 text-sm font-semibold text-white shadow-xs sm:ml-3 sm:w-auto ${confirmBtnClass}`}
                onClick={onConfirm}
              >
                {btnText}
              </button>
              <button
                type="button"
                className="mt-3 inline-flex w-full justify-center rounded-md bg-white px-3 py-2 text-sm font-semibold text-grey-900 ring-1 shadow-xs ring-grey-300 ring-inset hover:bg-grey-50 sm:mt-0 sm:w-auto"
                onClick={onClose}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConfirmationAlert;
