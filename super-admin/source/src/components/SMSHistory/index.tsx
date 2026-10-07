//@ts-nocheck
import { FC, useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import {
  // AddIcon,
  Check,
  CloseIcon,
  FilterLine,
  MenuDots,
  Pen,
  Refresh,
  TrashBin,
} from "../../assets/Icons";
import {
  CommonButton,
  CommonTable,
  CustomSelect,
  TextInput,
} from "@/components";
import { smsCompanyList, smsHistoryList } from "./action";
import {
  FormSelect,
  ConfirmationAlert,
  DateDropdown,
  Search,
  NumberWithFlag,
} from "@/Widgets";
import { dropdownInitialVal } from "../Rates/constant";
import { Icon } from "@/assets";
import { getList } from "../Company/action";
import { useCompanyList } from "@/hooks/useCompany";
import FullPageLoader from "../FullPageLoader";
import { convertDateFormateApis } from "@/utils";
import { dropdownDateInitialVal } from "@/constants";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { filterFields } from "../CallHistory/constant";
import { SMSfilterFields } from "./constant";

const SMSHistory: FC = () => {
  const dispatch = useDispatch();
  const [search, setSearch] = useState("");
  const filterRef = useRef(null);
  // const { data, isPending } = useCompanyList();
  const [showFeatures, setShowFeatures] = useState({
    featureDrawer: false,
    featureDrawerData: {},
  });
  const [selectedCountry, setSelectedCountry] = useState({});
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const tableRef = useRef(null);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const queryClient = useQueryClient();
  const [dropdownVal, setDropdownVal] = useState(dropdownDateInitialVal);

  const { data, isPending } = useQuery({
    queryKey: ["getCompanyListForSms"],
    queryFn: () => smsCompanyList(),
    select: (data: any) => data?.data || data?.result?.rows || [],
    // enabled: !!call_value,
  });




  const { register, setValue, watch, reset } = useForm({
    defaultValues: {
      plan_name: "",
      extension: "",
    },
  });

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
  };

  const handleTableDataRefetch = () => {
    if (tableRef?.current) {
      tableRef?.current.refetchTable();
    }
  };

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

  const handleReset = () => {
    // setSearch("");
    setFilters([]);
    setDropdownVal(dropdownDateInitialVal);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };

  // useEffect(() => {
  //   setFilters((prev) => {
  //     const exists = prev?.some((item) => item.key === "date");

  //     if (exists) {
  //       return prev?.map((item) =>
  //         item.key === "date" ? { ...item, value: dropdownVal.value } : item
  //       );
  //     } else {
  //       return [...prev, { key: "date", value: dropdownVal.value }];
  //     }
  //   });
  // }, [dropdownVal?.value]);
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
              }
              : filter
          );
        } else {
          return [
            ...prev,
            {
              key: "date",
              value: dropdownVal.value,
            },
          ];
        }
      });
    }
  }, [dropdownVal?.value]);

  //console.log({ filters });
  const optionsAssigned = (props: any) => {
    const options = [
      {
        id: 2,
        name: "Edit",
        value: "edit",
        icon: <Icon name="Pen" />,
        cb: (initialData) => { },
      },
      {
        id: 3,
        name: "Delete",
        value: "delete",
        icon: <Icon name="TrashBin" />,
        cb: (props: any) => {
          setShowDeleteConfirmation(props);
        },
      },
    ].filter(Boolean);

    return options;
  };

  const callColumns = [
    {
      header: "Date / Time",
      accessor: "messages",
      cell: (props, rowData) => {
        const { messages } = rowData;
        return (
          <span className="flex gap-2 items-center">
            {messages?.[0]?.metaData?.direction === "Outbound" ? (
              <Icon name="SMSOutgoing" />
            ) : (
              <Icon name="SMSIncoming" />
            )}
            {convertDateFormateApis(
              messages?.[0]?.metaData?.timestamp,
              "MMM DD, hh:mm A"
            )}
          </span>
        );
      },
    },
    {
      header: "Message Type",
      accessor: "messageMimeType",
    },
    {
      header: "From",
      accessor: "messages",
      cell: (messages) => (
        <span className="font-xs flex items-center gap-1">
          <NumberWithFlag number={messages?.[0]?.from || ""} />
        </span>
      ),
    },
    {
      header: "To",
      accessor: "messages",
      cell: (messages) => (
        <span className="font-xs flex items-center gap-1">
          <NumberWithFlag number={messages?.[0]?.to || ""} />
        </span>
      ),
    },

    {
      header: "Segment",
      accessor: "messageSegments",
      cell: (props, rowData) => {
        const { messageSegments } = rowData;
        return (
          <span className="flex gap-2 items-center">
            {messageSegments || "-"}
          </span>
        );
      },
    },
    {
      header: "Cost($)",
      accessor: "messageCost",
      cell: (props, rowData) => {
        const { messageCost } = rowData;
        return (
          <span className="flex gap-2 items-center">
            {messageCost || "-"}
          </span>
        );
      },
    },
    {
      header: "Charge",
      accessor: "chargedSegments",
      cell: (props, rowData) => {
        const { chargedSegments } = rowData;
        return (
          <span className="flex gap-2 items-center">
            {chargedSegments || "-"}
          </span>
        );
      },
    },
    {
      header: "Profit",
      accessor: "providerCost",
      cell: (props, rowData) => {
        const { messageCost, providerCost } = rowData;
        const isProviderCostZeroOrNull = providerCost == null || Number(providerCost) === 0;
        if (isProviderCostZeroOrNull) {
          return (
            <span className="flex gap-2 items-center">
              N/A
            </span>
          );
        }
        const cost = Number(messageCost) || 0;
        const provider = Number(providerCost) || 0;
        const profit = cost - provider;
        return (
          <span className="flex gap-2 items-center">
            {!isNaN(profit) ? parseFloat(profit.toFixed(6)) : "-"}
          </span>
        );
      },
    },
  ];

  //console.log({ selectedCountry });
  return (
    <>
      {isPending && <FullPageLoader />}
      <section className="w-full bg-white flex overflow-y-auto">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col">
            <div className="pb-3 gap-6 flex flex-col">
              <div className="flex justify-between">
                <div className="flex gap-2 items-center">
                  <CustomSelect
                    label="Select Company:"
                    isSearch
                    options={
                      data?.result?.rows?.map((item: any) => ({
                        label: item?.name || "",
                        value: item?.uuid || "",
                        icon: (
                          <div
                            className={`w-1 h-1 rounded-full flex-shrink-0 ${item?.sms_count === 0 ? "bg-gray-300" : "bg-green-900"
                              }`}
                          />
                        ),
                      })) || []
                    }
                    value={selectedCountry}
                    onChange={(selectedPlan: any) =>
                      setSelectedCountry({ ...selectedPlan })
                    }
                    mainDirection="flex-row w-full"
                    positionClasses="min-w-46"
                    mainWidth="gap-4"
                  // mainClasses="w-full min-w-44"
                  />
                </div>
                <div className="flex gap-2 justify-end ">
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
                <div className="flex gap-1 w-full border  border-gray-200 bg-gray-50 p-2">
                  <CommonFilter
                    fields={SMSfilterFields}
                    onFilterChange={handleFilterChange}
                    ref={filterRef}
                  />

                  {/* <Search
                    placeholder="Search"
                    inputClasses="h-full"
                    onChange={(e) => setSearch(e.target.value)}
                    extraClasses="h-full"
                    value={search}
                  /> */}
                  {/* <DateDropdown
                    {...{
                      dropdownVal,
                      setDropdownVal,
                    }}
                  /> */}
                  {/* <div className="flex items-end gap-2">
                    <div className="flex items-end gap-2 w-full">
                      <div className="flex gap-1">
                        <DateDropdown
                          {...{
                            dropdownVal,
                            setDropdownVal,
                          }}
                        />
                      </div>
                    </div>
                  </div> */}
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
                  queryKey: "smsHistoryList",
                  queryFn: smsHistoryList,
                  columns: callColumns,
                  global_search: search || "",
                  filters: filters,
                  company_uuid: selectedCountry?.value,
                  isCompanyUuid: true,
                  uuidTablePlaceholder: "Select a company to view SMS history",
                }}
                ref={tableRef}
              />
            </div>
          </div>
        </div>
      </section>
      {/* <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        onConfirm={() => {
          mutateDeletePlan(showDeleteConfirmation?.uuid);
          setShowDeleteConfirmation(null);
        }}
        message={`Are you sure want to delete this plan  ?`}
      /> */}
    </>
  );
};

export default SMSHistory;
