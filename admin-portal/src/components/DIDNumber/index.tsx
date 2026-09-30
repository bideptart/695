//@ts-nocheck
import { FC, useState, useRef, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { CloseIcon } from "@/assets/Icons";
import { capitalizeFirstLetter, formatDate } from "@/utils";
import {
  Search,
  FormSelect,
  NumberWithFlag,
  ConfirmationAlert,
  Dialog,
} from "@/Widgets";
import {
  CommonButton,
  CommonTable,
  TextInput,
  CustomSelect,
  Tab,
} from "@/components";
import { deleteDIDNumber, getList, getReleasedList } from "./action";
import { showErrorToast } from "@/Widgets/Toaster";
import { Icon } from "@/assets";
import { DID_TYPE } from "../Rates/constant";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import Summary from "../Billing/summary";
import { summaryData } from "@/constants";
import AddDIDNumberDrawer from "./addDIDNumber";
import { useDispatch } from "react-redux";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import UploadDIDDrawer from "./uploadDID";
import ReactCountryFlag from "react-country-flag";
import UserListing from "./userListing";

const PlanDurationMap = {
  1: "Monthly",
  3: "Quarterly",
  12: "Yearly",
};

const PlanStatusMap = {
  ACTIVE: "text-green",
  EXPIRED: "text-red",
  INACTIVE: "text-orange",
};
const TAB = {
  ASSIGNED: "Assigned DID",
  UNASSIGNED: "Unassigned DID",
  RELEASED: "Released DID",
};

const DIDNumber: FC = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const filterRef = useRef(null);
  const [selectedTab, setSelectedTab] = useState<string>(TAB.ASSIGNED);
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const [search, setSearch] = useState("");
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const [logsData, setLogsData] = useState([]);
  const [commonTableData, setCommonTableData] = useState([]);
  const [userData, setUserData] = useState<{
    userModal: boolean;
    company_uuid: string;
    did_uuid: string;
  }>({
    userModal: false,
    company_uuid: '',
    did_uuid: '',
  });
  const [tabSummary, setTabSummary] = useState({
    collapse: false,
    summarySelected: {},
  });
  const tableRef = useRef(null);
  const tabArray = [
    {
      id: 1,
      name: TAB.ASSIGNED,
      cb: (tab: string) => setSelectedTab(tab),
      error: "",
    },
    {
      id: 2,
      name: TAB.UNASSIGNED,
      cb: (tab: string) => {
        setSelectedTab(tab);
      },
      error: "",
    },
    {
      id: 2,
      name: TAB.RELEASED,
      cb: (tab: string) => {
        setSelectedTab(tab);
      },
      error: "",
    },
  ];
  const { mutate: mutateDeleteDIDNumber, isPending: isPendingDelete } =
    useMutation({
      mutationFn: deleteDIDNumber,
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: ["getDIDList"] });
        queryClient.invalidateQueries({ queryKey: ["getReleasedDIDList"] });
        showSuccessToast("Carrier deleted successfully");
        dispatch(setCloseDrawer());
      },
    });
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
    const logsResultData = commonTableData?.data?.result?.logs;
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

  const callColumns = [
    {
      header: "Company",
      accessor: "company_details",
      cell: (companyName, data) => (
        <span
          className={`${companyName?.name ? "text-primary cursor-pointer" : ""
            }`}
          onClick={() =>
            companyName?.name &&
            navigate(`/company-info/${data?.company_uuid}/dashboard`)
          }
        >
          {companyName?.name || "--"}
        </span>
      ),
    },
    {
      header: "Number",
      accessor: "did_number",
      cell: (number, data) => (
        <span className="flex flex-col">
          <NumberWithFlag number={number} />
          {/* <small className="pl-[30px] font-semibold">
            {data?.did_name || "--"}
          </small> */}
        </span>
      ),
    },
    {
      header: "DID Country",
      accessor: "did_country",
      cell: (country_name, data) => (
        <div className="flex items-baseline gap-2 ">
          {/* <span className="mt-1">
            <ReactCountryFlag svg
              style={{
                width: '1em',
                height: '1em',
              }}
              countryCode={'US'} />
          </span> */}
          <span>
            {country_name || "--"}
          </span>
        </div>
      ),
    },
    {
      header: "DID State",
      accessor: "did_state",
      cell: (value) => {
        return value || "--";
      }
    },
    {
      header: "DID Type",
      accessor: "did_type",
      cell: (_, _val) => {
        return _val?.did_type === "L" ? "Local" : "Toll Free";
      },
    },
    {
      header: "DID Cost",
      accessor: "monthly_cost",
      cell: (value) => {
        return value || "--";
      }
    },
    {
      header: "Buy - Renewal Date",
      accessor: "buy_date",
      cell: (_, data) => {
        return (
          <span className="flex">
            {" "}
            {data?.buy_date
              ? `${formatDate(data?.buy_date)} - ${formatDate(
                data?.renewal_date
              )}`
              : "---"}
            <span className="text-xs">
              {data?.is_trial === "Y" ? `Trial ${days} days` : ""}
            </span>
          </span>
        );
      },
    },





    // {
    //   header: "Assigned To",
    //   accessor: "user_details",
    //   cell: (props) => {
    //     const username = props?.first_name ? (
    //       `${props?.first_name}${props?.last_name ? ` ${props?.last_name}` : ""
    //       }`
    //     ) : (
    //       <p className="text-primary">{"None"}</p>
    //     );
    //     return username;
    //   },
    // },
    // {
    //   header: "Forwarded to",
    //   accessor: "User",
    //   cell: (props, data) => {
    //     const parsedForwardTo =
    //       data?.forward_call_actions && JSON.parse(data?.forward_call_actions);
    //     const forwardedValue =
    //       parsedForwardTo?.call_handling?.business_hours || "";
    //     return (
    //       <span>
    //         {forwardedValue?.type === "EXTENSION" ||
    //           forwardedValue?.type === "VOICEMAIL" ? (
    //           <span>
    //             {capitalizeFirstLetter(forwardedValue?.type)}
    //             <div>
    //               {forwardedValue?.name}
    //               {forwardedValue?.value ? ` (${forwardedValue.value})` : ""}
    //             </div>
    //           </span>
    //         ) : forwardedValue?.type === "DEPARTMENT" ||
    //           forwardedValue?.type === "IVR" ? (
    //           <span>
    //             {capitalizeFirstLetter(forwardedValue?.type)}
    //             <div>{forwardedValue?.name}</div>
    //           </span>
    //         ) : (
    //           "--"
    //         )}
    //       </span>
    //     );
    //   },
    // },

    // {
    //   header: "Site",
    //   accessor: "site_data",
    //   cell: (_, data) => {
    //     // //console.log({ data });
    //     return <span>{data?.site_data?.name || "--"}</span>;
    //   },
    // },
    // {
    //   header: "Forwarded Status",
    //   accessor: "type",
    //   cell: (props, data) => {
    //     return data?.forward_call_actions ? (
    //       "Forwarded"
    //     ) : (
    //       <p className="text-primary">{"None"}</p>
    //     );
    //   },
    // },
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
                // options={[]}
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
      ...(selectedTab == TAB.UNASSIGNED ? [{
        id: 1,
        name: "Assign to User",
        value: "assign",
        icon: <Icon name="User" />,
        cb: () => {
          setUserData({
            userModal: true,
            company_uuid: props?.company_uuid,
            did_uuid: props?.did_number,
          });
        },
        // cb: () =>
        //   navigate(`/company-info/${props?.uuid}/dashboard`, {
        //     state: { company_uuid: props?.uuid },
        //   }),
      }] : [])
      ,
      {
        id: 2,
        name: "Delete",
        value: "delete",
        icon: <Icon name="TrashBin" />,
        cb: () => {
          setShowDeleteConfirmation(props);
        },
      },
      // {
      //   id: 3,
      //   name: "Deactivate",
      //   value: "deactivate",
      //   icon: <CloseIcon className="w-[17px] h-2.5 text-red" />,
      //   cb: () => { },
      // },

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
  const handleAddDIDNumber = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <AddDIDNumberDrawer
            drawerConfig={{
              title: "Add DID Number",
              width: "35%",
              titleExtraClass: "text-2xl",
            }}
          />
        ),
        header: true,
      })
    );
  };
  const handleUploadDnc = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <UploadDIDDrawer
            drawerConfig={{
              title: "Upload DID ",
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
            <div className="pb-3 gap-6 flex flex-col">
              <div className="flex justify-between">
                <div className="flex gap-3 w-1/2">
                  <Tab
                    tabArray={tabArray}
                    tabName={selectedTab}
                    bgColor="bg-white"
                    border="border-b border-grey-400"
                  />
                </div>
                <div className="flex w-full justify-end">
                  <div className="flex gap-2">
                    <CommonButton
                      btnType="button"
                      bgColor="bg-white"
                      border="border-[#009FC9]"
                      submitText="Search"
                      hoverBgColor="hover:bg-[#009FC9]/90"
                      textColor="text-[#009FC9]"
                      extraClasses="hover:text-white"
                      // contentClasses="flex-row-reverse"
                      isIcon={true}
                      Icon={<Icon name="SearchLine" className="w-5 h-5" />}
                      onClick={() => handleFilter()}
                    />

                    {
                      selectedTab !== TAB.RELEASED ?
                        <CommonButton
                          btnType="button"
                          bgColor="bg-white"
                          border="border-[#009FC9]"
                          hoverBgColor="hover:bg-[#009FC9]/90"
                          textColor="text-[#009FC9]"
                          extraClasses="hover:text-white"
                          submitText="Summary"
                          isIcon={true}
                          Icon={
                            <Icon
                              name="Chevron"
                              className={tabSummary.collapse ? "rotate-180" : ""}
                            />
                          }
                          onClick={() => handleSummary()}
                        />
                        : null
                    }

                    {/* <CommonButton
                      btnType="button"
                      bgColor="bg-white"
                      border="border-[#009FC9]"
                      submitText="Add DID"
                      hoverBgColor="hover:bg-[#009FC9]/90"
                      textColor="text-[#009FC9]"
                      extraClasses="hover:text-white"
                      isIcon={true}
                      Icon={
                        <Icon
                          name="AddIcon"
                          className={tabSummary.collapse ? "rotate-180" : ""}
                        />
                      }
                      onClick={() => handleAddDIDNumber()}
                    /> */}
                    {/* <CommonButton
                      btnType="button"
                      bgColor="bg-white"
                      border="border-[#009FC9]"
                      submitText="Upload DID"
                      hoverBgColor="hover:bg-[#009FC9]/90"
                      textColor="text-[#009FC9]"
                      extraClasses="hover:text-white"
                      isIcon={true}
                      Icon={
                        <Icon
                          name="AddIcon"
                          className={tabSummary.collapse ? "rotate-180" : ""}
                        />
                      }
                      onClick={() => handleUploadDnc()}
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
            {tabSummary.collapse && selectedTab !== TAB.RELEASED && (
              <Summary
                summaryData={logsData}
                summaryHeader="DID Number"
                setTabSummary={setTabSummary}
                collapse={tabSummary.collapse}
                tabSummary={tabSummary}
                summaryTitle="DID  Summary"
              />
            )}
            {!tabSummary.collapse && isFilter && (
              <div className="flex gap-1 w-full mb-2 justify-end border  border-gray-200 bg-gray-50 p-2">
                {
                  selectedTab === TAB.RELEASED ? null : <div>
                    <CommonFilter
                      fields={filterFields}
                      ref={filterRef}
                      onFilterChange={handleFilterChange}
                    />
                  </div>
                }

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
            <div></div>
            <div>
              <CommonTable
                {...{
                  queryKey: selectedTab === TAB.RELEASED ? "getReleasedDIDList" : "getDIDList",
                  queryFn: selectedTab === TAB.RELEASED ? getReleasedList : getList,
                  columns: selectedTab === TAB.RELEASED ? callColumns.filter(c => c.accessor !== "action") : callColumns,
                  search,
                  filters,
                  log_key: tabSummary.summarySelected?.key,
                  setTableDataResult: setCommonTableData,
                  listType: selectedTab == TAB.ASSIGNED ? "assigned" : selectedTab == TAB.UNASSIGNED ? "unassigned" : ""
                }}
                ref={tableRef}
              />
            </div>
          </div>
        </div>
        <ConfirmationAlert
          show={!!showDeleteConfirmation}
          onClose={() => setShowDeleteConfirmation(null)}
          isLoading={isPendingDelete}
          onConfirm={() => {
            mutateDeleteDIDNumber(showDeleteConfirmation?.uuid);
            setShowDeleteConfirmation(null);
          }}
          message={`Are you sure want to delete this DID?`}
        />
        <Dialog
          show={!!userData?.userModal}
          hideCancel
          hideSubmit
          showCloseIcon
          mainClass="w-[40%]"
          onClose={() =>
            setUserData({
              userModal: false,
              company_uuid: '',
              did_uuid: '',
            })
          }
        >
          <UserListing
            id={userData?.company_uuid}
            did_uuid={userData?.did_uuid}
            onSuccess={() =>
              setUserData({
                userModal: false,
                company_uuid: '',
                did_uuid: '',
              })
            }
          />
        </Dialog>
      </section>
    </>
  );
};

export default DIDNumber;
