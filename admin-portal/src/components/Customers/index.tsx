//@ts-nocheck
import { FC, useState, useRef, useEffect, useMemo } from "react";
import {
  AddIcon,
  FilterLine,
  MenuDots,
  Pen,
  Refresh,
  TrashBin,
} from "../../assets/Icons";
import { formatDate } from "../../utils";
import Search from "../../Widgets/Search";
import CommonButton from "../CommonButton";
import CommonTable from "../CommonTable";
import { useForm } from "react-hook-form";
import TextInput from "../TextInput";
import CustomSelect from "../CustomSelect";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { showErrorToast, showSuccessToast } from "../../Widgets/Toaster";
import {
  customerDelete,
  CustomersList,
  invitedCustomerDelete,
  InvitedList,
} from "./action";
import { setOpenDrawer } from "../../services/redux/drawerSlice";
import { useDispatch } from "react-redux";
import AddCustomer from "./AddCustomerDrawer";
import FormSelect from "../../Widgets/FormSelect";
import ConfirmationAlert from "../../Widgets/ConfirmationDelete";
import Tab from "../Tab";
import { TAB, WATCHED_FIELDS } from "./constant";
import { Icon } from "../../assets";
import { useDebounce, use } from "../../hooks";
import { useDebounceFunction } from "../../hooks/useDebounce";
import Info from "./Info";

const Customers: FC = () => {
  const queryClient = useQueryClient();
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const [search, setSearch] = useState("");
  const [customersData, setCustomersData] = useState([]);
  const [selectedTab, setSelectedTab] = useState<string>("Customers");
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const tableRef = useRef(null);
  const dispatch = useDispatch();

  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const { register, watch, setValue } = useForm({
    defaultValues: {
      name: "",
      phone: "",
      status: "",
      created_by: "",
    },
  });

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
    setFilters([]);
  };

  //   const debouncedFields = ["name", "phone"];
  // const watchedValues = watch();
  //   const debouncedValues = useMemo(() => {
  //     return Object.fromEntries(
  //       debouncedFields.map((field) => [field, useDebounce(watchedValues[field], 300)])
  //     );
  //   }, [watchedValues]);
  // const useDebouncedFilterChange = (handleFilterChange, delay = 500) => {
  //   const [debouncedValue, setDebouncedValue] = useState(null);

  //   const debouncedHandleFilterChange = (key, value) => {
  //     setDebouncedValue({ key, value });
  //   };

  //   useEffect(() => {
  //     if (debouncedValue) {
  //       handleFilterChange(debouncedValue.key, debouncedValue.value);
  //     }
  //   }, [debouncedValue, handleFilterChange]);

  //   return debouncedHandleFilterChange;
  // };
  // const watchedValues = watch(WATCHED_FIELDS);
  // const debouncedValues = useDebounce(watchedValues, 500);
  // useEffect(() => {
  //   const newFilters = WATCHED_FIELDS.reduce<Filter[]>((acc, field) => {
  //     const value = debouncedValues[field]?.trim();
  //     if (value) {
  //       acc.push({ key: field, value });
  //     }
  //     return acc;
  //   }, []);
  //   // setFilters((prev)=>);
  // }, [debouncedValues]);
  const handleFilterChange = (key: string, value: string) => {
    setFilters((prevFilters) => {
      const existingFilter = prevFilters.find((filter) => filter.key === key);
      if (existingFilter) {
        return prevFilters.map((filter) =>
          filter.key === key ? { key, value } : filter
        );
      }
      return [...prevFilters, { key, value }];
    });
  };
  const handleDebouncedFilterChange = useDebounceFunction(
    handleFilterChange,
    300
  );
  // const debouncedHandleFilterChange = useDebouncedFilterChange(handleFilterChange);
  const optionsAssigned = (props) => {
    const options = [
      {
        id: 1,
        name: "View",
        value: "view",
        icon: <Icon name="EyeLine" />,
        cb: (data) => {
          const fullname = `${data?.first_name} ${data?.last_name}`;
          dispatch(
            setOpenDrawer({
              content: (
                <Info
                  drawerConfig={{
                    title: `Customer Info - ${fullname}`,
                    width: "40%",
                    titleExtraClass: "text-2xl",
                  }}
                  initialData={data}
                />
              ),
              header: true,
            })
          );
        },
      },
      {
        id: 2,
        name: "Edit",
        value: "edit",
        icon: <Icon name="Pen" />,
        cb: (initialData) => {
          dispatch(
            setOpenDrawer({
              content: (
                <AddCustomer
                  drawerConfig={{
                    title: `${
                      selectedTab === TAB.CUSTOMER
                        ? "Edit Customer"
                        : "Edit Invited Customer"
                    }`,
                    width: "40%",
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

  const callColumns = [
    {
      header: "Created On",
      accessor: "created_at",
      cell: (value) => formatDate(value),
    },
    {
      header: "Name",
      accessor: "first_name",
      cell: (_, props) => props?.first_name + " " + props?.last_name,
    },
    {
      header: "Phone Number",
      accessor: "phone",
    },
    {
      header: "Email",
      accessor: "email",
    },
    {
      header: "Plan Name",
      accessor: "company",
      cell: (value: any) => value?.plan?.plan_name,
    },
    ...(selectedTab === TAB.CUSTOMER
      ? [
          {
            header: "Status",
            accessor: "status",
            cell: (value) =>
              value
                ? value.toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
                : "",
          },
        ]
      : []),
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

  const { mutate: mutateCustomersData, isPending } = useMutation({
    mutationFn: CustomersList,
    onSuccess: (data) => {
      setCustomersData(data?.data);
    },
  });
  const { mutate: mutateCustomerDelete, isPending: isDeletePending } =
    useMutation({
      mutationFn: customerDelete,
      onSuccess: () => {
        showSuccessToast("Customer Deleted Successfully");
        queryClient.invalidateQueries({ queryKey: ["CustomersList"] });
      },
    });
  const {
    mutate: mutateInvitedCustomerDelete,
    isPending: isInvitedDeletePending,
  } = useMutation({
    mutationFn: invitedCustomerDelete,
    onSuccess: () => {
      showSuccessToast("Customer Deleted Successfully");
      queryClient.invalidateQueries({ queryKey: ["InvitedList"] });
    },
  });

  const getUniqueValues = (key) => {
    if (!key) {
      showErrorToast("Key is not defined!");
      return [];
    }

    if (!customersData || customersData.length === 0) {
      return [];
    }

    return [...new Set(customersData.map((item) => item[key]))]
      .filter(Boolean)
      .map((value) => ({
        label: value.toString(),
        value,
      }));
  };

  useEffect(() => {
    if (isFilter) {
      mutateCustomersData();
    }
  }, [isFilter]);

  const handleAddCustomer = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <AddCustomer
            drawerConfig={{
              title: `${
                selectedTab === TAB.CUSTOMER
                  ? "Add Customer"
                  : "Invite Customer"
              }`,
              width: "40%",
              titleExtraClass: "text-2xl",
            }}
          />
        ),
        header: true,
      })
    );
  };

  const tabArray = [
    {
      id: 1,
      name: TAB.CUSTOMER,
      cb: (tab: string) => setSelectedTab(tab),
      error: "",
    },
    {
      id: 2,
      name: TAB.INVITED,
      cb: (tab: string) => {
        setSelectedTab(tab);
      },
      error: "",
    },
  ];

  return (
    <section className="w-full bg-white flex overflow-y-auto">
      <div className="container mx-auto py-3 max-w-full flex flex-col">
        <div className="px-3 flex flex-col">
          <div className="border-b border-grey-300">
            <div className="p-3 gap-6 flex flex-col">
              <div className="flex justify-between">
                <div className="flex gap-3 w-2xs">
                  <Tab
                    tabArray={tabArray}
                    tabName={selectedTab}
                    bgColor="bg-white"
                    border="border-b border-grey-400"
                  />
                </div>
                <div className="flex gap-2">
                  <Search
                    placeholder="Search"
                    inputClasses="h-full"
                    onChange={(e) => setSearch(e.target.value)}
                    extraClasses="h-full"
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
                    onClick={() => handleFilter()}
                  />
                  <CommonButton
                    submitText={"Add Customer"}
                    btnType="button"
                    bgColor="bg-white"
                    border="border-[#009FC9]"
                    hoverBgColor="hover:bg-[#009FC9]/90"
                    textColor="text-[#009FC9]"
                    extraClasses="hover:text-white"
                    contentClasses="flex-row-reverse"
                    isIcon={true}
                    Icon={<Icon name="AddIcon" />}
                    onClick={handleAddCustomer}
                  />
                </div>
              </div>
            </div>
            {isFilter && (
              <div className="flex gap-2 py-2">
                <TextInput
                  {...register("name")}
                  label={"Name"}
                  placeholder={"Enter name"}
                  mainClasses={
                    selectedTab === TAB.CUSTOMER ? "w-full" : "w-1/4"
                  }
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value.trim() !== "") {
                      // handleFilterChange("name",value)
                      handleDebouncedFilterChange("name", value);
                      setValue("name", value);
                    } else {
                      setFilters((prevFilters) =>
                        prevFilters.filter((f) => f.key !== "name")
                      );
                    }
                  }}
                />
                <TextInput
                  {...register("phone")}
                  label={"Phone"}
                  placeholder={"Enter Phone Number"}
                  mainClasses={
                    selectedTab === TAB.CUSTOMER ? "w-full" : "w-1/4"
                  }
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value.trim() !== "") {
                      handleDebouncedFilterChange("phone", value);
                    } else {
                      setFilters((prevFilters) =>
                        prevFilters.filter((f) => f.key !== "phone")
                      );
                    }
                  }}
                />
                {selectedTab === TAB.CUSTOMER && (
                  <>
                    <CustomSelect
                      label={"Status"}
                      options={
                        customersData?.length ? getUniqueValues("status") : []
                      }
                      onChange={(value) => {
                        if (value?.value) {
                          handleFilterChange("status", value?.value);
                          setValue("status", value);
                        } else {
                          setFilters((prevFilters) =>
                            prevFilters.filter((f) => f.key !== "status")
                          );
                          setValue("status", {});
                        }
                      }}
                      threshold={0}
                      placeholder={"Select status"}
                      value={watch("status")}
                    />
                    <CustomSelect
                      label={"Created By"}
                      options={
                        customersData?.length
                          ? getUniqueValues("created_by")
                          : []
                      }
                      onChange={(value) => {
                        if (value?.value) {
                          handleFilterChange("created_by", value?.value);
                          setValue("created_by", value);
                        } else {
                          setFilters((prevFilters) =>
                            prevFilters.filter((f) => f.key !== "created_by")
                          );
                          setValue("created_by", {});
                        }
                      }}
                      value={watch("created_by")}
                      threshold={0}
                      placeholder={"Select Create By"}
                    />
                  </>
                )}
              </div>
            )}
          </div>
          <CommonTable
            {...{
              queryKey:
                selectedTab === TAB.CUSTOMER ? "CustomersList" : "InvitedList",
              queryFn:
                selectedTab === TAB.CUSTOMER ? CustomersList : InvitedList,
              columns: callColumns,
              search: search,
              filters,
            }}
            ref={tableRef}
          />
        </div>
      </div>
      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        onConfirm={() => {
          if (selectedTab === TAB.CUSTOMER) {
            mutateCustomerDelete(showDeleteConfirmation?.uuid);
          } else if (selectedTab === TAB.INVITED) {
            mutateInvitedCustomerDelete(showDeleteConfirmation?.uuid);
          }

          setShowDeleteConfirmation(null);
        }}
        message={`Are you sure want to delete this customer?`}
      />
    </section>
  );
};

export default Customers;
