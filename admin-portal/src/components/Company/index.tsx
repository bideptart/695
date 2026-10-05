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
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import {
  COMPANY_FILTER_FIELDS,
  companyfilterFields,
  dropdownDateInitialVal,
  PLAN_OPTIONS,
  summaryData,
} from "@/constants";
import { usePlanList } from "@/hooks/usePlanlist";
import Summary from "../Billing/summary";
import { DateDropdown } from "@/Widgets";
import AddCompanyDrawer from "./AddCompanyDrawer";
import { activateDeactivateUserCompany } from "../DIDNumber/action";
import { showSuccessToast } from "@/Widgets/Toaster";
import ManageCompanyDrawer from "./ManageCompanyDrawer";
import BulkManageDrawer from "./BulkManageDrawer";
import { setCloseDrawer, setOpenDrawer } from "@/services/redux/drawerSlice";
import { useDispatch } from "react-redux";
import conf from "@/conf";
import Dialog from "@/Widgets/Dialog";
import DashboardLoginDialog from "./DashboardLoginDialog";
import { CYCLES } from "@/lib/planState";
import AssignDIDNumber from "./assign-did-number";
import CompanyCards from "./CompanyCards";
import { CountsCell, PeriodCell, PlanCell, SeatsCell, StatusCell, VerifiedCell, WalletCell } from "./CompanyCells";
import { createdOf, headlineChips } from "./companyRow";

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

/* The table's look, laid over the shared table from here: a quieter header,
   taller rows that hold two lines, and a row that answers the pointer. */
const TABLE_LOOK =
  "[&_th]:bg-[#f8fafc]! [&_th]:py-2! [&_th]:text-[11.5px] [&_th_p]:text-[11.5px]! [&_th_p]:whitespace-nowrap [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-[0.05em] [&_th]:text-grey-700! [&_th]:border-r-0! [&_td]:border-r-0! [&_td]:py-2.5! [&_td]:align-middle [&_td]:bg-white! [&_tbody_tr:hover_td]:bg-[#f8fbfd]!";

/* Below 1024 px the cards stand in for the table: the table is not drawn, and
   its box - which still says "loading", "nothing found" or "could not load" -
   takes only the room that needs. */
const COMPANIES_TABLE = "min-w-0 max-lg:[&_table]:hidden max-lg:[&_.table-scroll]:h-auto! max-lg:[&_.table-scroll]:border-0 max-lg:[&_.table-scroll]:overflow-visible";

/* The table fits a 1366 px laptop - and 1280 - with nothing to scroll
   sideways: cells a little tighter, "Created on" left out below 1440 px (it
   stays on the card, and in the company name's tooltip), numbers and sites in
   one column, the verified checks as three marks, and the Actions heading said
   to a screen reader only, above its menu button. The first column is picked
   out by its position, as the sticky company column is. */
const TABLE_FITS =
  "[&_th]:px-1! [&_td]:px-1! min-[1536px]:[&_th]:px-1.5! min-[1536px]:[&_td]:px-1.5! min-[1920px]:[&_th]:px-2! min-[1920px]:[&_td]:px-2! max-[1439px]:[&_th:nth-child(1)]:hidden max-[1439px]:[&_td:nth-child(1)]:hidden";

/* The pager on one line where it fits, and wrapping cleanly where it does not:
   "Total: 5" never splits, and the page buttons keep their size. */
const PAGER_FITS =
  "flex-wrap gap-x-4 gap-y-2 rounded-xl py-1! [&>small]:whitespace-nowrap [&>small]:text-[12.5px] [&>div]:flex-wrap [&>div]:gap-x-4 [&>div]:gap-y-2";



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
      header: "Created on",
      accessor: "created_at",
      cell: (_, data) => <span className="whitespace-nowrap tabular-nums text-[13px] text-grey-800">{createdOf(data) ?? "—"}</span>,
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
      cell: (value: string, data) => (
        <span className="flex items-center gap-2 whitespace-nowrap">
          <span
            role="link"
            tabIndex={0}
            className="max-w-[150px] cursor-pointer truncate text-[13px] font-semibold text-secondary hover:text-primary-500 hover:underline min-[1024px]:max-w-[112px] min-[1366px]:max-w-[160px] min-[1440px]:max-w-[112px] min-[1536px]:max-w-[160px] min-[1920px]:max-w-[240px]"
            title={createdOf(data) ? `${value} - customer since ${createdOf(data)}` : value}
            onClick={() => navigate(`/company-info/${data?.uuid}/dashboard`)}
            onKeyDown={(event) => event.key === "Enter" && navigate(`/company-info/${data?.uuid}/dashboard`)}
          >
            {value}
          </span>
          <button
            type="button"
            onClick={() => handleManageCompany(data)}
            className="shrink-0 rounded-lg border border-primary/50 bg-white px-2 py-1 text-[12px] font-semibold text-primary-500 transition-colors hover:border-primary hover:bg-primary hover:text-white"
          >
            Manage
          </button>
        </span>
      ),
    },
    {
      header: "Status",
      accessor: "plan_status",
      cell: (_, data) => <StatusCell row={data} />,
    },
    {
      header: "Plan",
      accessor: "plan",
      cell: (_, data) => <PlanCell row={data} />,
    },
    {
      header: "Plan period",
      accessor: "plan_start_date",
      cell: (_, data) => <PeriodCell row={data} />,
    },
    {
      header: "Seats",
      accessor: "licenses",
      cell: (_, data) => <SeatsCell row={data} />,
    },
    {
      header: <span className="block text-right">Wallet</span>,
      accessor: "amount",
      cell: (value) => <WalletCell value={value} />,
    },
    {
      header: <span className="block whitespace-normal text-center leading-tight">Numbers · Sites</span>,
      accessor: "did_count",
      cell: (_, data) => <CountsCell row={data} />,
    },
    {
      header: "Verified",
      accessor: "kyc_status",
      cell: (_, data) => <VerifiedCell row={data} />,
    },
    {
      header: <span className="sr-only">Actions</span>,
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



  /* The figures the list sends with every page (its `logs`), as the header's chips. */
  const chips = headlineChips(commonTableData?.data?.result?.logs);
  const narrowedBy = tabSummary.summarySelected?.key || null;
  const chooseChip = (chip) => {
    /* The same narrowing the Summary panel applies: the chip's own summary key.
       "Total", or the chip already chosen, clears it. */
    const item = chip.key && chip.key !== narrowedBy ? logsData.find((entry) => entry.key === chip.key) || { key: chip.key } : {};
    setIsFiltered(false);
    setTabSummary((prev) => ({ ...prev, summarySelected: item }));
    setPlanLogKey(false);
  };

  const toolButton =
    "inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#d5e3ec] bg-white px-3 text-[13px] font-medium text-secondary shadow-[0_1px_2px_rgba(16,24,40,0.05)] outline-none transition-colors hover:border-primary hover:text-primary-500 focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none";

  return (
    <>
      {/* The page scrolls as one below 1024 px, where the companies are cards;
          from 1024 px the table scrolls in its own box, as it always has. */}
      <section className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-y-auto overflow-x-hidden bg-white" data-testid="companies">
        {/* From 1024 px the table's box takes the height that is left (the
            shared table works it out from the window, keeping 85 px for the
            pager): the bottom padding stays small so the page itself never
            has to scroll as well - one scroller, the table's. */}
        <div className="flex w-full min-w-0 flex-col gap-3 px-3 pb-2 pt-3 lg:px-4 lg:pt-4">
          {/* What this is, and the figures the list sends. */}
          {/* One row where it fits - the title, then the figures - and the
              sentence under it only where there is height to spare: on a
              laptop with the browser's bars the list keeps the room. */}
          <header className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="text-[20px]! font-semibold leading-8 tracking-[-0.01em] text-secondary">Companies</h1>
            {chips.length ? (
              <div className="flex min-w-0 flex-wrap gap-1.5" role="group" aria-label="Companies by state" data-testid="companies-chips">
                {chips.map((chip) => {
                  const chosen = chip.key ? narrowedBy === chip.key : !narrowedBy;
                  const narrows = chip.key !== null || chip.label === "Total";
                  const tone = {
                    green: "bg-[#12805c]",
                    blue: "bg-[#2b6fd6]",
                    red: "bg-[#b42318]",
                    amber: "bg-[#b07d18]",
                    slate: "bg-[#64748b]",
                  }[chip.tone];
                  return (
                    <button
                      key={chip.label}
                      type="button"
                      disabled={!narrows}
                      aria-pressed={narrows ? chosen : undefined}
                      onClick={() => narrows && chooseChip(chip)}
                      title={narrows ? (chip.key ? `Show ${chip.label.toLowerCase()} companies only` : "Show every company") : undefined}
                      className={`inline-flex h-8 items-center gap-2 rounded-full border px-3 text-[12.5px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-default motion-reduce:transition-none ${
                        chosen && narrows ? "border-primary bg-primary-600 text-primary-900" : "border-[#dfe7f0] bg-white text-grey-900 enabled:hover:border-primary"
                      }`}
                      data-testid={`companies-chip-${chip.label.toLowerCase().replace(/\s+/g, "-")}`}
                    >
                      <i aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${tone}`} />
                      {chip.label}
                      <span className="font-semibold tabular-nums text-secondary">{chip.count.toLocaleString("en-US")}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div className="w-full min-w-0 text-[12.5px] leading-5 text-grey-800 lg:truncate [@media(max-height:760px)]:hidden">
              Every company on the platform: its plan, status, seats and wallet. Manage one, or select several to manage together.
            </div>
          </header>

          {/* Find, narrow, add, refresh. Each says what it is wherever it fits. */}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Search
              placeholder="Company name or user email"
              aria-label="Search companies by name or user email"
              mainClasses="w-full sm:w-80 sm:flex-none"
              inputClasses="h-10 mcm-sentence"
              onChange={(e) => setSearch(e.target.value)}
              extraClasses="h-full"
              value={search}
            />
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-start gap-2 sm:justify-end">
              <button type="button" aria-label="Filters" aria-pressed={isFilter} onClick={() => handleFilter()} className={`${toolButton} ${isFilter ? "border-primary bg-primary-600 text-primary-900" : ""}`}>
                <FilterLine className="h-4 w-4" aria-hidden="true" />
                <span className="max-[359px]:sr-only">Filters</span>
              </button>
              <button type="button" aria-label="Summary" aria-expanded={tabSummary.collapse} onClick={() => handleSummary()} className={`${toolButton} ${tabSummary.collapse ? "border-primary bg-primary-600 text-primary-900" : ""}`}>
                <Chevron className={`h-4 w-4 transition-transform motion-reduce:transition-none ${tabSummary.collapse ? "rotate-180" : ""}`} aria-hidden="true" />
                <span className="max-[359px]:sr-only">Summary</span>
              </button>
              <button
                type="button"
                aria-label="Add company"
                onClick={handleAddCompany}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-primary bg-primary px-3 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(16,24,40,0.08)] outline-none transition-colors hover:bg-primary-500 focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none"
              >
                <Icon name="AddIcon" />
                <span className="max-[359px]:sr-only">Add company</span>
              </button>
              <button type="button" aria-label="Refresh list" title="Refresh list" onClick={() => handleRefetchTableData()} className={`${toolButton} w-10 px-0`}>
                <Refresh className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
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
            <div className="flex w-full min-w-0 flex-wrap justify-end gap-1 rounded-xl border border-gray-200 bg-gray-50 p-2">
              <div>
                <CommonFilter fields={companyfilterFields(planListData || [])} ref={filterRef} onFilterChange={handleFilterChange} />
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
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/40 bg-primary-600 px-3 py-2" data-testid="companies-selected">
              <span className="text-sm font-semibold text-grey-900">{`${selectedList.length} selected`}</span>
              <CommonButton btnType="button" submitText="Manage selected" onClick={handleManageSelected} />
              <button
                type="button"
                className="rounded-md px-2 py-1.5 text-sm font-medium text-grey-700 hover:bg-white hover:text-grey-900"
                onClick={() => setSelected({})}
              >
                Clear
              </button>
            </div>
          )}

          {/* Below 1024 px: a card a company - the same rows the table holds,
              the same actions, and no sideways scroll. */}
          <CompanyCards
            rows={rowsOnPage}
            selected={selected}
            allOnPageSelected={allOnPageSelected}
            onTogglePage={togglePage}
            onToggle={toggleCompany}
            onManage={handleManageCompany}
            onOpen={(row) => navigate(`/company-info/${row?.uuid}/dashboard`)}
            actions={optionsAssigned}
          />

          <div className={`${COMPANIES_TABLE} ${TABLE_LOOK} ${TABLE_FITS}`}>
            <CommonTable
              {...{
                queryKey: "getCompanyList",
                queryFn: getList,
                columns: callColumns,
                mainClass: COMPANY_COLUMN_STAYS,
                paginationClass: PAGER_FITS,
                search,
                filters: isFilter ? filters : [],
                log_key: tabSummary.summarySelected.plan_uuid ? "plan_uuid" : tabSummary.summarySelected?.key,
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
        <DashboardLoginDialog dahsboardDialogData={dialogData} setDialogData={setDialogData} />
        <AssignDIDNumber dahsboardDialogData={assignDIDNumberData} setDialogData={setAssignDIDNumberData} />
      </section>
    </>
  );
};

export default Company;
