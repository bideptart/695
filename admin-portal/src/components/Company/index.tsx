//@ts-nocheck
import { FC, useState, useRef, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import {
  Check,
  Chevron,
  CloseIcon,
  FilterLine,
  Refresh,
  SearchLine,
  User,
} from "@/assets/Icons";
import { formatDate } from "@/utils";
import { Search } from "@/Widgets";
import CommonButton from "../CommonButton";
import CommonTable from "../CommonTable";
import { getList } from "./action";
import FormSelect from "@/Widgets/FormSelect";
import { Icon } from "@/assets";
import moment from "moment";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import {
  COMPANY_FILTER_FIELDS,
  companyfilterFields,
  dropdownDateInitialVal,
  PLAN_OPTIONS,
  summaryData,
} from "@/constants";
import { usePlanList } from "@/hooks/usePlanlist";
import { DURATION_COST_FIELD_MAP } from "./constant";
import Summary from "../Billing/summary";
import { DateDropdown } from "@/Widgets";
import AddCompanyDrawer from "./AddCompanyDrawer";
import { activateDeactivateUserCompany } from "../DIDNumber/action";
import { showSuccessToast } from "@/Widgets/Toaster";
import ManageCompanyDrawer from "./ManageCompanyDrawer";
import BulkManageDrawer from "./BulkManageDrawer";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import { useDispatch } from "react-redux";
import conf from "@/conf";
import Dialog from "@/Widgets/Dialog";
import DashboardLoginDialog from "./DashboardLoginDialog";
import { CYCLES } from "@/lib/planState";
import AssignDIDNumber from "./assign-did-number";

/* A billing cycle in the back office's one vocabulary (lib/planState):
   Monthly, Every 3 months, Every 6 months, Annual. */
/* The table is wider than a laptop's window and scrolls sideways in its own
   box. The company's name - the THIRD column, with its Manage button - stays
   in place at the left edge while it does, so a row can always be told from
   its neighbours and managed. (The shared table takes one class for the whole
   table, so the column is picked out by its position; the classes are written
   out in full because the stylesheet is built from the words in this file.)
   Not on a phone: there the name would take most of the window and leave no
   room for what is scrolled to. */
const COMPANY_COLUMN_STAYS =
  "md:[&_td:nth-child(3)]:sticky md:[&_td:nth-child(3)]:left-0 md:[&_td:nth-child(3)]:z-[2] md:[&_td:nth-child(3)]:bg-white md:[&_td:nth-child(3)]:shadow-[1px_0_0_#e5e7eb] md:[&_th:nth-child(3)]:left-0 md:[&_th:nth-child(3)]:z-[11]! md:[&_th:nth-child(3)]:shadow-[1px_0_0_#e5e7eb]";

const PlanDurationMap = Object.fromEntries(CYCLES.map((cycle) => [cycle.months, cycle.label]));

const PlanStatusMap = {
  ACTIVE: "text-green",
  EXPIRED: "text-red",
  INACTIVE: "text-orange",
};

const Company: FC = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const [search, setSearch] = useState("");
  const [logsData, setLogsData] = useState([]);
  const [planLogKey, setPlanLogKey] = useState(false);
  const tableRef = useRef(null);
  const filterRef = useRef(null);
  const { data: planListData, isPending: planListPending } = usePlanList();
  const [tabSummary, setTabSummary] = useState({
    collapse: false,
    summarySelected: {},
  });
  const [dialogData, setDialogData] = useState({
    dialogModal: false,
    dialogDataDetails: {},
  });
  const [assignDIDNumberData, setAssignDIDNumberData] = useState({
    dialogModal: false,
    dialogDataDetails: {},
  });
  const [commonTableData, setCommonTableData] = useState([]);
  /* Selected companies, by uuid; kept across pages and searches. */
  const [selected, setSelected] = useState({});
  const [pageRows, setPageRows] = useState([]);
  const [dropdownVal, setDropdownVal] = useState(dropdownDateInitialVal);

  const { mutate: mutateStatus, isPending: isPendingMutate } = useMutation({
    mutationFn: activateDeactivateUserCompany,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["getCompanyList"] });
      showSuccessToast(data?.message || "Status updated successfully");
      dispatch(setCloseDrawer());
    },
  });

  const handleChangeUserStatus = (data) => {
    mutateStatus(data);
  };

  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
    setTabSummary({
      collapse: false,
      summarySelected: {},
    });
    setFilters([]);
    setDropdownVal(dropdownDateInitialVal);
  };

  const handleSummary = () => {
    setIsFiltered(false);
    setTabSummary((prev) => ({
      ...prev,
      collapse: !prev.collapse,
    }));
  };

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

  const handleReset = () => {
    setFilters([]);
    setSearch("");
    if (filterRef?.current) {
      filterRef?.current?.resetFilters();
    }
    setDropdownVal(dropdownDateInitialVal);
  };

  const handleAddCompany = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <AddCompanyDrawer
            drawerConfig={{
              // title: `Customer Info - ${fullname}`,
              /* 40% of a desktop, never narrower than a form needs and never
                 wider than the window: on a phone it is the window's width,
                 as the other drawers are. (At "40%" it was 152px of a 380px
                 phone.) */
              width: "min(calc(100vw - 1rem), max(40%, 40rem))",
              // titleExtraClass: "text-2xl",
            }}
          //   initialData={data}
          />
        ),
        header: true,
      })
    );
  };

  const rowsOnPage = Array.isArray(pageRows) ? pageRows.filter((r) => r?.uuid) : [];
  const selectedList = Object.values(selected);
  const allOnPageSelected = rowsOnPage.length > 0 && rowsOnPage.every((r) => selected[r.uuid]);

  const toggleCompany = (row) =>
    setSelected((prev) => {
      const next = { ...prev };
      if (next[row.uuid]) delete next[row.uuid];
      else next[row.uuid] = row;
      return next;
    });

  const togglePage = () =>
    setSelected((prev) => {
      const next = { ...prev };
      if (allOnPageSelected) rowsOnPage.forEach((r) => delete next[r.uuid]);
      else rowsOnPage.forEach((r) => (next[r.uuid] = r));
      return next;
    });

  /* A refreshed list replaces the stored copies, so bulk checks see current values. */
  useEffect(() => {
    if (!rowsOnPage.length) return;
    setSelected((prev) => {
      let changed = false;
      const next = { ...prev };
      rowsOnPage.forEach((r) => {
        if (next[r.uuid] && next[r.uuid] !== r) {
          next[r.uuid] = r;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [pageRows]);

  const handleManageSelected = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <BulkManageDrawer
            key={selectedList.map((c) => c.uuid).join(",")}
            drawerConfig={{ title: "Manage Selected Companies", width: "min(calc(100vw - 1rem), max(48%, 40rem))", closeOnEsc: true }}
            companies={selectedList}
          />
        ),
        header: true,
      })
    );
  };

  const handleManageCompany = (company: any) => {
    dispatch(
      setOpenDrawer({
        content: (
          <ManageCompanyDrawer
            key={company?.uuid}
            drawerConfig={{ title: "Manage Company", width: "min(calc(100vw - 1rem), max(44%, 40rem))", closeOnEsc: true }}
            initialData={company}
          />
        ),
        header: true,
      })
    );
  };

  const handleLogintoDashboard = (dialogData: any) => {
    setDialogData({
      dialogModal: true,
      dialogDataDetails: dialogData,
    });
  };

  const handleAssignDIDNumber = (dialogData: any) => {
    setAssignDIDNumberData({
      dialogModal: true,
      dialogDataDetails: dialogData,
    });
  };

  useEffect(() => {
    const logsResultData = commonTableData?.data?.result?.logs;

    const planBreakDownResultData = commonTableData?.data?.result?.planBreakdown;
    if (logsResultData) {
      const logsData = logsResultData?.map((item) => ({
        label: item?.key?.replace(/_/g, " "),
        amount: null,
        iconText: item?.count,
        planDate: item?.date ? item?.date : null,
        key: item?.key,
      }));
      // const planBreakDown = planBreakDownResultData
      //   ?.filter((item) => item?.plan)
      //   ?.map((item) => {
      //     return {
      //       label: item?.plan?.plan_name?.replace(/_/g, " ") || "",
      //       amount: null,
      //       iconText: item?.company_count,
      //       planDate: item?.date ? item?.date : null,
      //       key: item?.plan?.plan_name,
      //       plan_uuid: item?.plan_uuid,
      //     };
      //   });
      // if (planBreakDown && planBreakDown?.length > 0) {
      //   logsData.push(...planBreakDown);
      // }
      setLogsData(logsData);
    }
  }, [commonTableData]);

  useEffect(() => {
    if (dropdownVal?.value && isFilter) {
      setFilters((prev) => {
        const existingIndex = prev.findIndex((filter) => filter.key === "date");

        if (existingIndex !== -1) {
          return prev.map((filter, index) =>
            index === existingIndex
              ? {
                ...filter,
                value: dropdownVal.value,
                filter_type: dropdownVal.date_type,
              }
              : filter
          );
        } else {
          return [
            ...prev,
            {
              key: "date",
              value: dropdownVal.value,
              filter_type: dropdownVal.date_type,
            },
          ];
        }
      });
    }
  }, [dropdownVal?.value]);

  const callColumns = [
    {
      header: "Created On",
      accessor: "created_at",
      cell: (value: string) => formatDate(value),
    },
    {
      header: (
        <label className="-m-1.5 flex h-8 w-8 cursor-pointer items-center justify-center">
          <input
            type="checkbox"
            aria-label="Select all on this page"
            checked={allOnPageSelected}
            onChange={togglePage}
            className="h-5 w-5 cursor-pointer rounded border-grey-400"
          />
        </label>
      ),
      accessor: "select",
      cell: (_, data) => (
        <label className="-m-1.5 flex h-8 w-8 cursor-pointer items-center justify-center">
          <input
            type="checkbox"
            aria-label={`Select ${data?.name || "company"}`}
            checked={!!selected[data?.uuid]}
            onChange={() => toggleCompany(data)}
            className="h-5 w-5 cursor-pointer rounded border-grey-400"
          />
        </label>
      ),
    },
    {
      header: "Company",
      accessor: "name",
      cell: (value: string, data) => {
        return (
          <div className="flex items-center gap-2 whitespace-nowrap">
            <span
              className="max-w-[150px] cursor-pointer truncate text-primary sm:max-w-[240px]"
              title={value}
              onClick={() => navigate(`/company-info/${data?.uuid}/dashboard`)}
            >
              {value}
            </span>
            <button
              type="button"
              onClick={() => handleManageCompany(data)}
              className="shrink-0 rounded-md border border-primary px-2.5 py-1 text-[12px] font-semibold text-primary hover:bg-primary hover:text-white"
            >
              Manage
            </button>
          </div>
        );
      },
    },
    {
      header: "Status",
      accessor: "plan_status",
      cell: (val) => (
        <span className={`${PlanStatusMap[val] || "text-primary"}`}>
          {val?.charAt(0).toUpperCase() + val?.slice(1).toLowerCase() || "---"}
        </span>
      ),
    },
    {
      header: "Plan",
      accessor: "plan",
      cell: (_, data) => {
        const costField =
          DURATION_COST_FIELD_MAP[data?.plan_duration] || "monthly_cost";

        const cost = data?.plan?.[costField];
        return data?.plan ? (
          <div className="flex flex-col">
            <span>{data?.plan?.plan_name} </span>
            <span className="text-xs text-green">
              {data?.is_trial === "Y"
                ? "Trial"
                : PlanDurationMap[data?.plan_duration]}
              <span className="text-gray-600 ml-1">{`${data?.is_trial === "Y" ? "($0)" : cost ? `($${cost})` : "($0)"
                }`}</span>
            </span>
          </div>
        ) : (
          "---"
        );
      },
    },
    {
      header: "Plan period",
      accessor: "plan_start_date",
      isSubHeader: true,
      cell: (val, data) => {
        const start = moment(data?.plan_start_date).startOf("day");
        const end = moment(data?.plan_expiration_date).startOf("day");
        const today = moment().startOf("day");
        const days = end.diff(start, "days");
        const daysToExpiry = end.diff(today, "days");
        let statusLabel = "";
        let statusColor = "text-green";

        if (daysToExpiry === 0) {
          statusLabel = "Plan Renewal";
        } else if (daysToExpiry === 1) {
          statusLabel = "Upcoming Renew Plan";
        } else if (daysToExpiry < 0) {
          statusLabel = "Overdue";
          statusColor = "text-red-600";
        }
        return (
          <div className="flex flex-col ">
            {data?.plan_start_date && data?.plan_expiration_date ? (
              <div className="flex justify-between text-sm">
                <div className="flex flex-col items-start">
                  <span>{formatDate(data.plan_start_date)}</span>
                  {data.is_trial === "Y" && (
                    <span className="text-xs text-gray-500">{`Trial ${days} days`}</span>
                  )}
                </div>

                <span className="mx-1">-</span>

                <div className="flex flex-col min-w-32">
                  <span>{formatDate(data.plan_expiration_date)}</span>
                  {statusLabel && (
                    <span className={`text-xs ${statusColor}`}>
                      {statusLabel}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <span>---</span>
            )}
          </div>
        );
      },
    },
    {
      header: "Seats",
      accessor: "licenses",
      isSubHeader: true,
      subHeader: (
        <div className="flex justify-center pt-1">
          <small className="border-r border-gray-200 last:border-0 pr-2 leading-none font-normal w-1/4 text-center">
            Total
          </small>
          <small className="border-r border-gray-200 last:border-0 px-2 leading-none font-normal w-2/5 text-center">
            Used
          </small>
          <small className="border-r border-gray-200 last:border-0 pl-2 leading-none font-normal w-1/3 text-center">
            Revoked
          </small>
        </div>
      ),
      cell: (val, data) => (
        <>
          <div className="flex items-center">
            <small className="border-r border-gray-200 last:border-0 pr-2 leading-none font-normal w-1/4 flex justify-center">
              {val ?? 0}
            </small>
            <small className="border-r border-gray-200 last:border-0 px-2 leading-none font-normal w-2/5 flex justify-center">
              {val - (data?.revoked_license_count ?? 0)}
            </small>
            <small className="border-r border-gray-200 last:border-0 pl-2 leading-none font-normal w-1/3 flex justify-center">
              {data?.revoked_license_count ?? 0}
            </small>
          </div>
        </>
      ),
    },
    {
      header: "Wallet",
      accessor: "amount",
      isSubHeader: true,
      cell: (value: string) => (
        <span className="flex justify-center tabular-nums">
          ${Number(value ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      ),
    },
    {
      header: "Numbers",
      accessor: "did_count",
      isSubHeader: true,
      cell: (val) => (
        <div className="flex justify-center items-center">
          <span className="inline-flex items-center justify-center p-1 text-sm font-medium text-white bg-primary rounded-full w-5 h-5">
            {val ?? 0}
          </span>
        </div>
      ),
    },
    {
      header: "Sites",
      accessor: "site_count",
      isSubHeader: true,
      cell: (val) => (
        <div className="flex justify-center items-center">
          <span className="inline-flex items-center justify-center p-1 text-sm font-medium text-white bg-primary rounded-full w-5 h-5">
            {val ?? 0}
          </span>
        </div>
      ),
    },
    {
      header: "Verified",
      accessor: "kyc_status",
      isSubHeader: true,
      subHeader: (
        <div className="flex justify-center pt-1">
          <small className="border-r border-gray-200 last:border-0 pr-2 leading-none font-normal w-1/4 text-center">
            Email
          </small>
          <small className="border-r border-gray-200 last:border-0 px-2 leading-none font-normal w-2/5 text-center">
            Payment
          </small>
          <small className="border-r border-gray-200 last:border-0 pl-2 leading-none font-normal w-1/4 text-center">
            Number
          </small>
        </div>
      ),
      cell: (val, data) => (
        <>
          <div className="flex items-center">
            <small className="border-r border-white last:border-0 pr-2 leading-none font-normal w-1/3 flex justify-center">
              {data?.email_verified ? (
                <Check className="w-4 h-4 text-green" />
              ) : (
                <CloseIcon className="w-[17px] h-2.5 text-red" />
              )}
            </small>
            <small className="border-r border-white last:border-0 px-2 leading-none font-normal w-1/3 flex justify-center">
              {data?.payment_verified ? (
                <Check className="w-4 h-4 text-green" />
              ) : (
                <CloseIcon className="w-[17px] h-2.5 text-red" />
              )}
              {/* <span className={`${val === "Y" ? "text-green" : "text-red"}`}>
                {val === "Y" ? "Yes" : "No"}
              </span> */}
            </small>
            <small className="border-r border-white last:border-0 pl-2 leading-none font-normal w-1/3 flex justify-center">
              {data?.free_did ? (
                <Check className="w-4 h-4 text-green" />
              ) : (
                <CloseIcon className="w-[17px] h-2.5 text-red" />
              )}
            </small>
          </div>
        </>
      ),
    },
    {
      header: "Created",
      accessor: "created_at",
      cell: (value: string) => formatDate(value),
    },
    {
      header: "Actions",
      accessor: "action",
      cell: (_, props) => {
        return (
          <span className="flex mt-2 text-center">
            <span className="text-secondary-900 hover:text-secondary-900/80">
              <FormSelect
                bgClasses="bg-none"
                extraClasses="border-0 shadow-none"
                btnMinWidth="min-w-1"
                padding="p-1.5"
                icon={
                  <Icon name="MenuDots" className="rotate-90 w-4 h-4 ml-auto" />
                }
                options={optionsAssigned(props)}
                isActionDropdown={true}
                rowData={props}
              />
            </span>
          </span>
        );
      },
    },
  ];
  const optionsAssigned = (props) => {
    const options = [
      {
        id: 1,
        name: "View",
        value: "view",
        icon: <Icon name="EyeLine" className="w-4 h-4" />,
        cb: () =>
          navigate(`/company-info/${props?.uuid}/dashboard`, {
            state: { company_uuid: props?.uuid },
          }),
      },
      ...(props?.plan_status === "ACTIVE"
        ? [
          {
            id: 3,
            name: "Deactivate",
            value: "deactivate",
            icon: <CloseIcon className="w-4 h-4 text-red" />,
            cb: () => {
              handleChangeUserStatus({
                type: "company_plan",
                action: "EXPIRED",
                uuid: props?.uuid,
              });
            },
          },
        ]
        : [
          {
            id: 3,
            name: "Activate",
            value: "activate",
            icon: <Check className="w-4 h-4 text-green" />,
            cb: () => {
              handleChangeUserStatus({
                type: "company_plan",
                action: "ACTIVE",
                uuid: props?.uuid,
              });
            },
          },
        ]),
      {
        id: 3,
        name: "Manage",
        value: "manage",
        icon: <Icon name="Pen" />,
        cb: () => handleManageCompany(props),
      },
      {
        id: 4,
        name: "Log in to dashboard",
        value: "login",
        icon: <User className="w-4 h-4" />,
        cb: () => {
          handleLogintoDashboard(props);
        },
      },
      // {
      //   id: 5,
      //   name: "Assign DID Number",
      //   value: "assign_did_number",
      //   icon: <User className="w-5 h-5" />,
      //   cb: () => {
      //     handleAssignDIDNumber(props);
      //   },
      // },
    ].filter(Boolean);

    return options;
  };



  return (
    <>
      {/* <section className="w-full bg-white flex overflow-y-auto"> */}
      <section className="w-full bg-white flex">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col">
            <div className="pb-3 gap-6 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <Search
                  placeholder="Company name or user email"
                  aria-label="Search companies by name or user email"
                  mainClasses="w-full sm:w-80"
                  inputClasses="h-10 mcm-sentence"
                  onChange={(e) => setSearch(e.target.value)}
                  extraClasses="h-full"
                  value={search}
                />
                {/* phones: icons only (each keeps its name for screen readers) */}
                <div className="flex w-full justify-end gap-2 sm:w-auto">
                  <CommonButton
                    btnType="button"
                    aria-label="Filters"
                    padding="px-3 py-2 lg:py-1.5 xl:py-2"
                    bgColor="bg-white"
                    border="border-[#009FC9]"
                    submitText={<span className="hidden sm:inline">Filters</span>}
                    hoverBgColor="hover:bg-[#009FC9]/90"
                    textColor="text-[#009FC9]"
                    extraClasses="hover:text-white"
                    // contentClasses="flex-row-reverse"
                    isIcon={true}
                    Icon={<FilterLine className="w-5 h-5" />}
                    onClick={() => handleFilter()}
                  />
                  <CommonButton
                    btnType="button"
                    bgColor="bg-white"
                    border="border-[#009FC9]"
                    hoverBgColor="hover:bg-[#009FC9]/90"
                    textColor="text-[#009FC9]"
                    extraClasses="hover:text-white"
                    aria-label="Summary"
                    padding="px-3 py-2 lg:py-1.5 xl:py-2"
                    submitText={<span className="hidden sm:inline">Summary</span>}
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
                    aria-label="Add company"
                    padding="px-3 py-2 lg:py-1.5 xl:py-2"
                    submitText={<span className="hidden sm:inline">Add company</span>}
                    hoverBgColor="hover:bg-[#009FC9]/90"
                    textColor="text-[#009FC9]"
                    extraClasses="hover:text-white"
                    // contentClasses="flex-row-reverse"
                    isIcon={true}
                    Icon={<Icon name="AddIcon" />}
                    onClick={handleAddCompany}
                  />
                  <CommonButton
                    btnType="button"
                    bgColor="bg-white"
                    border="border-[#009FC9]"
                    hoverBgColor="hover:bg-[#009FC9]/90"
                    textColor="text-[#009FC9]"
                    extraClasses="hover:text-white"
                    contentClasses="flex-row-reverse"
                    aria-label="Refresh list"
                    padding="px-3 py-2 lg:py-1.5 xl:py-2"
                    title="Refresh list"
                    isIcon={true}
                    Icon={<Refresh className="w-5 h-5" />}
                    onClick={() => handleRefetchTableData()}
                  />
                </div>
              </div>
            </div>
            {tabSummary.collapse && (
              <Summary
                summaryData={logsData}
                summaryHeader="Companies"
                setPlanLogKey={setPlanLogKey}
                isSummaryForPlan={commonTableData?.data?.result?.planBreakdown?.length > 0}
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
                    fields={companyfilterFields(planListData || [])}
                    ref={filterRef}
                    onFilterChange={handleFilterChange}
                  />
                </div>
                <DateDropdown
                  {...{
                    dropdownVal,
                    setDropdownVal,
                  }}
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
            {selectedList.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-3 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2">
                <span className="text-sm font-semibold text-grey-900">
                  {`${selectedList.length} selected`}
                </span>
                <CommonButton
                  btnType="button"
                  submitText="Manage selected"
                  onClick={handleManageSelected}
                />
                <button
                  type="button"
                  className="rounded-md px-2 py-1.5 text-sm font-medium text-grey-700 hover:bg-white hover:text-grey-900"
                  onClick={() => setSelected({})}
                >
                  Clear
                </button>
              </div>
            )}
            <div>
              <CommonTable
                {...{
                  queryKey: "getCompanyList",
                  queryFn: getList,
                  columns: callColumns,
                  mainClass: COMPANY_COLUMN_STAYS,
                  search,
                  filters: isFilter ? filters : [],
                  log_key: tabSummary.summarySelected.plan_uuid
                    ? "plan_uuid"
                    : tabSummary.summarySelected?.key,
                  setTableDataResult: setCommonTableData,
                  setCommonTableData: setPageRows,
                  ...(tabSummary.summarySelected?.plan_uuid && {
                    value: tabSummary.summarySelected.plan_uuid,
                  }),
                }}
                ref={tableRef}
              />
            </div>
          </div>
        </div>
        <DashboardLoginDialog
          dahsboardDialogData={dialogData}
          setDialogData={setDialogData}
        />
        <AssignDIDNumber
          dahsboardDialogData={assignDIDNumberData}
          setDialogData={setAssignDIDNumberData}
        />
      </section>
    </>
  );
};

export default Company;
