//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import moment from "moment";
import { Icon } from "@/assets";
import { Search, Dialog, NumberWithFlag } from "@/Widgets";
import { callHistoryList } from "../../action";
import { CommonButton } from "@/components";
import { Filter, MessageSquareText, RefreshCw } from "lucide-react";
import ResponsiveTable from "@/components/BackOffice/ResponsiveTable";
import { TabFrame, ToolButton, MoneyCell, CountCell, NotSent, TextCell, WHOLE_NUMBERS } from "../../TabFrame";
import { convertDateFormateApis, MEDIA_URL } from "@/utils";
import { CellRenderer } from "@/Widgets/NumberWithFlag";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import {
    CALL_DIRECTIONS,
    filterFields,
    FORWARD_ICONS,
} from "@/components/CallHistory/constant";
import PlayAudioFile from "@/components/CallHistory/PlayAudioFile";
import { smsHistoryList } from "@/components/SMSHistory/action";
import { SMSfilterFields, SMSfilterFieldsCompany } from "@/components/SMSHistory/constant";

const CompanySMSLogs = () => {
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
            header: "Date / Time",
            accessor: "messages",
            cell: (props, rowData) => {
                const { messages } = rowData;
                const direction = messages?.[0]?.metaData?.direction;
                const at = messages?.[0]?.metaData?.timestamp;
                return (
                    <span className="flex gap-2 items-center whitespace-nowrap">
                        {direction === "Outbound" ? (
                            <Icon name="SMSOutgoing" />
                        ) : (
                            <Icon name="SMSIncoming" />
                        )}
                        <span className="flex flex-col leading-5">
                            <span className="text-[13px] font-medium text-secondary">{at ? convertDateFormateApis(at, "MMM DD, hh:mm A") : <NotSent />}</span>
                            <span className="text-[12px] leading-4 text-grey-700">{direction === "Outbound" ? "Sent" : "Received"}</span>
                        </span>
                    </span>
                );
            },
        },
        {
            header: "Type",
            accessor: "messageMimeType",
            cell: (val) => <TextCell value={val} />,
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
                return <CountCell value={messageSegments} />;
            },
        },
        {
            header: "Cost",
            accessor: "messageCost",
            cell: (props, rowData) => <MoneyCell value={rowData?.messageCost} />,
        },
        {
            header: "Charged segments",
            accessor: "chargedSegments",
            cell: (props, rowData) => <CountCell value={rowData?.chargedSegments} />,
        },
        {
            header: "Profit",
            accessor: "providerCost",
            cell: (props, rowData) => {
                const { messageCost, providerCost } = rowData;
                const isProviderCostZeroOrNull = providerCost == null || Number(providerCost) === 0;
                if (isProviderCostZeroOrNull) {
                    return <NotSent />;
                }
                const cost = Number(messageCost) || 0;
                const provider = Number(providerCost) || 0;
                const profit = cost - provider;
                return !isNaN(profit) ? <MoneyCell value={parseFloat(profit.toFixed(6))} /> : <NotSent />;
            },
        },
    ];

    return (
        <TabFrame
            icon={MessageSquareText}
            title="SMS"
            description="Every text this company sent or received, with what it cost"
            testId="company-sms"
            tools={
                <>
                    <Search
                        placeholder="Search messages"
                        inputClasses="h-full"
                        mainClasses="min-w-0 max-sm:basis-full"
                        extraClasses="h-9 w-56 max-sm:w-full"
                        onChange={(e) => setSearch(e.target.value)}
                        value={search}
                    />
                    <ToolButton icon={RefreshCw} label="Refresh" onClick={handleRefetchTableData} />
                    <ToolButton icon={Filter} label="Filters" pressed={isFilter} onClick={() => handleFilter()} />
                </>
            }
        >
            {isFilter && (
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <CommonFilter
                        fields={SMSfilterFieldsCompany}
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
            <div className={`min-w-0 ${WHOLE_NUMBERS}`}>
            <ResponsiveTable
                {...{
                    queryKey: "smsHistoryList",
                    columns: callColumns,
                    queryFn: smsHistoryList,
                    company_uuid: companyUUID,
                    filters,
                    search,
                }}
                cardsLabel="Messages"
                cardsTestId="sms-cards"
                ref={tableRef}
            />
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
        </TabFrame>
    );
};

export default CompanySMSLogs;
