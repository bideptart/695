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
import { PLAN_STATUS } from "./constant";
import CostDetails from "./CostDetails";
import UpsertCarrier from "../Carrier/UpsertCarrier";
import FeaturesForAccess from "./accessFeatures";

const isEnabledFlag = (value) => {
  if (typeof value === "string") {
    return ["1", "Y", "YES", "TRUE"].includes(value.toUpperCase());
  }

  return value === true || value === 1;
};

const isCustomPlan = (plan) => {
  if (plan?.custom_plan !== undefined && plan?.custom_plan !== null) {
    return isEnabledFlag(plan.custom_plan);
  }

  return !isEnabledFlag(plan?.is_default);
};

const isTrialPlan = (plan) => {
  if (plan?.is_trial !== undefined && plan?.is_trial !== null) {
    return isEnabledFlag(plan.is_trial);
  }

  return Number(plan?.trial_period) > 0;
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
      showSuccessToast(data?.message || "Plan Updated Successfully");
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
    setDropdownVal(dropdownInitialVal);
    setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };





  const optionsAssigned = (props) => {
    const options = [
      ...(props?.is_default
        ? []
        : [
          {
            id: 2,
            name: "Edit",
            value: "edit",
            icon: <Icon name="Pen" />,
            cb: (initialData) => {
              dispatch(
                setOpenDrawer({
                  content: (
                    <AddPlanDrawer
                      drawerConfig={{
                        title: "Update Plan",
                        /* never wider than the window */
                        width: "min(calc(100vw - 1rem), 72rem)",
                      }}
                      initialData={initialData}
                    />
                  ),
                  header: false,
                })
              );
            },
          },
        ]),
      ...(props?.is_default
        ? []
        : [
          {
            id: 3,
            name: "Delete",
            value: "delete",
            icon: <Icon name="TrashBin" />,
            cb: (props) => {
              setShowDeleteConfirmation(props);
            },
          },
        ]),
      ...(props?.status === PLAN_STATUS.ACTIVE
        ? [
          {
            id: 4,
            name: "Deactivate",
            value: "deactivate",
            icon: (
              <Icon name="CloseIcon" className="w-[17px] h-2.5 text-red" />
            ),
            cb: () => {
              mutateUpdatePlanStatus({
                id: props?.uuid,
                status: PLAN_STATUS.DEACTIVE,
              });
            },
          },
        ]
        : []),
      ...(props?.status === PLAN_STATUS.DEACTIVE
        ? [
          {
            id: 5,
            name: "Activate",
            value: "activate",
            icon: <Check className="w-4 h-4 text-green" />,
            cb: () => {
              mutateUpdatePlanStatus({
                id: props?.uuid,
                status: PLAN_STATUS.ACTIVE,
              });
            },
          },
        ]
        : []),
      {
        id: 6,
        name: "Role access",
        value: "activate",
        icon: <User className="w-5 h-5" />,
        cb: () => {
          setInitialData(props)
          setShowFeatures(true)
        },
      },

    ].filter(Boolean);

    return options;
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
      header: "Licenses Limit",
      accessor: "licenses",
      isSubHeader: true,
      cell: (value) => (
        <small className="flex justify-center">
          {value === 0 ? "Unlimited" : value || 0}
        </small>
      ),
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
      header: "Cost($)",
      accessor: "cost",
      isSubHeader: true,
      cell: (val, props) => {
        const cost = props?.cost;
        return (
          <>
            <div className="flex items-center justify-center gap-2">



              <small className="border-r min-w-10 border-white last:border-0 pr-2 leading-none font-normal flex justify-start">
                {cost?.[0]?.original_price || 0}
              </small>
              <div
                className="text-primary cursor-pointer"
                onClick={() =>
                  setCostData({
                    costModal: true,
                    costDataDetails: cost,
                  })
                }
              >
                <Icon name="EyeLine" />
              </div>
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
        <span
          className=" flex items-center justify-center cursor-pointer"
          onClick={() => {
            setShowFeatureDrawer({
              featureDrawer: true,
              featureDrawerData: data,
            });
          }}
        >
          <Icon name="EyeLine" />
        </span>
      ),
    },
    {
      header: "Status",
      accessor: "status",
      isSubHeader: true,
      cell: (status) => (
        <span
          className={`flex justify-center ${status === "A" ? "text-green" : "text-red"
            }`}
        >
          {status === "A" ? "Active" : "Inactive"}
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
              /* never wider than the window */
                        width: "min(calc(100vw - 1rem), 72rem)",
            }}
          />
        ),
        header: false,
      })
    );
  };

  return (
    <>
      <section className="w-full bg-white flex overflow-y-auto">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col">
            <div className="pb-2 gap-2 flex flex-col">
              <div className="w-full flex justify-between">
                <div className="flex w-full justify-end gap-2">
                  <CommonButton
                    btnType="button"
                    bgColor="bg-white"
                    border="border-[#009FC9]"
                    hoverBgColor="hover:bg-[#009FC9]/90"
                    textColor="text-[#009FC9]"
                    extraClasses="hover:text-white"
                    isIcon={true}
                    submitText="Search"
                    Icon={<Icon name="SearchLine" className="w-5 h-5" />}
                    onClick={() => handleFilter()}
                  />
                  <CommonButton
                    submitText={"Add"}
                    btnType="button"
                    bgColor="bg-white"
                    border="border-[#009FC9]"
                    hoverBgColor="hover:bg-[#009FC9]/90"
                    textColor="text-[#009FC9]"
                    extraClasses="hover:text-white"
                    contentClasses="flex-row-reverse"
                    isIcon={true}
                    Icon={<Icon name="AddIcon" />}
                    onClick={handleAddPlan}
                  />
                  <CommonButton
                    submitText={""}
                    btnType="button"
                    bgColor="bg-white"
                    border="border-[#009FC9]"
                    hoverBgColor="hover:bg-[#009FC9]/90"
                    textColor="text-[#009FC9]"
                    extraClasses="hover:text-white"
                    contentClasses="flex-row-reverse"
                    isIcon={true}
                    Icon={<Icon name="Refresh" className="w-5 h-5" />}
                    onClick={() => handleTableDataRefetch()}
                  />
                </div>
              </div>
              {isFilter && (
                <div className="flex gap-1 justify-end w-full border  border-gray-200 bg-gray-50 p-2">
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
            </div>
            <div>
              <CommonTable
                {...{
                  queryKey: "planList",
                  queryFn: PlanList,
                  columns: callColumns,
                  search,
                  filters,
                }}
                ref={tableRef}
              />
            </div>
          </div>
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
        message={`Are you sure want to delete this plan  ?`}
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
