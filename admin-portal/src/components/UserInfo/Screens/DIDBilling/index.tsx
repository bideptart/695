//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import { Search } from "@/Widgets";
import { CommonButton } from "@/components";
import { Filter, Hash, RefreshCw } from "lucide-react";
import ResponsiveTable from "@/components/BackOffice/ResponsiveTable";
import { dayWords, numberWords } from "@/components/BackOffice/words";
import { TabFrame, ToolButton, MoneyCell, NotSent, TextCell, PaymentStatusCell } from "../../TabFrame";
import { getBillingInfo } from "../../action";
import { formatDate } from "@/utils";
import { TOPUP_BILLING } from "@/constants";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";

const DIDBilling = () => {
  const { companyUUID } = useOutletContext();
  const [search, setSearch] = useState<string>("");
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const tableRef = useRef(null);
  const filterRef = useRef(null);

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
      header: "Virtual number",
      accessor: "did",
      cell: (_, data) => (data?.did_number ? <span className="whitespace-nowrap tabular-nums">{numberWords(data.did_number) ?? data.did_number}</span> : <NotSent />),
    },
    {
      header: "Description",
      accessor: "desc",
      cell: (value) => <TextCell value={value} />,
    },
    {
      header: "Amount",
      accessor: "total_amount",
      cell: (value) => <MoneyCell value={value} />,
    },
    {
      header: "Status",
      accessor: "status",
      cell: (value) => <PaymentStatusCell value={value} />,
    },
  ];
  return (
    <TabFrame
      icon={Hash}
      title="Number billing"
      description="What this company was charged for its virtual numbers"
      testId="company-did-billing"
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
          filters,
          company_uuid: companyUUID,
          type: "DID_CHARGES",
          search,
        }}
        cardsLabel="Bills"
        cardsTestId="bill-cards"
        ref={tableRef}
      />
    </TabFrame>
  );
};

export default DIDBilling;
