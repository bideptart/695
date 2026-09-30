//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import { Icon } from "@/assets";
import { Search } from "@/Widgets";
import { CommonButton, CommonTable } from "@/components";
import { getBillingInfo } from "../../action";
import { formatDate } from "@/utils";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { TOPUP_BILLING } from "@/constants";
import moment from "moment";

const PlanBilling = () => {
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
      header: "Date",
      accessor: "created_at",
      cell: (date) => (date ? formatDate(date) : "--"),
    },
    {
      header: "Plan Start - Renewal",
      accessor: "company",
      cell: (start, data) =>
        start?.plan_start_date  ? `${ moment(start?.plan_start_date ).format('YYYY/MM/DD')} - ${start?.plan_expiration_date ?moment(start?.plan_expiration_date ).format('YYYY/MM/DD') : ""}` : "---",
    },
    {
      header: "Bill No",
      accessor: "bill_no",
    },
    {
      header: "Plan Name",
      accessor: "plan",
      cell: (_, data) => data?.plan?.plan_name || "--",
    },
    {
      header: "Description",
      accessor: "desc",
    },
    {
      header: "Amount",
      accessor: "total_amount",
    },
    {
      header: "Status",
      accessor: "status",
    },
  ];
  return (
    <section className="bg-white border rounded-lg border-grey-300 h-full w-[calc(100%_-_13rem)] flex flex-col p-3 gap-4 overflow-y-auto">
      <div className="flex justify-between">
        <div className="flex  w-full justify-end gap-2">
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
            filters,
            company_uuid: companyUUID,
            type: "TRIAL_PLAN",
            search,
          }}
          ref={tableRef}
        />
      </div>
    </section>
  );
};

export default PlanBilling;
