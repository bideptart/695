//@ts-nocheck
import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useOutletContext } from "react-router";
import { Icon } from "@/assets";
import { Search, Dialog } from "@/Widgets";
import { CommonButton, CommonTable } from "@/components";
import { getBillingInfo } from "@/components/UserInfo/action";
import { formatDate } from "@/utils";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { TOPUP_BILLING } from "@/constants";

const DescriptionCell = ({ value }: { value?: string }) => {
  const description = value || "--";
  const triggerRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();
  const [isTruncated, setIsTruncated] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [popoverPosition, setPopoverPosition] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const checkOverflow = () => {
      const hasOverflow = trigger.scrollWidth > trigger.clientWidth + 1;
      setIsTruncated(hasOverflow);

      if (!hasOverflow) {
        setIsOpen(false);
      }
    };

    checkOverflow();

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(checkOverflow)
        : null;

    resizeObserver?.observe(trigger);
    window.addEventListener("resize", checkOverflow);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", checkOverflow);
    };
  }, [description]);

  useLayoutEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      const popover = popoverRef.current;
      if (!trigger || !popover) return;

      const triggerRect = trigger.getBoundingClientRect();
      const popoverRect = popover.getBoundingClientRect();
      const viewportMargin = 8;
      const gap = 8;

      const maxLeft = Math.max(
        viewportMargin,
        window.innerWidth - popoverRect.width - viewportMargin,
      );
      const centeredLeft =
        triggerRect.left + triggerRect.width / 2 - popoverRect.width / 2;
      const left = Math.max(
        viewportMargin,
        Math.min(centeredLeft, maxLeft),
      );

      let top = triggerRect.top - popoverRect.height - gap;
      if (top < viewportMargin) {
        top = triggerRect.bottom + gap;
      }

      const maxTop = Math.max(
        viewportMargin,
        window.innerHeight - popoverRect.height - viewportMargin,
      );

      setPopoverPosition({
        top: Math.max(viewportMargin, Math.min(top, maxTop)),
        left,
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);

    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [description, isOpen]);

  return (
    <>
      <span
        ref={triggerRef}
        className={`block truncate outline-none ${
          isTruncated
            ? "cursor-help focus-visible:rounded focus-visible:ring-2 focus-visible:ring-primary/40"
            : ""
        }`}
        style={{ maxWidth: "min(28rem, 32vw)" }}
        tabIndex={isTruncated ? 0 : undefined}
        aria-describedby={isOpen ? popoverId : undefined}
        onMouseEnter={() => isTruncated && setIsOpen(true)}
        onMouseLeave={() => setIsOpen(false)}
        onFocus={() => isTruncated && setIsOpen(true)}
        onBlur={() => setIsOpen(false)}
      >
        {description}
      </span>

      {isOpen &&
        isTruncated &&
        createPortal(
          <div
            ref={popoverRef}
            id={popoverId}
            role="tooltip"
            className="fixed z-[9999] w-max whitespace-normal break-words rounded-md border border-gray-200 bg-gray-900 px-3 py-2 text-sm font-normal leading-5 text-white shadow-lg"
            style={{
              top: popoverPosition.top,
              left: popoverPosition.left,
              maxWidth: "min(28rem, calc(100vw - 2rem))",
            }}
          >
            {description}
          </div>,
          document.body,
        )}
    </>
  );
};

const StatusBadge = ({ value }: { value?: string }) => {
  if (!value) return "--";

  const normalizedStatus = String(value).trim().toLowerCase();
  const label = normalizedStatus
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());

  let statusClasses = "border-gray-600 bg-gray-600 text-white";

  if (
    ["completed", "complete", "success", "successful", "paid"].includes(
      normalizedStatus,
    )
  ) {
    statusClasses = "border-green-900 bg-green-900 text-white";
  } else if (
    ["failed", "failure", "declined", "cancelled", "canceled", "error"].includes(
      normalizedStatus,
    )
  ) {
    statusClasses = "border-red bg-red text-white";
  } else if (["refunded", "refund", "reversed"].includes(normalizedStatus)) {
    statusClasses = "border-blue bg-blue text-white";
  } else if (
    ["pending", "processing", "initiated", "in progress"].includes(
      normalizedStatus,
    )
  ) {
    statusClasses = "border-[#9a5b00] bg-[#9a5b00] text-white";
  }

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-5 ${statusClasses}`}
    >
      {label}
    </span>
  );
};

const TopUpBilling = () => {
  const { companyUUID } = useOutletContext();
  const [search, setSearch] = useState<string>("");
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const filterRef = useRef(null);
  const tableRef = useRef(null);
  const [disputeData, setDisputeData] = useState<any>(null);
  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
    setFilters([]);
  };

  const handleReset = () => {
    setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

  // const { data: dashboardData, isLoading } = useQuery({
  //   queryKey: ["getBillingTopUpInfo"],
  //   queryFn: () => getBillingInfo({ type: "TOPUP" }),
  // });
  const callColumns = [
    {
      header: "Date",
      accessor: "created_at",
      cell: (date) => (date ? formatDate(date) : "--"),
    },
    {
      header: "Bill No",
      accessor: "bill_no",
    },
    {
      header: "Description",
      accessor: "desc",
      cell: (value: string) => <DescriptionCell value={value} />,
    },
    {
      header: "Amount",
      accessor: "total_amount",
      cell: (value: number, data: any) => (
        <span className="flex justify-between items-center gap-1.5">
          {parseFloat(value ?? 0).toFixed(2)}
          {data?.payment_dispute && (
            <span
              className="text-red-500 cursor-pointer hover:text-red-700"
              title="Disputed Payment"
              onClick={(e) => {
                e.stopPropagation();
                setDisputeData(data.payment_dispute);
              }}
            >
              <Icon name="NoticeLine" className="w-4 h-4 text-red-600" />
            </span>
          )}
        </span>
      ),
    },
    {
      header: "Status",
      accessor: "status",
      cell: (value: string) => <StatusBadge value={value} />,
    },
  ];
  return (
    <section className="bg-white border rounded-lg border-grey-300 h-full w-[calc(100%_-_13rem)] flex flex-col p-3 gap-4 overflow-y-auto">
      <div className="flex justify-between">
        <div className="flex w-full justify-end gap-2">
          <Search
            placeholder="Search"
            inputClasses="h-full"
            extraClasses="h-full"
            onChange={(e) => setSearch(e.target.value)}
            value={search}
          />
          <CommonButton
            btnType="button"
            bgColor="bg-white"
            border="border-[#009FC9]"
            hoverBgColor="hover:bg-[#009FC9]/90"
            textColor="text-[#009FC9]"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            isIcon={true}
            Icon={<Icon name="Refresh" className="w-5 h-5" />}
            onClick={handleRefetchTableData}
          />
          <CommonButton
            btnType="button"
            bgColor="bg-white"
            border="border-[#009FC9]"
            hoverBgColor="hover:bg-[#009FC9]/90"
            textColor="text-[#009FC9]"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            isIcon={true}
            Icon={<Icon name="FilterLine" />}
            onClick={handleFilter}
          />
        </div>
      </div>
      {isFilter && (
        <div className="flex gap-1 w-full justify-end">
          <div>
            <CommonFilter
              fields={TOPUP_BILLING}
              ref={filterRef}
              onFilterChange={handleFilterChange}
            />
          </div>
          <CommonButton
            submitText={"Reset"}
            btnType="button"
            bgColor="bg-white"
            border="border-primary"
            hoverBgColor="hover:bg-primary/90"
            textColor="text-primary"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            onClick={handleReset}
          />
        </div>
      )}
      <div>
        <CommonTable
          {...{
            queryKey: "billingList",
            columns: callColumns,
            queryFn: getBillingInfo,
            company_uuid: companyUUID,
            filters,
            search,
          }}
          ref={tableRef}
        />
      </div>
      <Dialog
        show={!!disputeData}
        title="Payment Dispute Details"
        showCloseIcon
        hideSubmit
        hideCancel
        mainClass="max-w-[45%]"
        onClose={() => setDisputeData(null)}
      >
        <div className="flex flex-col gap-4 text-sm text-grey-900 pt-2 pb-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="font-semibold text-gray-500">Dispute ID</p>
              <p className="font-medium text-gray-800 break-all">{disputeData?.dispute_id || "-"}</p>
            </div>
            <div>
              <p className="font-semibold text-gray-500">Status</p>
              <p className={`font-semibold capitalize ${disputeData?.status === "needs_response" ? "text-yellow-600" :
                  disputeData?.status === "won" ? "text-green" :
                    disputeData?.status === "lost" ? "text-red" : "text-gray-800"
                }`}>
                {disputeData?.status ? disputeData.status.replace(/_/g, " ") : "-"}
              </p>
            </div>
            <div>
              <p className="font-semibold text-gray-500">Reason</p>
              <p className="font-medium text-gray-800 capitalize">
                {disputeData?.reason ? disputeData.reason.replace(/_/g, " ") : "-"}
              </p>
            </div>
            <div>
              <p className="font-semibold text-gray-500">Case Type</p>
              <p className="font-medium text-gray-800 capitalize">{disputeData?.case_type || "-"}</p>
            </div>
            <div>
              <p className="font-semibold text-gray-500">Amount</p>
              <p className="font-bold text-red-600">
                {disputeData?.amount && disputeData?.currency
                  ? `${parseFloat(disputeData.amount).toFixed(2)} ${disputeData.currency.toUpperCase()}`
                  : "-"}
              </p>
            </div>
            <div>
              <p className="font-semibold text-gray-500">Due By</p>
              <p className="font-medium text-gray-800">
                {disputeData?.due_by
                  ? new Date(disputeData.due_by).toLocaleString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                  : "-"}
              </p>
            </div>
            <div>
              <p className="font-semibold text-gray-500">Funds Withdrawn At</p>
              <p className="font-medium text-gray-800">
                {disputeData?.funds_withdrawn_at
                  ? new Date(disputeData.funds_withdrawn_at).toLocaleString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                  : "-"}
              </p>
            </div>
            <div>
              <p className="font-semibold text-gray-500">Funds Reinstated At</p>
              <p className="font-medium text-gray-800">
                {disputeData?.funds_reinstated_at
                  ? new Date(disputeData.funds_reinstated_at).toLocaleString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                  : "Not reinstated"}
              </p>
            </div>
            <div>
              <p className="font-semibold text-gray-500">Closed At</p>
              <p className="font-medium text-gray-800">
                {disputeData?.closed_at
                  ? new Date(disputeData.closed_at).toLocaleString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                  : "Open"}
              </p>
            </div>
            <div>
              <p className="font-semibold text-gray-500">Last Updated At</p>
              <p className="font-medium text-gray-800">
                {disputeData?.updated_at
                  ? new Date(disputeData.updated_at).toLocaleString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                  : "-"}
              </p>
            </div>
          </div>
        </div>
      </Dialog>
    </section>
  );
};

export default TopUpBilling;
