//@ts-nocheck
import { FC, useState, useRef, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { CloseIcon } from "@/assets/Icons";
import { capitalizeFirstLetter, formatDate } from "@/utils";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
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
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import { Icon } from "@/assets";
import { DID_TYPE } from "../Rates/constant";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import Summary from "../Billing/summary";
import { summaryData } from "@/constants";
import Countries from "@/data/countries.json";
import { deleteDIDCountry, deleteDIDNumber, getDIDCountryList, getList, updateDidCountryStatus } from "../DIDNumber/action";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import AddCountryDrawer from "./add-country-drawer";
import MultiSelect from "@/Widgets/MultiSelect";
import AddDIDCountryDrawer from "../DIDNumber/AddDIDCountryDrawer";
import { useDispatch } from "react-redux";
import { stat } from "fs";
import { COUNTRY_DID_STATUS, QueryKeys } from "@/constants/queryKeys";
import ReactCountryFlag from "react-country-flag";




const DIDCountry: FC = () => {
  const queryClient = useQueryClient();
  const dispatch = useDispatch();
  const [openedTab, setOpenedTab] = useState("");
  const [countryModal, setCountryModal] = useState(false);
  const navigate = useNavigate();
  const filterRef = useRef(null);
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const [search, setSearch] = useState("");
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const [logsData, setLogsData] = useState([]);
  const [commonTableData, setCommonTableData] = useState([]);
  const [tabSummary, setTabSummary] = useState({
    collapse: false,
    summarySelected: {},
  });
  const tableRef = useRef(null);

  const { mutate: mutateDeleteDIDCountry, isPending: isPendingDelete } =
    useMutation({
      mutationFn: deleteDIDCountry,
      onSuccess: (data) => {
        showSuccessToast("Country deleted successfully");
        queryClient.invalidateQueries({ queryKey: [QueryKeys.DID_COUNTRY_LIST] });

      },
    });

  const { mutate: mutateUpdateStatus, isPending: isPendingUpdate } =
    useMutation({
      mutationFn: updateDidCountryStatus,
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: [QueryKeys.DID_COUNTRY_LIST] });

        showSuccessToast(data?.data?.message || "Country status updated successfully");

      },
    });

  const changeStatus = (record: { uuid: string, status: number }) => {

    const payload = {
      uuids: [record?.uuid],
      status: record?.status === COUNTRY_DID_STATUS.ACTIVE ? COUNTRY_DID_STATUS.INACTIVE : COUNTRY_DID_STATUS.ACTIVE
    }
    mutateUpdateStatus(payload);
  }

  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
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

  const handleSummary = () => {
    setIsFiltered(false);
    setTabSummary((prev) => ({
      ...prev,
      collapse: !prev.collapse,
    }));
  };

  useEffect(() => {
    const logsResultData = commonTableData?.result?.logs;
    if (logsResultData) {
      const logsData = logsResultData?.map((item) => ({
        label: item?.key?.replace(/_/g, " "),
        key: item?.key,
        amount: null,
        iconText: item?.count,
        planDate: item?.date ? item?.date : null,
      }));
      setLogsData(logsData);
    }
  }, [commonTableData]);

  const didColumns = [

    {
      header: "Country",
      accessor: "country_name",
      cell: (country_name, data) => (
        <div className="flex items-baseline gap-2 ">
          {/* Country Prefix */}
          <span className="mt-1">
            <ReactCountryFlag svg
              style={{
                width: '1em',
                height: '1em',
              }}
              title={data?.country_code_iso2} countryCode={data?.country_code_iso2} />
          </span>
          <span
            className={`${country_name ? "text-primary cursor-pointer" : ""}`}
          >
            {country_name || "--"}{data?.dial_code ? ` (${data?.dial_code})` : ""}
          </span>
        </div>
      ),
    },
    // {
    //   header: "Country Prefix",
    //   accessor: "dial_code",
    //   cell: (number, data) => (
    //     <span className="flex flex-col">
    //       <NumberWithFlag number={number} />
    //       {/* <small className="pl-[30px] font-semibold">{data?.did_name}</small> */}
    //     </span>
    //   ),
    // },
    {
      header: "ISO Code",
      accessor: "country_code_iso2",
      cell: (iso, data) => <span className="flex flex-col">{iso || "--"}</span>,
    },
    {
      header: "DID Package Cost",
      accessor: "packages_cost",
      isSubHeader: true,
      subHeader: (
        <div className="flex justify-center pt-1">
          <small className="border-r border-white last:border-0 pr-2 leading-none font-normal w-1/4 text-center">
            Local
          </small>
          <small className="border-r border-white last:border-0 px-2 leading-none font-normal w-2/5 text-center">
            Mobile
          </small>
          <small className="border-r border-white last:border-0 pl-2 leading-none font-normal w-1/4 text-center">
            Toll-free
          </small>
        </div>
      ),
      cell: (val, data) => {
        const packagesCost = data?.packages_cost || [];
        const localCost = packagesCost.find((p) => p.type === "LOCAL_DID")?.cost || 0;
        const mobileCost = packagesCost.find((p) => p.type === "MOBILE_DID")?.cost || 0;
        const tollFreeCost = packagesCost.find((p) => p.type === "TOLLFREE_DID")?.cost || 0;
        return (
          <>
            <div className="flex items-center">
              <small className="border-r border-white last:border-0 pr-2 leading-none font-normal w-1/3 flex justify-center">
                {localCost}
              </small>
              <small className="border-r border-white last:border-0 px-2 leading-none font-normal w-1/3 flex justify-center">
                {mobileCost}
              </small>
              <small className="border-r border-white last:border-0 pl-2 leading-none font-normal w-1/3 flex justify-center">
                {tollFreeCost}
              </small>
            </div>
          </>
        )
      }
    },


    {
      header: "Status",
      accessor: "status",
      cell: (_, _val) => {
        return _val?.status === 1 ? "Active" : "Deactive";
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
  const optionsAssigned = (props) => {
    const options = [
      {
        id: 1,
        name: props?.status == 0 ? "Activate" : 'Deactivate',
        value: props?.status == 0 ? "activate" : 'Deactivate',
        icon: props?.status == 0 ? <Check className="w-4 h-4 text-green" /> : <CloseIcon className="w-[17px] h-2.5 text-red" />,
        cb: () => { changeStatus({ uuid: props?.uuid, status: props?.status }) },
      },

      // {
      //   id: 2,
      //   name: "Delete",
      //   value: "delete",
      //   icon: <Icon name="TrashBin" />,
      //   cb: () => {
      //     setShowDeleteConfirmation(props);
      //   },
      // }
    ].filter(Boolean);

    return options;
  };

  const filterFields = [
    {
      type: "text",
      key: "company_name",
      placeholder: "Enter company name",
      mainClasses: "w-full min-w-44",
    },
    {
      type: "select",
      key: "did_type",
      placeholder: "Select DID Type",
      mainWidth: "w-full min-w-44",
      options: DID_TYPE,
    },
  ];
  const {
    country: watchCountry,
    timezone: watchTimezone,
    language: watchLanguage,
  } = watch();


  const handleAddDIDCountry = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <AddDIDCountryDrawer
            drawerConfig={{
              title: "Add DID Country",
              width: "25%",
              titleExtraClass: "text-2xl",
            }}
          />
        ),
        header: true,
      })
    );
  };



  return (
    <>
      <section className="w-full bg-white flex overflow-y-auto">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col">
            <div className="pb-3 gap-6 flex flex-col">
              <div className="flex justify-between">
                <div className="flex w-full justify-end">
                  <div className="flex gap-2">
                    <Search
                      placeholder="Search"
                      inputClasses="h-full"
                      onChange={(e) => setSearch(e.target.value)}
                      extraClasses="h-full"
                      value={search}
                    />

                    {/* <CommonButton
                      btnType="button"
                      bgColor="bg-white"
                      border="border-[#009FC9]"
                      submitText="Add DID Countries"
                      hoverBgColor="hover:bg-[#009FC9]/90"
                      textColor="text-[#009FC9]"
                      extraClasses="hover:text-white min-w-[180px]"
                      // contentClasses="flex-row-reverse"
                      isIcon={true}
                      Icon={<Icon name="AddIcon" />}
                      onClick={() => handleAddDIDCountry()}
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
            {tabSummary.collapse && (
              <Summary
                summaryData={logsData || summaryData}
                summaryHeader="DID Number"
                setTabSummary={setTabSummary}
                collapse={tabSummary.collapse}
                tabSummary={tabSummary}
                summaryTitle="DID  Summary"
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

            <div className="w-full flex flex-col gap-2">
              <>

                {/* <div className="w-full text-sm bg-white border border-grey-100 p-4 rounded-md overflow-auto min-h-44 max-h-44 h-full"> */}
                {/* <div className="w-full text-sm bg-white border border-grey-100 p-4 rounded-md overflow-auto  h-full"> */}
                <>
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
                </>
              </>

            </div>
          </div>
        </div>
        <ConfirmationAlert
          show={!!showDeleteConfirmation}
          onClose={() => setShowDeleteConfirmation(null)}
          isLoading={isPendingDelete}
          onConfirm={() => {
            mutateDeleteDIDCountry(showDeleteConfirmation?.uuid);
            setShowDeleteConfirmation(null);
          }}
          message={`Are you sure want to delete this country?`}
        />
      </section>
    </>
  );
};

export default DIDCountry;

