//@ts-nocheck
import { FC, useState, useRef, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useDispatch } from "react-redux";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { formatDate } from "@/utils";
import {
  TextInput,
  CommonButton,
  CommonTable,
  CustomSelect,
  FullPageLoader,
} from "@/components";
import { Search, FormSelect, DateDropdown, ConfirmationAlert } from "@/Widgets";
import { BillingList, deleteCarrier, getCarrier } from "./action";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import UpsertCarrier from "./UpsertCarrier";
import { setCloseDrawer, setOpenDrawer } from "@/services/redux/drawerSlice";
import { dropdownInitialVal } from "@/components/Rates/constant";
import { useDebounce } from "@/hooks";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { Icon } from "@/assets";

const filterFields = [
  {
    type: "text",
    key: "name",
    placeholder: "Enter name",
    mainClasses: "w-full max-w-44",
  },
  {
    type: "date",
    key: "date",
    // placeholder: "Enter name",
    // mainClasses: "w-full max-w-44",
  },
];
const Carrier: FC = () => {
  const [isFilter, setIsFiltered] = useState(false);
  const queryClient = useQueryClient();
  const filterRef = useRef(null);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const [search, setSearch] = useState("");
  const dispatch = useDispatch();
  const [billingReportData, setBillingReportData] = useState([]);
  const tableRef = useRef(null);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);

  const { register, watch, setValue, reset } = useForm({
    defaultValues: {
      name: "",
      amount: "",
      payment_status: "",
      type: "",
    },
  });
  const debouncedFilters = useDebounce(watch("name"), 300);
  const { mutate: mutateCarrier, isPending } = useMutation({
    mutationFn: getCarrier,
    onSuccess: (data) => {
      // setBillingReportData(data?.data);
    },
  });
  const { mutate: mutateDeleteCarrier, isPending: isPendingDelete } =
    useMutation({
      mutationFn: deleteCarrier,
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: ["getCarrier"] });
        showSuccessToast("Carrier deleted successfully");
        dispatch(setCloseDrawer());
      },
    });
  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
  };

  const handleReset = () => {
    setSearch("");
    setFilters([]);
    setValue("name", "");
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

  const optionsAssigned = (props) => {
    const options = [
      {
        id: 2,
        name: "Edit",
        value: "edit",
        icon: <Icon name="Pen" />,
        cb: (initialData) => {
          dispatch(
            setOpenDrawer({
              content: (
                <UpsertCarrier
                  drawerConfig={{
                    title: "Edit Carrier",
                    width: "50%",
                    titleExtraClass: "text-2xl",
                  }}
                  initialData={initialData}
                />
              ),
              header: true,
            })
          );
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

  const handleCarrier = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <UpsertCarrier
            drawerConfig={{
              title: "Add Carrier",
              width: "50%",
            }}
          />
        ),
        header: true,
      })
    );
  };

  const columns = [
    {
      header: "Name",
      accessor: "name",
    },
    {
      header: "Add Prefix",
      accessor: "add_prefix",
    },
    {
      header: "Inbound IP",
      accessor: "host_ip_inbound",
    },
    {
      header: "Outbound IP",
      accessor: "host_ip_outbound",
    },
    {
      header: "Allow Codecs",
      accessor: "allow_codecs",
    },
    {
      header: "Status",
      accessor: "status",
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

  // const handleFilterChange = (key: string, value: string) => {
  //   setFilters((prevFilters) => {
  //     const existingFilter = prevFilters.find((filter) => filter.key === key);
  //     if (existingFilter) {
  //       return prevFilters.map((filter) =>
  //         filter.key === key ? { key, value, filter_type: "" } : filter
  //       );
  //     }
  //     return [...prevFilters, { key, value, filter_type: " " }];
  //   });
  // };

  return (
    <>
      <section className="w-full bg-white flex  max-h-full">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col">
            <div className="flex flex-col pb-2 gap-3">
              {/* <div className="flex justify-between"> */}
              <div className="flex w-full justify-end">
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
                    onClick={handleCarrier}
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
                <div className="flex gap-1 justify-end">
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
              {/* </div> */}
            </div>
            <CommonTable
              {...{
                queryKey: "getCarrier",
                queryFn: getCarrier,
                columns,
                search,
                filters,
              }}
              ref={tableRef}
            />
          </div>
        </div>
      </section>
      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        isLoading={isPendingDelete}
        onConfirm={() => {
          mutateDeleteCarrier(showDeleteConfirmation?.uuid);
          setShowDeleteConfirmation(null);
        }}
        message={`Are you sure want to delete this carrier?`}
      />
    </>
  );
};

export default Carrier;
