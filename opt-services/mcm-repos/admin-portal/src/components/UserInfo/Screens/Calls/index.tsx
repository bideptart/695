//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import moment from "moment";
import { Icon } from "@/assets";
import { Search, Dialog, NumberWithFlag } from "@/Widgets";
import { callHistoryList } from "../../action";
import { Tooltip, CommonTable, CommonButton } from "@/components";
import { convertDateFormateApis, MEDIA_URL, SecondsTohhmmss } from "@/utils";
import { CellRenderer } from "@/Widgets/NumberWithFlag";
import { FilterLine } from "@/assets/Icons";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import {
  CALL_DIRECTIONS,
  filterFields,
  FORWARD_ICONS,
} from "@/components/CallHistory/constant";
import PlayAudioFile from "@/components/CallHistory/PlayAudioFile";
import { showErrorToast } from "@/Widgets/Toaster";

const Calls = () => {
  const [search, setSearch] = useState<string>("");
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const { companyUUID } = useOutletContext();
  const tableRef = useRef(null);
  const filterRef = useRef(null);
  const [selectedAudioToPlay, setSelectedAudioToPlay] = useState(null);
  const [isLoadAudioFile, setIsLoadAudioFile] = useState(false);

  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const handleReset = () => {
    setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
  };

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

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
      accessorKey: "destination_number",
      header: "Destination",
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
          departmentName = "Unknown";
        }

        let ivrName = "";
        if (element?.forward_type === "IVR") {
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
                    ) : element?.forward_type === "IVR" ? (
                      <span className="flex items-center gap-2">
                        <Icon name="PhoneIcon" width={12} height={12} />
                        <span>{ivrName || "--"}</span>
                      </span>
                    ) : (
                      <>{element?.forward_type || "--"} </>
                    )}
                  </span>
                )}
              </>
            )}
          </>
        );
      },
    },
    // {
    //   header: "Provider",
    //   accessor: "provider",
    // },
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
          ? `${MEDIA_URL}/${companyUUID}/recording/${props?.recording_file}`
          : "";

        return (
          <span className="flex mt-2 text-center gap-2 items-center">
            {/* {props?.recording_file ? ( */}
            <Tooltip text={!props?.recording_file ? "No recording file available" : "Play Recording"}>
              <span className="flex items-center gap-4 text-center">
                <span
                  onClick={() => {
                    if (!props?.recording_file) {
                      showErrorToast("No recording file available");
                      return;
                    }
                    setSelectedAudioToPlay(recordingSrcUrl); setIsLoadAudioFile(true)
                  }}
                  className={`inline-flex gap-5 ${!props?.recording_file ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
                >
                  <Icon
                    name="Play"
                    className="w-5 h-5 text-primary cursor-pointer"
                  />
                </span>
              </span>
            </Tooltip>
            {/* ) : (
              <small>---</small>
            )} */}

          </span>
        );
      },
    },
  ];

  return (
    <section className="bg-white border rounded-lg border-grey-300 h-full w-[calc(100%_-_13rem)] flex flex-col p-3 gap-4 overflow-y-auto">
      <div className="flex justify-between">
        <div className="flex w-full justify-end gap-2">
          <Search
            placeholder="Search"
            inputClasses="h-full"
            extraClasses="h-full"
            onChange={(e) => setSearch(e.target.value)}
            value={search}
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
            onClick={handleRefetchTableData}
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
            Icon={<FilterLine />}
            onClick={() => handleFilter()}
          />
        </div>
      </div>
      {isFilter && (
        <div className="flex gap-1 w-full">
          <CommonFilter
            fields={filterFields}
            onFilterChange={handleFilterChange}
            ref={filterRef}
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
      <CommonTable
        {...{
          queryKey: "billingList",
          columns: callColumns,
          queryFn: callHistoryList,
          company_uuid: companyUUID,
          filters,
          search,
        }}
        ref={tableRef}
      />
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
  );
};

export default Calls;
