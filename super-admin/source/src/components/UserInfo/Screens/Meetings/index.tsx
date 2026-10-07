//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import { Icon } from "@/assets";
import { Dialog, Search } from "@/Widgets";
import { CommonButton, CommonTable, Tab } from "@/components";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { MEETINGS_FILTER_FIELDS } from "@/constants";
import { getMeetings } from "../../action";
import { TAB } from "./constant";
import moment from "moment";
import UserDetails from "./userDetails";
import { convertDateFormateApis, MinutesTohhmmss } from "@/utils";
import VideoPlayerModal from "@/components/videoPlayerModal";

const Meetings = () => {
  const { companyUUID } = useOutletContext();
  const [selectedVideoToPlay, setSelectedVideoToPlay] = useState(null);

  const [search, setSearch] = useState<string>("");
  const [selectedTab, setSelectedTab] = useState<string>(TAB.UPCOMING_MEETINGS);
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const [userData, setUserData] = useState({
    userModal: false,
    userDataDetails: [],
  });

  const tableRef = useRef(null);
  const filterRef = useRef<any>(null);
  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
  };

  const handleReset = () => {
    setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };

  const handleFilterChange = (data: any) => {
    setFilters(transFilterObject(data));
  };

  const callColumns = [
    {
      header: "Meeting ID",
      accessor: "meetingId",
    },
    {
      header: "Topic Name",
      accessor: "name",
    },
    {
      header: "Meeting type",
      accessor: "type",
    },
    {
      header: "Start time - End time",
      accessor: "startUtc",
      cell: (value: string, row: any) =>
        convertDateFormateApis(value, "YYYY-MM-DD, HH:mm A" || "") + " - " + convertDateFormateApis(row?.endUtc, "HH:mm A" || "")

    },
    {
      header: "Duration",
      accessor: "duration",
      cell: (value: string) =>
        value ? MinutesTohhmmss(value) : "--",
    },
    {
      header: "Invitees",
      accessor: "members",
      cell: (members, data) => (
        <span
          className="text-primary cursor-pointer"
          onClick={() => {
            if (!members || members?.length === 0) return;
            setUserData({
              userModal: true,
              userDataDetails: members
            })
          }}
        >
          {members ? members?.length : "--"}
        </span>
      ),

    },
    {
      header: "Status",
      accessor: "status",
      cell: (value: string) => value ? value : "--"
    },
    {
      header: "Recording",
      accessor: "fileUrlRecording",
      cell: (value: string) => (
        <div className="flex items-center gap-2">
          <CommonButton
            btnType="button"
            bgColor="bg-white"
            border="border-[#009FC9]"
            hoverBgColor="hover:bg-[#009FC9]/90"
            textColor="text-[#009FC9]"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            isIcon={true}
            disabled={!value}
            Icon={<Icon name="Play" className="w-5 h-5" />}
            onClick={() => setSelectedVideoToPlay(value)}
          />
        </div>
      ),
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
    <section className="bg-white border rounded-lg border-grey-300 h-full w-[calc(100%_-_13rem)] flex flex-col p-3 gap-4 overflow-y-auto">
      <div className="flex justify-between">
        <div className="flex gap-3 w-1/3">
          {/* <Tab
            tabArray={tabArray}
            tabName={selectedTab}
            bgColor="bg-white"
            border="border-b border-grey-400"
          /> */}
        </div>

        <div className="flex justify-end gap-2">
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
            Icon={<Icon name="FilterLine" />}
            onClick={handleFilter}
          />
        </div>
      </div>
      {isFilter && (
        <div className="flex gap-1 w-full">
          <CommonFilter
            fields={MEETINGS_FILTER_FIELDS}
            ref={filterRef}
            onFilterChange={handleFilterChange}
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
            company_uuid: companyUUID,
            // listType: selectedTab === TAB.PAST_MEETINGS ? "past" : "upcoming",
            search,
          }}
          ref={tableRef}
        />
      </div>
      <Dialog
        show={!!userData?.userModal}
        hideCancel
        hideSubmit
        showCloseIcon
        mainClass="w-[50%]"
        onClose={() =>
          setUserData({
            userModal: false,
            userDataDetails: [],
          })
        }
      >
        <UserDetails pricingDetails={userData?.userDataDetails} />
      </Dialog>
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

export default Meetings;
