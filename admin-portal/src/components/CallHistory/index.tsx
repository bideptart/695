//@ts-nocheck
import { FC, useCallback, useEffect, useRef, useState } from "react";
import moment from "moment";
import {
  CommonButton,
  CommonTable,
  CustomSelect,
  Tooltip,
  FullPageLoader,
} from "@/components";
import { DateDropdown, NumberWithFlag, Dialog, Search } from "@/Widgets";
import { Icon } from "@/assets";
import { convertDateFormateApis, MEDIA_URL, SecondsTohhmmss } from "@/utils";
import { summaryData } from "@/constants";
import { callHistoryList } from "../UserInfo/action";
import { useCompanyList } from "@/hooks/useCompany";
import { CellRenderer } from "@/Widgets/NumberWithFlag";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { CALL_DIRECTIONS, filterFields, FORWARD_ICONS } from "./constant";
import Summary from "../Billing/summary";
import PlayAudioFile from "./PlayAudioFile";
import { dropdownInitialVal } from "../Rates/constant";

const CallHistory: FC = () => {
  const [search, setSearch] = useState("");
  const filterRef = useRef(null);
  const { data, isPending } = useCompanyList();
  const [selectedCountry, setSelectedCountry] = useState({});
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const tableRef = useRef(null);
  const [logsData, setLogsData] = useState([]);
  const [dropdownVal, setDropdownVal] = useState(dropdownInitialVal);
  const [tabSummary, setTabSummary] = useState({
    collapse: false,
    summarySelected: {},
  });
  const [commonTableData, setCommonTableData] = useState([]);
  const [selectedAudioToPlay, setSelectedAudioToPlay] = useState(null);
  const [isLoadAudioFile, setIsLoadAudioFile] = useState(false);
  // const dateFilter

  const companyListData = Array.isArray(data?.result?.rows)
    ? data?.result?.rows?.filter((item) => item?.db_status === 1)
    : [];
  console.log(selectedCountry, 'selectedCountry');

  const handleFilter = () => {
    // if (!isFilter) {
    //   setFilters([]);
    // }
    setIsFiltered((prev) => !prev);
    setTabSummary({
      collapse: false,
      summarySelected: {},
    });
  };

  const handleFilterChange = useCallback((data: any) => {
    setFilters(transFilterObject(data));
  }, []);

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

  useEffect(() => {
    if (isFilter) {
      setFilters((prev) => {
        const existingIndex = prev.findIndex((filter) => filter.key === "date");

        if (existingIndex !== -1) {
          return prev.map((filter, index) => {
            if (index === existingIndex) {
              return {
                ...filter,
                value: dropdownVal.value,
                filter_type: dropdownVal.date_type,
              };
            }
            return filter;
          });
        } else {
          return [
            // ...prev,
            {
              key: "date",
              value: dropdownVal.value,
              filter_type: dropdownVal.date_type,
            },
          ];
        }
      });
    }
  }, [dropdownVal?.value, isFilter]);

  const handleTableDataRefetch = () => {
    if (tableRef?.current) {
      tableRef?.current.refetchTable();
    }
  };

  const handleReset = () => {
    setSearch("");
    // setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };

  // const { mutate: mutateDeletePlan } = useMutation({
  //   mutationFn: deletePlan,
  //   onSuccess: (data) => {
  //     queryClient.invalidateQueries({ queryKey: ["planList"] });
  //     showSuccessToast("Plan Deleted Successfully");
  //   },
  // });

  const callColumns = [
    {
      header: "Date",
      accessor: "start_stamp",
      cell: (val, row) => {
        const direction =
          row?.direction === "Inbound" &&
            row?.billsec === 0 &&
            row?.is_voicemail === 0
            ? "Missed"
            : row?.direction;
        return (
          <Tooltip text={direction}>
            <span className="flex items-center gap-2">
              {CALL_DIRECTIONS[direction]}
              {convertDateFormateApis(val, "MMM DD, hh:mm A")}
            </span>
          </Tooltip>
        );
      },
    },
    {
      header: "From",
      accessor: "caller_id_number",
      cell: (val, row) => {
        return (
          <span>
            {val?.length > 5 ? (
              <span className="flex items-center gap-1">
                <CellRenderer value={val} />
              </span>
            ) : (
              <span className="flex flex-col">
                {/* {extensionObj[row?.extension] || "NA"} */}
                <span className="flex items-center">
                  <Icon name="Grid" className="w-3 h-3 text-grey-500" />
                  <small className="italic">{`(${row?.extension || "NA"
                    })`}</small>
                </span>
              </span>
            )}
          </span>
        );
      },
    },
    {
      header: "Via DID",
      accessor: "destination_number",
      cell: (number, data) => {
        if (data?.direction === "Outbound") {
          return <CellRenderer value={data?.destination_number} />;
        } else if (data?.direction === "Inbound") {
          return <CellRenderer value={data?.caller_id_number} />;
        }
      },
    },
    {
      header: "To",
      accessor: "destination_number",
      cell: (val, row) => {
        const selectedDepartment = {};
        // row?.forward_type === "DEPARTMENT"
        //   ? dataDepartmentList?.find(
        //       (item) => item?.uuid === row?.forward_value
        //     )
        //   : null;
        const callDirection = row?.direction;
        if (callDirection === "Outbound") {
          return <NumberWithFlag number={row?.destination_number} />;
        } else {
          if (!row?.forward_type) {
            return (
              <Tooltip position="left" text="EXTENSION">
                <span className="flex items-center gap-2 cursor-pointer">
                  <span className="flex items-center justify-center">
                    {FORWARD_ICONS["EXTENSION"]}
                  </span>
                  <NumberWithFlag number={row?.destination_number} />
                </span>
              </Tooltip>
            );
          }
          return (
            <Tooltip position="left" text={row?.forward_type}>
              <span className="flex items-center gap-2 cursor-pointer">
                <span className="flex items-center justify-center">
                  {FORWARD_ICONS[row?.forward_type]}
                </span>
                {selectedDepartment?.name
                  ? selectedDepartment.name
                  : row?.forward_name}
                <small className="italic">
                  {row?.forward_type === "EXTENSION" ||
                    row?.forward_type === "VOICEMAIL"
                    ? `(${row?.forward_value})`
                    : ""}
                  {/* {row?.forward_type === "DEPARTMENT"
                    ? extensionObj[row?.destination_number]
                      ? `(${extensionObj[row?.destination_number]})`
                      : ""
                    : ""} */}
                  {row?.forward_type === "DEPARTMENT"
                    ? row?.destination_number
                      ? row?.destination_number
                      : ""
                    : ""}
                </small>
              </span>
            </Tooltip>
          );
        }
      },
    },
    {
      header: "Start time - End time",
      accessor: "start_stamp",
      cell: (val, data) => {
        const formattedStartTime = moment(data?.start_stamp).format("hh:mm A");
        const formattedEndTime = moment(data?.end_stamp).format("hh:mm A");
        return (
          <span className="flex items-center gap-2">
            {/* {CALL_DIRECTIONS[direction]} */}
            {formattedStartTime} - {formattedEndTime}
          </span>
        );
      },
    },
    {
      header: "Duration",
      accessor: "billsec",
      cell: (billSec) => {
        return (
          <p>
            {SecondsTohhmmss(billSec)}
            {/* {billSec && typeof billSec === "string"
              ? billSec?.slice(3)
              : parseInt(billSec || 0)} */}
          </p>
        );
      },
    },
    {
      header: "Destination",
      accessorKey: "destination_number",
      cell: (val, props) => {
        const element = props;
        let members = [];

        if (element?.forward_type && element?.members) {
          members = element?.members?.split(",")?.map((item) => {
            return {
              name: "Unknown",
              extension: item,
            };
          });
        }

        let departmentName = "";
        if (
          element?.forward_type === "DEPARTMENT" ||
          element?.forward_type === "VOICEMAILGROUP"
        ) {
          // departmentName =
          //   ringGroupListData?.data?.data?.result?.rows?.find(
          //     (item) => item?.uuid === element?.forward_value
          //   )?.title || "Unknown";
          departmentName = "Unknown";
        }

        let ivrName = "";
        if (element?.forward_type === "IVR") {
          // ivrName =
          //   ivrListData?.data?.data?.result?.rows?.find(
          //     (item) => item?.uuid === element?.forward_value
          //   )?.name || "Unknown";
          ivrName = "Unknown";
        }

        return (
          <>
            {element?.is_voicemail ? (
              <span className="flex items-center">
                <span>
                  {element?.forward_type === "VOICEMAILGROUP" ? (
                    <Icon name="VoicemailLineIcon" width={20} height={20} />
                  ) : (
                    <Icon name="VoicemailIcon" width={20} height={20} />
                  )}
                </span>
                <div>
                  {element?.forward_type === "VOICEMAILGROUP" ? (
                    element?.forward_name ? (
                      <Tooltip text={element?.forward_name}>
                        <span className="flex items-center">
                          <span>{element?.forward_name || "--"}</span>
                        </span>
                      </Tooltip>
                    ) : (
                      // <CustomToolTip
                      //   id={props?.row?.id}
                      //   options={members}
                      //   accessorKey="name"
                      //   separatorComponent={SeparatorItem}
                      //   controlled={true}
                      //   enableTooltip={members?.length > 0}
                      // >
                      //   <span className="flex items-center gap-2">
                      //     <span>{element?.forward_name}</span>
                      //   </span>
                      // </CustomToolTip>
                      "Department Voicemail"
                    )
                  ) : element?.forward_type === "VOICEMAIL" ? (
                    element?.forward_name ? (
                      <span className="flex items-center">
                        <span>
                          {element?.forward_name}{" "}
                          <span className=" flex gap-1 text-xs items-center">
                            <Icon
                              name="Grid"
                              className="w-3 h-3 text-grey-500"
                            />
                            <small className="italic">{`(${element?.forward_value || "--"
                              })`}</small>
                          </span>
                        </span>
                      </span>
                    ) : (
                      "Voicemail"
                    )
                  ) : (
                    // capitalizeWords(element?.forward_type?.toLowerCase(), " ")
                    element?.forward_type
                  )}
                </div>
              </span>
            ) : (
              <>
                {element?.destination_number ? (
                  <span className="flex items-center">
                    <div className="flex flex-col">
                      <div>
                        {element?.destination_number || "--"}
                        {/* {getNumberName(element?.destination_number, false)} */}
                      </div>
                      {element?.destination_number?.length < 5 && (
                        <span className=" flex gap-1 text-xs items-center">
                          <Icon name="Grid" className="w-3 h-3 text-grey-500" />
                          <small className="italic">{`(${element?.destination_number || "--"
                            })`}</small>
                        </span>
                      )}
                      {element?.destination_number?.length > 5 &&
                        element?.destination_number?.includes("+") && (
                          <div className="text-xs">
                            <CellRenderer value={element?.destination_number} />
                          </div>
                        )}
                    </div>
                  </span>
                ) : (
                  <span className="flex">
                    {element?.forward_type === "EXTENSION" ? (
                      <div className="flex flex-col">
                        <div>
                          {/* {getNumberName(element?.forward_value, false)} */}
                          {element?.forward_name || "--"}
                        </div>
                        {element?.forward_value?.length < 5 && (
                          <div className="text-xs">{`Ext. ${element?.forward_name || "--"
                            }`}</div>
                        )}
                        {element?.forward_value?.length > 5 &&
                          element?.forward_value.includes("+") && (
                            <div className="text-xs">
                              <CellRenderer
                                value={element?.forward_value || "--"}
                              />
                            </div>
                          )}
                      </div>
                    ) : element?.forward_type === "DEPARTMENT" ||
                      element?.forward_type === "VOICEMAILGROUP" ? (
                      <Tooltip text={departmentName}>
                        <span className="flex items-center">
                          <span>{departmentName || "--"}</span>
                        </span>
                      </Tooltip>
                    ) : // <CustomToolTip
                      //   id={props?.row?.id}
                      //   options={members}
                      //   accessorKey="name"
                      //   separatorComponent={SeparatorItem}
                      //   controlled={true}
                      //   enableTooltip={members?.length > 0}
                      // >
                      //   <span className="flex items-center gap-2">
                      //     <UsersIcon />
                      //     <span>{departmentName}</span>
                      //   </span>
                      // </CustomToolTip>

                      element?.forward_type === "IVR" ? (
                        <span className="flex items-center gap-2">
                          <Icon name="PhoneIcon" width={12} height={12} />
                          <span>{ivrName || "--"}</span>
                        </span>
                      ) : (
                        <>
                          {element?.forward_type || "--"}{" "}
                          {/* {handleMembers(element?.members)} */}
                        </>
                      )}
                  </span>
                )}
              </>
            )}
          </>
        );
      },
    },
    {
      header: "Provider",
      accessor: "provider",
    },
    {
      accessor: "status",
      header: "Status",
      cell: (val) => {
        const status = val?.toLowerCase()?.replaceAll("_", " ") || "---";
        return (
          <span style={{ textTransform: "capitalize" }} className={`text`}>
            {status}
          </span>
        );
      },
    },

    {
      header: "Cost",
      accessor: "cost",
    },
    {
      header: "Charge",
      accessor: "charge",
    },
    {
      header: "Profit",
      accessor: "profit",
    },
    {
      header: "Action",
      accessor: "action",
      cell: (_, props) => {
        const recordingSrcUrl = props?.recording_file
          ? `${MEDIA_URL}/${selectedCountry?.value}/recording/${props?.recording_file}`
          : "";
        return (
          <span className="flex mt-2 text-center gap-2 items-center">
            {props?.recording_file ? (
              <span className="flex items-center gap-4 text-center">
                <span
                  onClick={() => {
                    setSelectedAudioToPlay(recordingSrcUrl);
                    setIsLoadAudioFile(true);
                  }}
                  className="inline-flex gap-5"
                >
                  <Icon
                    name="Play"
                    className="w-5 h-5 text-primary cursor-pointer"
                  />
                </span>
              </span>
            ) : (
              <small>---</small>
            )}
            {/* <span className="cursor-pointer">
              <Icon
                name="PhoneIcon"
                className="text-green-400 xxl:w-4 xl:w-4 lg:w-5 md:w-4 sm:w-4 xs:w-4"
              />
            </span>
            <span role="button" className="cursor-pointer">
              <Icon name="Letter" className="text-primary w-4" />
            </span> */}
          </span>
        );
      },
    },
  ];

  return (
    <>
      {isPending && <FullPageLoader />}
      <section className="w-full bg-white flex overflow-y-auto">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col">
            <div className="pb-3  flex flex-col gap-6">
              <div className="flex justify-between">
                <div className="flex items-center gap-2">
                  <CustomSelect
                    label="Select Company:"
                    isSearch
                    options={
                      companyListData?.map((item: any) => ({
                        label: item?.name || "",
                        value: item?.uuid || "",
                      })) || []
                    }
                    value={selectedCountry}
                    onChange={(selectedPlan: any) => {
                      setSelectedCountry({ ...selectedPlan });
                    }}
                    mainDirection="flex-row w-full"
                    labelExtraClasses="whitespace-nowrap"
                    positionClasses="min-w-46"
                    mainWidth="gap-4"
                  />
                </div>
                <div className="flex gap-2 justify-end">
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
                  {selectedCountry?.value ? (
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
                  ) : null}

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
              {!tabSummary.collapse && isFilter && (
                <div className="flex gap-1 w-full border  border-gray-200 bg-gray-50 p-2">
                  <CommonFilter
                    fields={filterFields}
                    onFilterChange={handleFilterChange}
                    ref={filterRef}
                  />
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
            {tabSummary.collapse && selectedCountry?.value && (
              <Summary
                summaryData={logsData}
                summaryHeader="Call History"
                setTabSummary={setTabSummary}
                collapse={tabSummary.collapse}
                summaryTitle="Call History Summary"
                tabSummary={tabSummary}
              />
            )}
            <div>
              <CommonTable
                {...{
                  queryKey: "callHistoryList",
                  queryFn: callHistoryList,
                  columns: callColumns,
                  global_search: search || "",
                  company_uuid: selectedCountry?.value,
                  isCompanyUuid: true,
                  filters,
                  log_key: tabSummary.summarySelected?.key,
                  setTableDataResult: setCommonTableData,
                  uuidTablePlaceholder: "Select a company to view call history",
                }}
                ref={tableRef}
              />
            </div>
          </div>
        </div>
        <Dialog
          show={!!selectedAudioToPlay}
          onSubmit={() => { }}
          hideCancel
          hideSubmit
          showCloseIcon
          mainClass="w-[30%]"
          onClose={() => setSelectedAudioToPlay(null)}
          isLoading={isLoadAudioFile}
          title="Play Audio"
        >
          <PlayAudioFile
            srcUrl={selectedAudioToPlay}
            setIsLoadAudioFile={setIsLoadAudioFile}
            isLoadAudioFile={isLoadAudioFile}
          />
        </Dialog>
      </section>
    </>
  );
};

export default CallHistory;
