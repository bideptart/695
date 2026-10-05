// @ts-nocheck
import { FC, useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router";
import { Chevron, Refresh, SearchLine, NoticeLine } from "@/assets/Icons";
import { Search, Dialog } from "@/Widgets";
import {
  CommonButton,
  CommonTable,
  Tab,
} from "@/components";
import { BillingList } from "./action";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import Summary from "./summary";
import { dropdownDateInitialValToday } from "@/constants";
import { PAYMENT_STATUS, PAYMENT_TYPE_OPTIONS } from "./constants";
const TAB = {
  COMPLETED: "Completed Payments",
  FAILED: "Failed Payments",
};

const Billing: FC = () => {
  const [isFilter, setIsFiltered] = useState(true);
  const navigate = useNavigate();
  const filterRef = useRef(null);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([
    {
      key: "date",
      value: dropdownDateInitialValToday.value,
      filter_type: dropdownDateInitialValToday.date_type,
    },
  ]);
  const [selectedTab, setSelectedTab] = useState<string>(TAB.COMPLETED);
  const [search, setSearch] = useState("");
  const [logsData, setLogsData] = useState([]);
  const tableRef = useRef(null);
  const [commonTableData, setCommonTableData] = useState([]);
  const [tabSummary, setTabSummary] = useState({
    collapse: false,
    summarySelected: {},
  });
  const [disputeData, setDisputeData] = useState<any>(null);

  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };
  const handleSummary = () => {
    setIsFiltered(false);
    setTabSummary((prev) => ({
      ...prev,
      collapse: !prev.collapse,
    }));
  };
  const tabArray = [
    {
      id: 1,
      name: TAB.COMPLETED,
      cb: (tab: string) => setSelectedTab(tab),
      error: "",
    },
    {
      id: 2,
      name: TAB.FAILED,
      cb: (tab: string) => {
        setSelectedTab(tab);
      },
      error: "",
    },
  ];
  useEffect(() => {
    const logsResultData = commonTableData?.data?.result?.logs;

    if (logsResultData) {
      const logsData = logsResultData?.map((item) => {
        return {
          label: item?.key.replace(/_/g, " "),
          key: item?.key,
          amount: item?.sum || 0,
          iconText: item?.count || 0,
        };
      });

      setLogsData(logsData);
    }
  }, [commonTableData]);


  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
    setFilters([]);
    setTabSummary({
      collapse: false,
      summarySelected: {},
    });
  };

  const handleReset = () => {
    setSearch("");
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
      header: "Bill No.",
      accessor: "bill_no",
      isSubHeader: true,
      cell: (value) => <p className="flex justify-center">{value || ""}</p>,
    },
    {
      header: "Company",
      accessor: "company_details",
      cell: (companyName, data) => (
        <span
          className="text-primary cursor-pointer"
          onClick={() =>
            navigate(`/company-info/${data?.company_uuid}/dashboard`)
          }
        >
          {companyName?.name || "--"}
        </span>
      ),
    },


    {
      header: "Attempted On",
      accessor: "paid_date",
      cell: (value) => value || "-",
    },

    {
      header: "Billing Type",
      accessor: "type",
      cell: (value: string) => value ? value?.toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "--",
    },
    {
      header: "Mode",
      accessor: "mode",
      cell: (value: string) => value ? value?.toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : "--",
    },
    {
      header: "Amount($)",
      accessor: "total_amount",
      cell: (value: number, data: any) => (
        <span className="flex justify-center items-center gap-1.5">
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
              <NoticeLine className="w-4 h-4 text-red-600" />
            </span>
          )}
        </span>
      ),
    },

    {
      header: "Description",
      accessor: "desc",
      cell: (value) => value?.includes(':') ? value.split(":")[1] : value,
    },
  ];



  const filterFields = [
    {
      type: "number",
      key: "bill_no",
      placeholder: "Enter bill no.",
      mainClasses: "w-full min-w-44",
      maxLengthToValidate: 15,
      maxLength: 15,
    },

    {
      type: "select",
      key: "type",
      placeholder: "Select billing type",
      mainWidth: "w-1full",
      options: PAYMENT_TYPE_OPTIONS,
    },
    {
      type: "select",
      key: "status",
      placeholder: "Select billing status",
      mainWidth: "w-1full",
      options: PAYMENT_STATUS,
    },
    {
      type: "date",
      key: "date",
      placeholder: "Select date",
      mainWidth: "w-1full",
      value: 'today'
    },
  ];



  return (
    <>
      <section className="w-full bg-white flex overflow-y-auto">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col">
            <div className="pb-3 gap-6 flex flex-col">
              <div className="flex justify-between">
                <div className="flex gap-3 w-1/3">
                  <Tab
                    tabArray={tabArray}
                    tabName={selectedTab}
                    bgColor="bg-white"
                    border="border-b border-grey-400"
                  />
                </div>
                <div className="flex justify-end w-full">
                  <div className="flex gap-2">
                    <CommonButton
                      btnType="button"
                      bgColor="bg-white"
                      border="border-[#009FC9]"
                      submitText="Search"
                      hoverBgColor="hover:bg-[#009FC9]/90"
                      textColor="text-[#009FC9]"
                      extraClasses="hover:text-white"
                      // contentClasses="flex-row-reverse"
                      isIcon={true}
                      Icon={<SearchLine className="w-5 h-5" />}
                      onClick={() => handleFilter()}
                    />
                    <CommonButton
                      btnType="button"
                      bgColor="bg-white"
                      border="border-[#009FC9]"
                      hoverBgColor="hover:bg-[#009FC9]/90"
                      textColor="text-[#009FC9]"
                      extraClasses="hover:text-white"
                      submitText="Summary"
                      isIcon={true}
                      Icon={
                        <Chevron
                          className={tabSummary.collapse ? "rotate-180" : ""}
                        />
                      }
                      onClick={() => handleSummary()}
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
                      Icon={<Refresh className="w-5 h-5" />}
                      onClick={() => handleRefetchTableData()}
                    />
                  </div>
                </div>
              </div>
            </div>
            {tabSummary.collapse && (
              <Summary
                summaryData={logsData}
                summaryHeader="Billing"
                // setPlanLogKey={setPlanLogKey}
                // isSummaryForPlan={commonTableData?.planBreakdown?.length > 0}
                setTabSummary={setTabSummary}
                collapse={tabSummary.collapse}
                tabSummary={tabSummary}
                summaryTitle="Companies Summary"
              />
            )}
            {!tabSummary.collapse && isFilter && (
              <div className="flex gap-1 w-full mb-2 justify-end border  border-gray-200 bg-gray-50 p-2">
                <div>
                  <CommonFilter
                    fields={filterFields}
                    ref={filterRef}
                    onFilterChange={handleFilterChange}
                  />
                </div>

                <Search
                  placeholder="Search"
                  inputClasses="h-full"
                  onChange={(e) => setSearch(e.target.value)}
                  extraClasses="h-full"
                  value={search}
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
            <div>
              <CommonTable
                {...{
                  queryKey: "billingList",
                  queryFn: BillingList,
                  columns: callColumns,
                  search: search,
                  filters,
                  listType: selectedTab == TAB.COMPLETED ? "completed" : "failed",
                  setTableDataResult: setCommonTableData,
                  log_key: tabSummary.summarySelected.plan_uuid
                    ? "plan_uuid"
                    : tabSummary.summarySelected?.key,
                  ...(tabSummary.summarySelected?.plan_uuid && {
                    value: tabSummary.summarySelected.plan_uuid,
                  }),
                }}
                ref={tableRef}
              />
            </div>
          </div>
        </div>
      </section>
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
    </>
  );
};

export default Billing;
