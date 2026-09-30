//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import moment from "moment";
import { Icon } from "@/assets";
import { Search, Dialog, NumberWithFlag } from "@/Widgets";
import { callHistoryList } from "../../action";
import { Tooltip, CommonTable, CommonButton } from "@/components";
import { convertDateFormateApis, MEDIA_URL } from "@/utils";
import { CellRenderer } from "@/Widgets/NumberWithFlag";
import { FilterLine } from "@/assets/Icons";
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
            <CommonTable
                {...{
                    queryKey: "smsHistoryList",
                    columns: callColumns,
                    queryFn: smsHistoryList,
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

export default CompanySMSLogs;
