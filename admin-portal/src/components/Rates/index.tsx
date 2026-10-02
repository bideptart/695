//@ts-nocheck
import { FC, useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { dropdownInitialVal } from "./constant";
import { TAB } from "../User/constant";
import { deleteRate, ratesList } from "./action";
import { showSuccessToast } from "@/Widgets/Toaster";
import CallRatesDrawer from "./CallDrawer";
import { setOpenDrawer } from "../../services/redux/drawerSlice";
import DidRatesDrawer from "./DidDrawer";
import DidRateDetail from "./DIDRateDetail";
import { formatDate } from "@/utils";
import { FormSelect, Search, ConfirmationAlert } from "@/Widgets";
import {
  CommonButton,
  TextInput,
  CustomSelect,
  CommonTable,
  Tab,
} from "@/components";
import { Icon } from "@/assets";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { RATE_CARD_FILTER_FIELDS } from "@/constants";


const Rates: FC = () => {
  const queryClient = useQueryClient();
  const tableRef = useRef(null);
  const filterRef = useRef(null);
  const dispatch = useDispatch();
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  
  const { register, setValue, watch } = useForm({
    defaultValues: {
      name: "",
      rate: "",
      rate_type: "",
      date: "",
    },
  });
  const [search, setSearch] = useState("");
  const [dropdownVal, setDropdownVal] = useState(dropdownInitialVal);
  const [selectedTab, setSelectedTab] = useState<string>("Call");
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const navigate = useNavigate();
//console.log(filters,'filters');

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const tabArray = [
    {
      id: 1,
      name: TAB.CALL,
      cb: (tab: string) => {
        setSelectedTab(tab);
        setIsFiltered(false);
        setFilters([]);
      },
      error: "",
    },
    // {
    //   id: 2,
    //   name: TAB.DID,
    //   cb: (tab: string) => {
    //     setSelectedTab(tab);
    //     setIsFiltered(false);
    //     setFilters([]);
    //   },
    //   error: "",
    // },
  ];

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
  };

  const handleReset = () => {
    setSearch("");
    setDropdownVal(dropdownInitialVal);
    setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };
  const { mutate: mutateDeleteRate } = useMutation({
    mutationFn: deleteRate,
    onSuccess: (data) => {
      showSuccessToast(data?.data?.message || "Rate Deleted Successfully");
      queryClient.invalidateQueries({ queryKey: ["getRateList"] });
    },
  });

  const optionsAssigned = (props) => {
    const options = [
      {
        id: 2,
        name: "Edit",
        value: "edit",
        icon: <Icon name="Pen" />,
        cb: (initialData) => {
          if (selectedTab === TAB.CALL) {
            //console.log(initialData,'initialData');
            
            dispatch(
              setOpenDrawer({
                content: (
                  <CallRatesDrawer
                    drawerConfig={{
                      title: "Edit Rate Card For Call",
                      width: "30%",
                    }}
                    initialData={initialData}
                  />
                ),
                header: true,
              })
            );
          } else if (selectedTab === TAB.DID) {
            dispatch(
              setOpenDrawer({
                content: (
                  <DidRatesDrawer
                    drawerConfig={{
                      title: "Edit Rate Card For Did",
                      width: "30%",
                    }}
                    initialData={initialData}
                  />
                ),
                header: true,
              })
            );
          }
        },
      },
      {
        id: 3,
        name: "Delete",
        value: "delete",
        icon: <Icon name="TrashBin" />,
        cb: (props) => {
          setShowDeleteConfirmation(props);
        },
      },
    ].filter(Boolean);

    return options;
  };

  const handleDIDRateDetail = (initialData) => {
    dispatch(
      setOpenDrawer({
        content: (
          <DidRateDetail
            drawerConfig={{
              title: "DID Rate Details",
              width: "60%",
            }}
            initialData={initialData}
            uuid={initialData?.uuid}
          />
        ),
        header: true,
      })
    );
  };

  const callColumns = [
    {
      header: "Date",
      accessor: "created_at",
      cell: (value: string) => formatDate(value),
    },
    {
      header: "Name",
      accessor: "name",
      cell: (name, data) => <span className="flex flex-col">{name || "--"}</span>,
    },
    {
      header: "Service",
      accessor: "service",
      cell: (value: string) => <span>{value || "--"}</span>,
    },
    {
      header: "Rate",
      accessor: "total_rates",
      cell: (value: number, props) => {
        return (
          <div
            onClick={() => {
              if (selectedTab === TAB.CALL) {
                navigate(`call-details/${props?.uuid}`, {
                  state: { intialata: props },
                });
              } else {
                handleDIDRateDetail(props);
              }
            }}
          >
            <p className="text-primary hover:text-primary/80 underline underline-offset-4 cursor-pointer">
              {value}
            </p>
          </div>
        );
      },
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

  const handleAddRate = () => {

    dispatch(
      setOpenDrawer({
        content: (
          <CallRatesDrawer
            drawerConfig={{
              title: "Add Rate Card ",
              width: "30%",
            }}
          />
        ),
        header: true,
      })
    );
  }

  return (
    <>
      <section className="w-full bg-white flex overflow-y-auto">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col">
            <div className="pb-2 gap-3 flex flex-col">
              <div className="flex justify-between">
                <div className="flex gap-3 w-2xs">
             
                </div>
                <div className="flex gap-2">
                  <CommonButton
                    btnType="button"
                    bgColor="bg-white"
                    border="border-[#009FC9]"
                    hoverBgColor="hover:bg-[#009FC9]/90"
                    textColor="text-[#009FC9]"
                    extraClasses="hover:text-white"
                    contentClasses="flex-row-reverse"
                    isIcon={true}
                    Icon={<Icon name="SearchLine" />}
                    submitText="Search"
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
                    onClick={handleAddRate}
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
                    onClick={() => handleRefetchTableData()}
                  />
                </div>
              </div>
              {isFilter && (
                <div className="flex gap-1 w-full justify-end">
                  <CommonFilter
                    fields={RATE_CARD_FILTER_FIELDS}
                    ref={filterRef}
                    onFilterChange={handleFilterChange}
                  />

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
                  queryKey: "getRateList",
                  queryFn: ratesList,
                  service: filters?.[0]?.value ? filters?.[0]?.value:"",
                  columns: callColumns,
                  search: search,
                  filters,
                  sort: null,
                }}
                ref={tableRef}
              />
            </div>
          </div>
        </div>
      </section>

      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        onConfirm={() => {
          mutateDeleteRate( showDeleteConfirmation?.uuid );
          setShowDeleteConfirmation(null);
        }}
        message={`Are you sure want to delete this rate card ?`}
      />
    </>
  );
};

export default Rates;
