//@ts-nocheck
import { FC, useState, useRef, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { useDispatch } from "react-redux";
import { Check, CloseIcon } from "@/assets/Icons";
import { capitalizeFirstLetter, formatDate } from "@/utils";
import ReactCountryFlag from "react-country-flag"
import {
  Search,
  FormSelect,
  NumberWithFlag,
  ConfirmationAlert,
} from "@/Widgets";
import {
  CommonButton,
  CommonTable,
  TextInput,
  CustomSelect,
} from "@/components";
import {
  activateDIDPackage,
  deleteDIDNumber,
  DIDPackageList,
  getDIDCountryList,
  getList,
  updateDidCountryStatus,
} from "./action";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import { Icon } from "@/assets";
import { DID_PACKAGE_TYPE, DID_TYPE } from "../Rates/constant";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import Summary from "../Billing/summary";
import { DIDPackagefilterFields, summaryData } from "@/constants";
import Dialog from "@/Widgets/Dialog";
import CostDetails from "../Plans/CostDetails";
import AddDIDPackageDrawer from "./AddDIDPackageDrawer";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import { QueryKeys } from "@/constants/queryKeys";

const PlanDurationMap = {
  1: "Monthly",
  3: "Quarterly",
  12: "Yearly",
};

const PlanStatusMap: Record<number, string> = {
  0: "text-orange", // INACTIVE
  1: "text-green", // ACTIVE
};

type GLOBAL_COST_TYPE = {
  local_cost: string;
  mobile_cost: string;
  tollfree_cost: string;
}

const DIDPackage: FC = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const filterRef = useRef(null);
  const [globalCost, setGlobalCost] = useState<GLOBAL_COST_TYPE>({
    local_cost: "",
    mobile_cost: "",
    tollfree_cost: "",
  });
  const [selected, setSelected] = useState([]);
  const [currentPageData, setCurrentPageData] = useState([]);
  const [updatingRowId, setUpdatingRowId] = useState<string | number | null>(null);
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  // {key:"status",value:"1"}
  const [search, setSearch] = useState("");
  const [showCostConfirmation, setShowCostConfirmation] = useState(null);
  const [commonTableData, setCommonTableData] = useState([]);
  const [costData, setCostData] = useState({
    costModal: false,
    costDataDetails: [],
  });
  const [tabSummary, setTabSummary] = useState({
    collapse: false,
    summarySelected: {},
  });

  const tableRef = useRef(null);
  const { mutate: mutateUpdatePackagesCost, isPending: isPendingPackagesCost, isSuccess, refetch } =
    useMutation({
      // API shared with status update per user note
      mutationFn: updateDidCountryStatus,
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: [QueryKeys.DID_COUNTRY_LIST] });
        showSuccessToast("Packages cost updated successfully");


      },
      onError: (error) => {
        showErrorToast(error?.response?.data?.message || "Failed to update packages cost");
      },
      onSettled: () => {
        setUpdatingRowId(null);
        setSelected([]);
        setGlobalCost({ local_cost: "", mobile_cost: "", tollfree_cost: "" });
      }
    });



  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  // Handle individual row selection
  const handleRowSelect = (rowUuid: string) => {
    setSelected(prev => {
      if (prev?.includes(rowUuid)) {
        return prev?.filter(id => id !== rowUuid);
      } else {
        return [...prev, rowUuid];
      }
    });
  };

  // Handle select all on current page
  const handleSelectAll = () => {
    const currentPageIds = currentPageData?.filter((item) => item?.status == 1)?.map(row => row?.uuid);

    if (currentPageIds?.length === 0) return;

    // Check if all current page rows are already selected
    const allSelected = currentPageIds?.every(id => selected?.includes(id));

    if (allSelected) {
      // Deselect all current page rows
      setSelected(prev => prev?.filter(id => !currentPageIds?.includes(id)));
    } else {
      // Select all current page rows (add only unique ones)
      setSelected(prev => {
        const newSelection = [...prev];
        currentPageIds?.forEach(id => {
          if (!newSelection?.includes(id)) {
            newSelection?.push(id);
          }
        });
        return newSelection;
      });
    }
  };

  // Check if all rows on current page are selected
  const isAllSelected = () => {
    if (currentPageData?.length === 0) return false;
    return currentPageData?.every(row => selected?.includes(row?.uuid));
  };

  // Check if some rows are selected (for indeterminate state)
  const isIndeterminate = () => {
    if (currentPageData?.length === 0) return false;
    const hasSomeSelected = currentPageData?.some(row => selected?.includes(row.uuid));
    const hasAllSelected = currentPageData?.every(row => selected?.includes(row.uuid));
    return hasSomeSelected && !hasAllSelected;
  };

  const handleSaveGlobalCost = () => {

    if (selected?.length === 0) {
      showErrorToast("Please select at least one country to update DID cost");
      return;
    } else if (!globalCost.local_cost && !globalCost.mobile_cost && !globalCost.tollfree_cost) {
      showErrorToast("Please enter at least one DID cost to update");
      return;
    }
    const packages_cost = [
      {
        type: "LOCAL_DID",
        cost: Number(globalCost.local_cost) || 0,
      },
      {
        type: "MOBILE_DID",
        cost: Number(globalCost.mobile_cost) || 0,
      },
      {
        type: "TOLLFREE_DID",
        cost: Number(globalCost.tollfree_cost) || 0,
      },
    ];

    const payload = {
      uuids: selected || [],
      packages_cost,
    };
    setShowCostConfirmation(payload);
    // mutateUpdatePackagesCost(payload);
  };

  const handleSave = (index, row) => {
    const rowId = row?.uuid || index;
    setUpdatingRowId(rowId);
    const local = watch(`local_cost.${rowId}`);
    const mobile = watch(`mobile_cost.${rowId}`);
    const tollfree = watch(`tollFree_cost.${rowId}`);

    const packages_cost = [
      {
        type: "LOCAL_DID",
        cost: Number(local) || 0,
      },
      {
        type: "MOBILE_DID",
        cost: Number(mobile) || 0,
      },
      {
        type: "TOLLFREE_DID",
        cost: Number(tollfree) || 0,
      },
    ];

    const payload = {
      uuids: [row?.uuid],
      packages_cost,
    };

    mutateUpdatePackagesCost(payload);
  };

  const { register, watch, setValue, reset } = useForm({
    defaultValues: {
      name: "",
      // amount: "",
      payment_status: "",
      did_type: "",
    },
  });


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







  const didColumns = [
    {
      header: (
        <div className="flex items-center justify-center">
          <input
            type="checkbox"
            checked={isAllSelected()}
            ref={input => {
              if (input) {
                input.indeterminate = isIndeterminate();
              }
            }}
            onChange={handleSelectAll}
            className="h-4 w-4 text-primary focus:ring-primary border-gray-300 rounded"
          />
        </div>
      ),
      accessor: "select",
      cell: (val, row, index) => (
        <div className="flex items-center justify-center">
          <input
            type="checkbox"
            disabled={row?.status == 0 ? true : false}
            checked={selected?.includes(row.uuid)}
            onChange={() => handleRowSelect(row.uuid)}
            className="h-4 w-4 text-primary focus:ring-primary border-gray-300 rounded"
          />
        </div>
      ),
    },
    {
      header: "Country",
      accessor: "country_name",
      cell: (country_name, row) => (
        <div className="flex items-baseline gap-2 ">
          {/* Country Prefix */}
          <span className="mt-1">
            <ReactCountryFlag svg
              style={{
                width: '1em',
                height: '1em',
              }}
              title={row?.country_code_iso2} countryCode={row?.country_code_iso2} />
          </span>
          <span
            className={`${country_name ? "text-primary cursor-pointer" : ""}`}
          >
            {country_name || "--"}{row?.dial_code ? ` (${row?.dial_code})` : ""}
          </span>
        </div>
      ),
    },

    {
      header: "ISO Code",
      accessor: "country_code_iso2",
      cell: (iso, data) => <span className="flex flex-col">{iso || "--"}</span>,
    },
    {
      header: "DID Cost",
      accessor: "packages_cost",
      isSubHeader: true,
      subHeader: (
        <div className="flex justify-center pt-1">
          <small className="w-1/4 text-center">Local</small>
          <small className="w-1/4 text-center">Mobile</small>
          <small className="w-1/4 text-center">Toll-free</small>
          {/* <small className="w-1/4 text-center">Action</small> */}
        </div>
      ),

      cell: (val, row, index) => {
        const rowId = row?.uuid || index;
        const packagesCost = row?.packages_cost || [];
        const localCost = packagesCost.find((p) => p.type === "LOCAL_DID")?.cost || 0;
        const mobileCost = packagesCost.find((p) => p.type === "MOBILE_DID")?.cost || 0;
        const tollFreeCost = packagesCost.find((p) => p.type === "TOLLFREE_DID")?.cost || 0;
        const disabled = row?.status == 0 ? true : false;

        return (
          <div className="flex items-center w-full justify-between">
            {/* Local */}
            <small className="w-1/4 px-1 flex justify-center">
              <TextInput
                type="number"
                placeholder="Local DID"
                {...register(`local_cost.${rowId}`)}
                mainClasses="w-full"
                defaultValue={localCost}
                disabled={disabled}
              />
            </small>

            {/* Mobile */}
            <small className="w-1/4 px-1 flex justify-center">
              <TextInput
                type="number"
                placeholder="Mobile DID"
                {...register(`mobile_cost.${rowId}`)}
                mainClasses="w-full"
                defaultValue={mobileCost}
                disabled={disabled}
              />
            </small>

            {/* Toll-Free */}
            <small className="w-1/4 px-1 flex justify-center  items-center gap-2">
              <TextInput
                type="number"
                placeholder="Toll-free DID"
                {...register(`tollFree_cost.${rowId}`)}
                mainClasses="w-full"
                defaultValue={tollFreeCost}
                disabled={disabled}
              />
              <span title="Save" onClick={() => disabled ? null : handleSave(index, row)}>
                <Check className="w-4 h-4 text-green cursor-pointer" />
              </span>
              {/* <CommonButton
                btnType="button"
                submitText={isPendingPackagesCost && updatingRowId == row?.uuid ? "Saving..." : "Save"}
               
                disabled={isPendingPackagesCost && updatingRowId == row?.uuid}
              /> */}
            </small>


          </div>
        );
      },
    }
    ,



  ];

  const handleAddDIDPackage = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <AddDIDPackageDrawer
            drawerConfig={{
              title: "Add DID Cost Package",
              width: "40%",
              titleExtraClass: "text-2xl",
            }}
          />
        ),
        header: true,
      })
    );
  };

  useEffect(() => {
    const rows = Array.isArray(commonTableData) ? commonTableData : [];
    setCurrentPageData(rows);

    rows.forEach((row, index) => {
      const rowId = row?.uuid || index;
      const packagesCost = row?.packages_cost || [];
      const localCost = packagesCost.find((p) => p.type === "LOCAL_DID")?.cost || "";
      const mobileCost = packagesCost.find((p) => p.type === "MOBILE_DID")?.cost || "";
      const tollFreeCost = packagesCost.find((p) => p.type === "TOLLFREE_DID")?.cost || "";

      setValue(`local_cost.${rowId}`, localCost);
      setValue(`mobile_cost.${rowId}`, mobileCost);
      setValue(`tollFree_cost.${rowId}`, tollFreeCost);
    });
  }, [commonTableData, setValue, reset, isSuccess]);

  return (
    <>
      <section className="w-full bg-white flex overflow-y-auto">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col">
            <div className="pb-3 gap-6 flex flex-col">
              <div className="flex justify-between">
                <div className="flex w-full justify-end">

                  <div className="flex gap-2">


                    {selected?.length ? (
                      <div className="flex gap-1 items-center ">
                        <p className="min-w-[100px] font-bold">Add DID Cost:</p>
                        <TextInput
                          type="number"
                          placeholder="Local DID"
                          value={globalCost.local_cost}
                          maxLengthToValidate={5}
                          onChange={(e) => setGlobalCost((prev) => ({ ...prev, local_cost: e.target.value }))}
                          mainClasses="w-full"

                        />
                        <TextInput
                          type="number"
                          placeholder="Mobile DID"
                          value={globalCost.mobile_cost}
                          maxLengthToValidate={5}
                          onChange={(e) => setGlobalCost((prev) => ({ ...prev, mobile_cost: e.target.value }))}
                          mainClasses="w-full"

                        />
                        <TextInput
                          type="number"
                          placeholder="Toll-free DID"
                          value={globalCost.tollfree_cost}
                          maxLengthToValidate={5}
                          onChange={(e) => setGlobalCost((prev) => ({ ...prev, tollfree_cost: e.target.value }))}
                          mainClasses="w-full"

                        />
                        <CommonButton
                          btnType="button"
                          bgColor="bg-primary"
                          border="border-[#009FC9]"
                          submitText="Save"
                          hoverBgColor="hover:bg-[#009FC9]/90"
                          textColor="text-white"
                          extraClasses="hover:text-white"

                          onClick={() => handleSaveGlobalCost()}
                        />
                      </div>
                    ) : null}

                    <Search
                      placeholder="Search"
                      inputClasses="h-full"
                      onChange={(e) => setSearch(e.target.value)}
                      extraClasses="h-full"
                      value={search}
                    />
                    {/* <CommonButton
                      btnType="button"
                      bgColor="bg-primary"
                      border="border-[#009FC9]"
                      submitText="Add Package"
                      hoverBgColor="hover:bg-[#009FC9]/90"
                      textColor="text-white"
                      extraClasses="hover:text-white"
                      isIcon={true}
                      Icon={<Icon name="AddIcon" />}
                      onClick={() => handleAddDIDPackage()}
                    /> */}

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
                      onClick={() => handleRefetchTableData()}
                    />
                  </div>
                </div>
              </div>
            </div>

            {isFilter && (
              <div className="flex gap-1 w-full mb-2 justify-end border  border-gray-200 bg-gray-50 p-2">
                <div>
                  <CommonFilter
                    fields={DIDPackagefilterFields}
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
                {/* <DateDropdown
                  {...{
                    dropdownVal,
                    setDropdownVal,
                  }}
                /> */}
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
            <div></div>
            <div>
              <CommonTable
                {...{
                  queryKey: QueryKeys.DID_COUNTRY_LIST,
                  queryFn: getDIDCountryList,
                  isPagination: true,
                  columns: didColumns,
                  search,
                  filters,
                  log_key: tabSummary.summarySelected?.key,
                  setCommonTableData,


                }}
                ref={tableRef}
              />
            </div>
          </div>
        </div>
        <ConfirmationAlert
          show={!!showCostConfirmation}
          onClose={() => setShowCostConfirmation(null)}
          isLoading={isPendingPackagesCost}
          onConfirm={() => {
            mutateUpdatePackagesCost(showCostConfirmation);
            setShowCostConfirmation(null);
          }}
          message={`Are you sure want to update DID cost ?`}
        />
        <Dialog
          show={!!costData?.costModal}
          hideCancel
          hideSubmit
          showCloseIcon
          mainClass="w-[50%]"
          onClose={() =>
            setCostData({
              costModal: false,
              costDataDetails: [],
            })
          }
        >
          <CostDetails pricingDetails={costData?.costDataDetails} />
        </Dialog>
      </section>
    </>
  );
};

export default DIDPackage;
