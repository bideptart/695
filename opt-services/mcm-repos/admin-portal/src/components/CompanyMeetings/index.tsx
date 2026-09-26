//@ts-nocheck
import { useState, useRef, useEffect } from "react";
import { TAB } from "../UserInfo/Screens/Meetings/constant";
import Tab from "../Tab";
import { DateDropdown, Dialog, Search } from "@/Widgets";
import CommonButton from "../CommonButton";
import { Icon } from "@/assets";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { dropdownDateInitialVal, MEETINGS_FILTER_FIELDS } from "@/constants";
import { CommonTable, CustomSelect } from "@/components";
import { getMeetings } from "../UserInfo/action";
import { useCompanyList } from "@/hooks/useCompany";
import {
  capitalizeFirstLetter,
  convertDateFormateApis,
  formatDate,
  MinutesTohhmmss,
} from "@/utils";
import VideoPlayerModal from "../videoPlayerModal";
import { videoCompanyList } from "../SMSHistory/action";
import { useQuery } from "@tanstack/react-query";

const CompanyMeetings = () => {
  const [search, setSearch] = useState<string>("");
  const [selectedTab, setSelectedTab] = useState<string>(TAB.UPCOMING_MEETINGS);
  const [selectedCountry, setSelectedCountry] = useState({});
  const [selectedVideoToPlay, setSelectedVideoToPlay] = useState(null);
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const tableRef = useRef(null);
  const filterRef = useRef(null);
  const [dropdownVal, setDropdownVal] = useState(dropdownDateInitialVal);
  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const { data, isPending } = useQuery({
    queryKey: ["getCompanyListForVideo"],
    queryFn: () => videoCompanyList(),
    select: (data: any) => data?.data || data?.result?.rows || [],
    // enabled: !!call_value,
  });

  const companyOptions =
    data?.result?.rows?.map((item: any) => ({
      label: item?.name || "",
      value: item?.uuid || "",
      icon: (
        <div
          className={`w-1 h-1 rounded-full flex-shrink-0 ${item?.video_count === 0 ? "bg-gray-300" : "bg-green-900"
            }`}
        />
      ),
    })) || [];

  useEffect(() => {
    if (companyOptions?.length > 0 && !selectedCountry?.value) {
      setSelectedCountry(companyOptions[0]);
    }
  }, [companyOptions, selectedCountry]);



  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
    // setFilters([]);
    setDropdownVal(dropdownDateInitialVal);
  };

  const handleReset = () => {
    setSearch("");
    setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
    setDropdownVal(dropdownDateInitialVal);
  };

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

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
                filter_type: dropdownVal.date_type,
              }
              : filter
          );
        } else {
          return [
            ...prev,
            {
              key: "date",
              value: dropdownVal.value,
              filter_type: dropdownVal.date_type,
            },
          ];
        }
      });
    }
  }, [dropdownVal?.value]);

  const callColumns = [
    // {
    //   header: "Account No",
    //   accessor: "createdAt",
    // },
    // {
    //   header: "Email",
    //   accessor: "user",
    // },
    {
      header: "Topic Name",
      accessor: "name",
      cell: (value: string) => value || "--",
    },
    {
      header: "Meeting type",
      accessor: "type",
      cell: (value: string) => capitalizeFirstLetter(value),
    },
    {
      header: "Start time - End time",
      accessor: "startUtc",
      isSubHeader: true,
      cell: (value: string, row: any) => (
        <div className="flex items-center justify-center">
          {convertDateFormateApis(value, "YYYY-MM-DD, HH:mm A" || "") + " - " + convertDateFormateApis(row?.endUtc, "HH:mm A" || "")
          }
        </div>
      )
      ,
    },

    {
      header: "Duration",
      accessor: "duration",
      cell: (value: string) =>
        value ? MinutesTohhmmss(value) : "--",
    },
    {
      header: "Status",
      accessor: "status",
      cell: (value: string) => value ? value : "--"
    },
    {
      header: "Recording",
      accessor: "fileUrlRecording",
      cell: (value: any) => {
        const recordings = Array.isArray(value) ? value : value ? [value] : [];
        return (
          <div className="flex items-center gap-2 flex-wrap">
            {recordings?.length > 0 ? (
              recordings?.map((url: string, index: number) => (
                <CommonButton
                  key={index}
                  btnType="button"
                  bgColor="bg-white"
                  border="border-[#009FC9]"
                  hoverBgColor="hover:bg-[#009FC9]/90"
                  textColor="text-[#009FC9]"
                  extraClasses="hover:text-white !py-1 !px-2 h-8"
                  isIcon={true}
                  Icon={<Icon name="Play" className="w-4 h-4" />}
                  submitText={recordings.length > 1 ? `${index + 1}` : ""}
                  onClick={() => setSelectedVideoToPlay(url)}
                />
              ))
            ) : (
              "--"
            )}
          </div>
        );
      },
    },
  ];

  const tabArray = [
    {
      id: 1,
      name: TAB.UPCOMING_MEETINGS,
      cb: (tab: string) => setSelectedTab(tab),
      error: "",
    },
    {
      id: 2,
      name: TAB.PAST_MEETINGS,
      cb: (tab: string) => {
        setSelectedTab(tab);
      },
      error: "",
    },
  ];
  return (
    <section className="bg-white border rounded-lg border-grey-300 h-full w-full flex flex-col p-3 gap-4 overflow-y-auto">
      <div className="flex justify-between">
        <div className="flex gap-4 w-full">
          {/* <div className="w-1/2">
            <Tab
              tabArray={tabArray}
              tabName={selectedTab}
              bgColor="bg-white"
              border="border-b border-grey-400"
            />
          </div> */}
        </div>
        <div className="flex justify-end gap-2">
          <CustomSelect
            label="Select Company:"
            isSearch
            options={companyOptions}
            value={selectedCountry}
            onChange={(selectedPlan: any) =>
              setSelectedCountry({ ...selectedPlan })
            }
            mainDirection="flex-row w-full"
            positionClasses="min-w-46"
            mainWidth="gap-4"
          // mainClasses="w-full min-w-44"
          />

          <CommonButton
            btnType="button"
            bgColor="bg-white"
            border="border-[#009FC9]"
            hoverBgColor="hover:bg-[#009FC9]/90"
            textColor="text-[#009FC9]"
            extraClasses="hover:text-white"
            // contentClasses="flex-row-reverse"
            submitText="Search"
            isIcon={true}
            Icon={<Icon name="SearchLine" />}
            onClick={handleFilter}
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
        </div>
      </div>
      {isFilter && (
        <div className="flex gap-1 w-full border  border-gray-200 bg-gray-50 p-2">
          <CommonFilter
            fields={MEETINGS_FILTER_FIELDS}
            ref={filterRef}
            onFilterChange={handleFilterChange}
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
            extraClasses="h-full"
            onChange={(e) => setSearch(e.target.value)}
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
      <div>
        <CommonTable
          {...{
            queryKey: "getMeetings",
            queryFn: getMeetings,
            columns: callColumns,
            filters,
            company_uuid: selectedCountry?.value || '',
            // listType: selectedTab === TAB.PAST_MEETINGS ? "past" : "upcoming",
            search,
            uuidTablePlaceholder: "Select a company to view meetings",
            isCompanyUuid: true
          }}
          ref={tableRef}
        />
      </div>
      <Dialog
        show={!!selectedVideoToPlay}
        hideCancel
        hideSubmit
        showCloseIcon
        mainClass="w-[50%]"
        onClose={() => setSelectedVideoToPlay(null)}
        title="Video recording"
      >
        <VideoPlayerModal
          link={selectedVideoToPlay}

        />
      </Dialog>
    </section>
  );
};

export default CompanyMeetings;
