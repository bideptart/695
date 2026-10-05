//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import { Icon } from "@/assets";
import { Dialog, Search } from "@/Widgets";
import { CommonButton } from "@/components";
import { Filter, Play, RefreshCw, Video } from "lucide-react";
import ResponsiveTable from "@/components/BackOffice/ResponsiveTable";
import { TabFrame, ToolButton, NotSent, StatusCell, TextCell } from "../../TabFrame";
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

  /* The topic leads - it is what a person remembers a meeting by. */
  const callColumns = [
    {
      header: "Topic",
      accessor: "name",
      cell: (value: string) => <TextCell value={value} strong />,
    },
    {
      header: "Meeting ID",
      accessor: "meetingId",
      cell: (value: string) => <TextCell value={value} />,
    },
    {
      header: "Type",
      accessor: "type",
      cell: (value: string) => <TextCell value={value} />,
    },
    {
      header: "When",
      accessor: "startUtc",
      cell: (value: string, row: any) =>
        value ? (
          <span className="whitespace-nowrap tabular-nums">
            {convertDateFormateApis(value, "YYYY-MM-DD, HH:mm A" || "") + (row?.endUtc ? " - " + convertDateFormateApis(row?.endUtc, "HH:mm A" || "") : "")}
          </span>
        ) : (
          <NotSent />
        ),
    },
    {
      header: "Duration",
      accessor: "duration",
      cell: (value: string) =>
        value ? <span className="whitespace-nowrap tabular-nums">{MinutesTohhmmss(value)}</span> : <NotSent />,
    },
    {
      header: "Invitees",
      accessor: "members",
      cell: (members) =>
        members && members.length ? (
          <button
            type="button"
            className="text-[13px] font-medium text-primary-500 hover:underline"
            onClick={() => {
              setUserData({
                userModal: true,
                userDataDetails: members
              })
            }}
          >
            {members.length === 1 ? "1 invitee" : `${members.length} invitees`}
          </button>
        ) : members ? (
          <NotSent>Nobody invited</NotSent>
        ) : (
          <NotSent />
        ),
    },
    {
      header: "Status",
      accessor: "status",
      cell: (value: string) => <StatusCell value={value} />,
    },
    {
      header: "Recording",
      accessor: "fileUrlRecording",
      /* The answer sends a list of recording addresses - empty when there is none. */
      cell: (value: string | string[]) => {
        const has = Array.isArray(value) ? value.length > 0 : !!value;
        return (
          <button
            type="button"
            disabled={!has}
            title={has ? "Play recording" : "No recording"}
            onClick={() => setSelectedVideoToPlay(value)}
            className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[12.5px] font-medium ${has ? "border-[#d5e3ec] text-primary-500 hover:border-primary" : "cursor-not-allowed border-[#e4e9f1] text-grey-600"}`}
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {has ? "Play" : "No recording"}
          </button>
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
    <TabFrame
      icon={Video}
      title="Video meetings"
      description="The meetings this company held or has booked, and who was asked"
      testId="company-meetings"
      tools={
        <>
          <Search
            placeholder="Search meetings"
            inputClasses="h-full"
            mainClasses="min-w-0 max-sm:basis-full"
            extraClasses="h-9 w-56 max-sm:w-full"
            onChange={(e) => setSearch(e.target.value)}
            value={search}
          />
          <ToolButton icon={RefreshCw} label="Refresh" onClick={handleRefetchTableData} />
          <ToolButton icon={Filter} label="Filters" pressed={isFilter} onClick={handleFilter} />
        </>
      }
    >
      {isFilter && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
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
      <ResponsiveTable
        {...{
          queryKey: "getMeetings",
          queryFn: getMeetings,
          columns: callColumns,
          filters,
          company_uuid: companyUUID,
          // listType: selectedTab === TAB.PAST_MEETINGS ? "past" : "upcoming",
          search,
        }}
        cardsLabel="Meetings"
        cardsTestId="meeting-cards"
        ref={tableRef}
      />
      <Dialog
        show={!!userData?.userModal}
        hideCancel
        hideSubmit
        showCloseIcon
        mainClass="w-[min(calc(100vw_-_2rem),48rem)]"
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
        mainClass="w-[min(calc(100vw_-_2rem),48rem)]"
        onClose={() => setSelectedVideoToPlay(null)}
        title="Video recording"
      >
        <VideoPlayerModal
          link={selectedVideoToPlay}

        />
      </Dialog>
    </TabFrame>
  );
};

export default Meetings;
