//@ts-nocheck
import { FC, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { useDispatch } from "react-redux";
import {
  AddIcon,
  Check,
  CloseIcon,
  FilterLine,
  MenuDots,
  Pen,
  Refresh,
  TrashBin,
  User,
} from "@/assets/Icons";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import {
  Search,
  FormSelect,
  ConfirmationAlert,
  SideDrawer,
  Dialog,
} from "@/Widgets";
import { CommonButton, CommonTable, TextInput } from "@/components";
import { deletePlan, PlanList, updatePlanStatus } from "./action";
import AddPlanDrawer from "./AddPlanDrawer";
import { dropdownInitialVal } from "../Rates/constant";
import { showSuccessToast } from "@/Widgets/Toaster";
import { Icon } from "../../assets";
import FeatureWithTrialTab from "./Features";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { PLAN_STATUS, PRODUCT_LINE_ORDER, ProductLineOptions, productLineLabel, BILLING_MODEL_LABELS, BILLING_MODEL } from "./constant";
import CostDetails from "./CostDetails";
import UpsertCarrier from "../Carrier/UpsertCarrier";
import FeaturesForAccess from "./accessFeatures";

const isEnabledFlag = (value) => {
  if (typeof value === "string") {
    return ["1", "Y", "YES", "TRUE"].includes(value.toUpperCase());
  }

  return value === true || value === 1;
};

/* The ladder, as the admin reads it: products in the order the pricing page
   shows them, and inside a product the rungs bottom-up. `tier_rank` is the
   rung's place; `sort_order` still breaks a tie inside one rung, and the
   monthly price breaks a tie after that - the same rule the public page
   follows, so the two lists never disagree about what comes first.

   It is applied to the page the API returned rather than in the query,
   because the list route can only order by one column. */
const productIndex = (plan) => {
  const position = PRODUCT_LINE_ORDER.indexOf(String(plan?.product_line || "").toUpperCase());
  return position === -1 ? PRODUCT_LINE_ORDER.length : position;
};

const monthlyPriceOf = (plan) => {
  const monthly = Array.isArray(plan?.cost) ? plan.cost.find((entry) => entry?.type === "MONTHLY") : null;
  const price = Number(monthly?.original_price);
  return Number.isNaN(price) ? Number.MAX_SAFE_INTEGER : price;
};

export const inLadderOrder = (rows = []) =>
  [...rows].sort(
    (a, b) =>
      productIndex(a) - productIndex(b) ||
      (Number(a?.tier_rank) || 0) - (Number(b?.tier_rank) || 0) ||
      (Number(a?.sort_order) || 0) - (Number(b?.sort_order) || 0) ||
      monthlyPriceOf(a) - monthlyPriceOf(b),
  );

/* The list query, with the rows put in ladder order on the way through. The
   response shape is left exactly as it was: CommonTable reads the rows out of
   it and the pagination reads the counts. */
const PlanListInLadderOrder = async (payload) => {
  const response = await PlanList(payload);
  const rows = response?.data?.result?.rows;

  if (Array.isArray(rows)) {
    response.data.result.rows = inLadderOrder(rows);
  } else if (Array.isArray(response?.result?.rows)) {
    response.result.rows = inLadderOrder(response.result.rows);
  } else if (Array.isArray(response?.data)) {
    response.data = inLadderOrder(response.data);
  }

  return response;
};

/* One product at a time, or all of them. `product_line` is a real column, so
   the tab is sent as an ordinary filter and the count under the table stays
   honest about how many plans the product has. */
const ALL_PRODUCTS = "ALL";
const PRODUCT_TABS = [{ label: "All products", value: ALL_PRODUCTS }, ...ProductLineOptions];

const isCustomPlan = (plan) => {
  if (plan?.custom_plan !== undefined && plan?.custom_plan !== null) {
    return isEnabledFlag(plan.custom_plan);
  }

  return !isEnabledFlag(plan?.is_default);
};

/* Same rule as the public page and the drawer: a trial period makes a trial
   plan. is_trial alone counts only when no period is set. */
const isTrialPlan = (plan) => {
  if (Number(plan?.trial_period) > 0) return true;
  if (plan?.is_trial !== undefined && plan?.is_trial !== null) {
    return isEnabledFlag(plan.is_trial);
  }
  return false;
};

/* Which actions a row offers, as data. Pure, so the rule can be checked
   without a browser (scratchpad ssr-smoke.tsx does). Names and order are the
   ones the menu has always shown; the component attaches icons and handlers.
   `is_default` is tinyint(1) and arrives as the number 0 or 1 - it is 0 for
   every plan in production today, so every row gets Edit and Delete. */
export const rowActionsFor = (plan) => [
  ...(isEnabledFlag(plan?.is_default)
    ? []
    : [
        { id: 2, name: "Edit", value: "edit", kind: "edit" },
        { id: 3, name: "Delete", value: "delete", kind: "delete" },
      ]),
  ...(plan?.status === PLAN_STATUS.ACTIVE ? [{ id: 4, name: "Deactivate", value: "deactivate", kind: "deactivate" }] : []),
  ...(plan?.status === PLAN_STATUS.DEACTIVE ? [{ id: 5, name: "Activate", value: "activate", kind: "activate" }] : []),
  { id: 6, name: "Role access", value: "role-access", kind: "role-access" },
];

const ROW_ACTION_ICONS = {
  edit: <Icon name="Pen" />,
  delete: <Icon name="TrashBin" />,
  deactivate: <Icon name="CloseIcon" className="w-[17px] h-2.5 text-red" />,
  activate: <Check className="w-4 h-4 text-green" />,
  "role-access": <User className="w-5 h-5" />,
};

const filterFields = [
  {
    type: "select",
    key: "is_default",
    placeholder: "Select Plan type",
    mainWidth: "w-1full",
    options: [{ label: "Custom", value: "0" }, { label: "Default", value: "1" }],
  },
  {
    type: "select",
    key: "status",
    placeholder: "Select Plan status",
    mainWidth: "w-1full",
    options: [{ label: "Active", value: "A" }, { label: "Inactive", value: "D" }],
  },
  {
    type: "date",
    key: "date",
    // placeholder: "Enter plan name",
    // mainClasses: "w-full max-w-44",
  },
];

const Plans: FC = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [showFeatureDrawer, setShowFeatureDrawer] = useState({
    featureDrawer: false,
    featureDrawerData: {},
  });
  const [initialData, setInitialData] = useState();
  const [showFeatures, setShowFeatures] = useState(false);
  const filterRef = useRef(null);
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const [productTab, setProductTab] = useState<string>(ALL_PRODUCTS);
  const [selectedTab, setSelectedTab] = useState<string>("Call");
  const tableRef = useRef(null);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const queryClient = useQueryClient();
  const [dropdownVal, setDropdownVal] = useState(dropdownInitialVal);
  const [costData, setCostData] = useState({
    costModal: false,
    costDataDetails: [],
  });


  const { register, setValue, watch, reset } = useForm({
    defaultValues: {
      plan_name: "",
      extension: "",
    },
  });

  const { mutate: mutateUpdatePlanStatus } = useMutation({
    mutationFn: updatePlanStatus,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["planList"] });
      /* The API answers {success, data: {message}}: "Plan activated
         successfully" / "Plan deactivated successfully". */
      showSuccessToast(data?.data?.message || data?.message || "Plan Updated Successfully");
    },
  });

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
  };

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

  const handleTableDataRefetch = () => {
    if (tableRef?.current) {
      tableRef?.current.refetchTable();
    }
  };

  const handleReset = () => {
    setSearch("");
    setProductTab(ALL_PRODUCTS);
    setDropdownVal(dropdownInitialVal);
    setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };





  const optionsAssigned = (props) => {
    const handlers = {
      edit: (initialData) => {
        dispatch(
          setOpenDrawer({
            content: (
              <AddPlanDrawer
                drawerConfig={{
                  title: "Update Plan",
                  width: "75%",
                }}
                initialData={initialData}
              />
            ),
            header: false,
          })
        );
      },
      delete: (row) => {
        setShowDeleteConfirmation(row);
      },
      deactivate: () => {
        mutateUpdatePlanStatus({
          id: props?.uuid,
          status: PLAN_STATUS.DEACTIVE,
        });
      },
      activate: () => {
        mutateUpdatePlanStatus({
          id: props?.uuid,
          status: PLAN_STATUS.ACTIVE,
        });
      },
      "role-access": () => {
        setInitialData(props);
        setShowFeatures(true);
      },
    };

    return rowActionsFor(props).map(({ kind, ...option }) => ({
      ...option,
      icon: ROW_ACTION_ICONS[kind],
      cb: handlers[kind],
    }));
  };

  const { mutate: mutateDeletePlan } = useMutation({
    mutationFn: deletePlan,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["planList"] });
      showSuccessToast("Plan Deleted Successfully");
    },
  });



  const callColumns = [
    {
      header: "Name",
      accessor: "plan_name",
      cell: (value, data) => (
        <small
          className="flex  cursor-pointer text-primary hover:text-primary/80"
          onClick={() =>
            navigate(`/company-plan-details/${data?.uuid}`, {
              state: { planData: data },
            })
          }
        >
          {value}
        </small>
      ),
    },
    {
      header: "Product",
      accessor: "product_line",
      isSubHeader: true,
      /* Where the plan sits: which product sells it, which rung it is, and
         where that rung is in the ladder. The rank is shown even at 0,
         because 0 is a real position here - it is the first rung - unlike
         `sort_order`, which is 0 on every plan that nobody has ordered. */
      cell: (_, data) => {
        const product = productLineLabel(data?.product_line);
        const tier = String(data?.tier || "").trim();
        const rank = `#${Number(data?.tier_rank) || 0}`;
        const model = String(data?.billing_model || BILLING_MODEL.PER_SEAT).toUpperCase();

        return (
          <small className="flex flex-col items-center text-center" title={[product, tier, rank].filter(Boolean).join(" · ")}>
            <span>{product}</span>
            <span className="text-grey-700">{[tier || "No tier set", rank].join(" · ")}</span>
            {model === BILLING_MODEL.PER_SEAT ? null : <span className="text-grey-700">{BILLING_MODEL_LABELS[model] || model}</span>}
          </small>
        );
      },
    },
    {
      header: "Licenses Limit",
      accessor: "licenses",
      isSubHeader: true,
      /* Three states, not two. `licenses` is `int NULL`, so a plan nobody has
         configured arrives as null - and the old `value === 0 ? "Unlimited" :
         value || 0` sent it down the `value || 0` branch and printed "0",
         which reads as "no licences allowed". Meanwhile a plan with a real 0
         printed "Unlimited". The two were exactly the wrong way round on
         screen. Number() also stops a string "0" from the API slipping past
         the strict comparison. */
      cell: (value) => {
        const notSet = value === null || value === undefined || value === "";
        const limit = Number(value);
        return (
          <small className="flex justify-center">
            {notSet ? (
              <span className="text-grey-700">Not set</span>
            ) : limit === 0 ? (
              "Unlimited"
            ) : (
              limit.toLocaleString("en-US")
            )}
          </small>
        );
      },
    },
    {
      header: "Trial",
      accessor: "is_trial",
      isSubHeader: true,
      cell: (_, data) => {
        const trialPeriod = Number(data?.trial_period || 0);

        return (
          <span className="flex justify-center">
            {isTrialPlan(data) ? (
              <span className="flex flex-col items-center">
                <Check className="w-4 h-4 text-green" />
                <small>
                  {trialPeriod
                    ? `${trialPeriod} ${trialPeriod === 1 ? "Day" : "Days"}`
                    : "Trial"}
                </small>
              </span>
            ) : (
              <span className="flex flex-col items-center">
                <Icon name="CloseIcon" className="w-[17px] h-2.5 text-red" />
                <small>No trial</small>
              </span>
            )}
          </span>
        );
      },
    },
    {
      header: "Pricing page",
      accessor: "show_on_pricing",
      isSubHeader: true,
      cell: (_, data) => (
        <small className="flex flex-col items-center">
          {/* The rank is only shown when there is one. Every plan currently
              carries sort_order 0 because nothing sets it, and printing
              "#0" on every row claimed an ordering that does not exist. */}
          <span>
            {Number(data?.show_on_pricing ?? 1) === 1
              ? Number(data?.sort_order) > 0
                ? `Shown · #${Number(data.sort_order)}`
                : "Shown"
              : "By link only"}
          </span>
          {Number(data?.is_popular) === 1 ? <span className="text-primary font-semibold">Most popular</span> : null}
          {isTrialPlan(data) ? <span className="text-grey-700">{data?.trial_requires_card === "N" ? "Trial: no card" : "Trial: card first"}</span> : null}
        </small>
      ),
    },
    {
      header: "Plan type",
      accessor: "custom_plan",
      isSubHeader: true,
      cell: (_, data) => (
        <small className="flex justify-center">
          {isCustomPlan(data) ? "Custom" : "Default"}
        </small>
      ),
    },
    {
      header: "Monthly cost",
      accessor: "cost",
      isSubHeader: true,
      /* `cost` is a JSON array of four billing periods. This read `cost[0]`,
         which happens to be MONTHLY in every row today but is only an array
         order, and it printed the bare number under a header that said
         "Cost($)" - so nobody could tell which of the four prices they were
         looking at. It also fell back to `0`, which shows a plan whose cost
         JSON is missing or malformed as free. Money is never rendered as zero
         on a missing value: see the "Not set" branch. */
      cell: (val, props) => {
        const cost = props?.cost;
        const monthly = Array.isArray(cost)
          ? cost.find((entry) => entry?.type === "MONTHLY")
          : null;
        const price = monthly?.original_price;
        const hasPrice = price !== null && price !== undefined && price !== "";
        /* A quoted plan publishes no price. Whatever number its cost rows
           still hold, printing it here would be the one place an admin could
           read a live price off a plan that has none. */
        const isQuoted = String(props?.billing_model || "").toUpperCase() === BILLING_MODEL.QUOTE;
        return (
          <>
            <div className="flex items-center justify-center gap-2">
              <small className="border-r min-w-10 border-white last:border-0 pr-2 leading-none font-normal flex justify-start">
                {isQuoted ? (
                  <span className="text-grey-700">Quoted</span>
                ) : hasPrice ? (
                  `$${Number(price).toFixed(2)}`
                ) : (
                  <span className="text-grey-700">Not set</span>
                )}
              </small>
              <button
                type="button"
                aria-label={`View all prices for ${props?.plan_name || "this plan"}`}
                title="All billing periods"
                className="rounded-md p-1 text-primary transition-colors hover:bg-primary/10"
                onClick={() =>
                  setCostData({
                    costModal: true,
                    costDataDetails: cost,
                  })
                }
              >
                <Icon name="EyeLine" />
              </button>
            </div>
          </>
        );
      },
    },

    {
      header: "Feature",
      accessor: "monthly_cost",
      isSubHeader: true,
      cell: (_, data) => (
        <span className="flex items-center justify-center">
          <button
            type="button"
            aria-label={`View features of ${data?.plan_name || "this plan"}`}
            title="Features"
            className="rounded-md p-1 text-primary transition-colors hover:bg-primary/10"
            onClick={() => {
              setShowFeatureDrawer({
                featureDrawer: true,
                featureDrawerData: data,
              });
            }}
          >
            <Icon name="EyeLine" />
          </button>
        </span>
      ),
    },
    {
      header: "Status",
      accessor: "status",
      isSubHeader: true,
      cell: (status) => (
        <span className="flex justify-center">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${status === "A" ? "bg-green/10 text-green" : "bg-grey-300 text-grey-700"}`}>
            <i className={`h-1.5 w-1.5 rounded-full ${status === "A" ? "bg-green" : "bg-grey-500"}`} />
            {status === "A" ? "Active" : "Inactive"}
          </span>
        </span>
      ),
      // cell: (_, data) => (
      //   <span
      //     className=" flex items-center justify-center"
      //     onClick={() => {
      //       //console.log({ inside: "feature" });
      //       setShowFeatures({ featureDrawer: true, featureDrawerData: data });
      //     }}
      //   >
      //     <Icon name="EyeLine" />
      //   </span>
      // ),
    },
    {
      header: "Action",
      accessor: "action",
      cell: (_, props) => {
        return (
          <span className="flex mt-2 text-center">
            <span className="text-secondary-900 hover:text-secondary-900/80">
              <FormSelect
                bgClasses="bg-none"
                extraClasses="border-0 shadow-none"
                btnMinWidth="min-w-1"
                padding="p-0"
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

  const handleAddPlan = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <AddPlanDrawer
            drawerConfig={{
              title: "Add Plan",
              width: "75%",
            }}
          />
        ),
        header: false,
      })
    );
  };

  return (
    <>
      <section className="min-h-full w-full bg-canvas">
        <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 px-4 py-6 sm:px-6">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-[24px] font-semibold tracking-tight text-secondary">Plans</h1>
              <p className="mt-1 max-w-[70ch] text-[13px] text-grey-700">
                What customers can buy. A plan's price, seats, numbers and features live here; the pricing page is written from it.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleFilter()}
                aria-pressed={isFilter}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${isFilter ? "border-primary bg-primary/10 text-primary" : "border-grey-400 bg-white text-grey-800 hover:border-primary hover:text-primary"}`}
              >
                <Icon name="SearchLine" className="h-4 w-4" />
                Search
              </button>
              <button
                type="button"
                onClick={() => handleTableDataRefetch()}
                aria-label="Refresh the list"
                title="Refresh"
                className="inline-flex items-center rounded-lg border border-grey-400 bg-white p-2 text-grey-800 transition-colors hover:border-primary hover:text-primary"
              >
                <Icon name="Refresh" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleAddPlan}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-800"
              >
                <Icon name="AddIcon" className="h-4 w-4" />
                Add plan
              </button>
            </div>
          </header>

          {isFilter && (
            <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-hairline bg-white p-3 shadow-[var(--shadow-card)]">
              <CommonFilter fields={filterFields} ref={filterRef} onFilterChange={handleFilterChange} />
              <Search placeholder="Search plans" inputClasses="h-full" onChange={(e) => setSearch(e.target.value)} extraClasses="h-full" value={search} />
              <button type="button" onClick={handleReset} className="rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-800 transition-colors hover:border-primary hover:text-primary">
                Reset
              </button>
            </div>
          )}

          {/* One product at a time. The plans are grouped and ordered by the
              ladder underneath, so "All products" still reads top to bottom
              as Business phone, Contact centre, Sales dialer, AI agent. */}
          <div role="tablist" aria-label="Product" className="flex flex-wrap items-center gap-1 rounded-xl border border-hairline bg-white p-1 shadow-[var(--shadow-card)]">
            {PRODUCT_TABS.map((tab) => {
              const isSelected = productTab === tab.value;

              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setProductTab(tab.value)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${isSelected ? "bg-primary text-white shadow-sm" : "text-grey-800 hover:bg-primary/5 hover:text-primary"}`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <CommonTable
            {...{
              queryKey: "planList",
              queryFn: PlanListInLadderOrder,
              columns: callColumns,
              search,
              filters: productTab === ALL_PRODUCTS ? filters : [...filters, { key: "product_line", value: productTab }],
              emptyTablePlaceholder: productTab === ALL_PRODUCTS ? "No Result Found!" : `No ${productLineLabel(productTab)} plans yet.`,
            }}
            ref={tableRef}
          />
        </div>
      </section>
      {showFeatureDrawer?.featureDrawer && (
        <SideDrawer
          isOpenProp={showFeatureDrawer?.featureDrawer}
          isHeaderProp={true}
          contentProp={
            <FeatureWithTrialTab
              isInputViewOnly={true}
              payloadProp={showFeatureDrawer?.featureDrawerData?.features}
              initialData={showFeatureDrawer?.featureDrawerData}

            />
          }
          drawerConfigProp={{ title: "Features", width: "60%" }}
          onClose={() =>
            setShowFeatureDrawer({
              featureDrawer: false,
              featureDrawerData: {},
            })
          }
        />
      )}
      {showFeatures && (
        <SideDrawer
          isOpenProp={showFeatures}
          isHeaderProp={true}
          contentProp={
            <FeaturesForAccess
              initialData={initialData}
              setShowFeatures={setShowFeatures}

            />
          }
          drawerConfigProp={{ title: "Role access Features", width: "60%" }}
          onClose={() => setShowFeatures(false)}
        />
      )}
      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        onConfirm={() => {
          mutateDeletePlan(showDeleteConfirmation?.uuid);
          setShowDeleteConfirmation(null);
        }}
        btnText="Delete"
        /* The API soft-deletes without checking whether anyone is on the
           plan, so the confirmation has to carry that warning. */
        message={
          showDeleteConfirmation?.status === PLAN_STATUS.ACTIVE
            ? `Delete "${showDeleteConfirmation?.plan_name}"? It is active: it leaves the pricing page at once, and customers already on it are not moved.`
            : `Delete "${showDeleteConfirmation?.plan_name}"? It is removed from the list; customers already on it are not moved.`
        }
      />
      <Dialog
        show={!!costData?.costModal}
        hideCancel
        hideSubmit
        showCloseIcon

        mainClass="w-[35%]"
        onClose={() =>
          setCostData({
            costModal: false,
            costDataDetails: [],
          })
        }
      >
        <CostDetails pricingDetails={costData?.costDataDetails} />
      </Dialog>
    </>
  );
};

export default Plans;
