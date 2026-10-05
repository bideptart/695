//@ts-nocheck
import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useOutletContext } from "react-router";
import { Search, Dialog } from "@/Widgets";
import { CommonButton } from "@/components";
import { AlertTriangle, Filter, RefreshCw, WalletCards } from "lucide-react";
import ResponsiveTable from "@/components/BackOffice/ResponsiveTable";
import { dayWords } from "@/components/BackOffice/words";
import { TabFrame, ToolButton, MoneyCell, NotSent, TextCell, PaymentStatusCell } from "../../TabFrame";
import { getBillingInfo } from "@/components/UserInfo/action";
import { formatDate } from "@/utils";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { TOPUP_BILLING } from "@/constants";

const DescriptionCell = ({ value }: { value?: string }) => {
  const description = value || "";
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

  if (!description) return <NotSent />;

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
      header: "Bill no.",
      accessor: "bill_no",
      cell: (value) => <TextCell value={value} strong />,
    },
    {
      header: "Date",
      accessor: "created_at",
      cell: (date) => (date ? <span className="whitespace-nowrap tabular-nums">{dayWords(date) ?? formatDate(date)}</span> : <NotSent />),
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
        <span className="flex items-center justify-between gap-1.5 lg:justify-end">
          <MoneyCell value={value} />
          {data?.payment_dispute && (
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-md px-1 text-[12px] font-medium text-[#b42318] hover:underline"
              title="Disputed payment - see the details"
              onClick={(e) => {
                e.stopPropagation();
                setDisputeData(data.payment_dispute);
              }}
            >
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Disputed
            </button>
          )}
        </span>
      ),
    },
    {
      header: "Status",
      accessor: "status",
      cell: (value: string) => <PaymentStatusCell value={value} />,
    },
  ];
  return (
    <TabFrame
      icon={WalletCards}
      title="Billing"
      description="Top-ups and payments on this company's wallet"
      testId="company-billing"
      tools={
        <>
          <Search
            placeholder="Search bills"
            inputClasses="h-full"
            mainClasses="min-w-0 max-sm:basis-full"
            extraClasses="h-9 w-56 max-sm:w-full"
            onChange={(e) => setSearch(e.target.value)}
            value={search}
          />
          <ToolButton icon={RefreshCw} label="Refresh" onClick={handleRefetchTableData} />
          <ToolButton icon={Filter} label="Filters" pressed={isFilter} onClick={handleFilter} />
        </>
      }
    >
      {isFilter && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <CommonFilter
            fields={TOPUP_BILLING}
            ref={filterRef}
            onFilterChange={handleFilterChange}
          />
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
      <ResponsiveTable
        {...{
          queryKey: "billingList",
          columns: callColumns,
          queryFn: getBillingInfo,
          company_uuid: companyUUID,
          filters,
          search,
        }}
        cardsLabel="Bills"
        cardsTestId="bill-cards"
        ref={tableRef}
      />
      <Dialog
        show={!!disputeData}
        title="Payment Dispute Details"
        showCloseIcon
        hideSubmit
        hideCancel
        mainClass="w-[min(calc(100vw_-_2rem),44rem)]"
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
    </TabFrame>
  );
};

export default TopUpBilling;
