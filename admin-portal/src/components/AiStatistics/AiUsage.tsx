//@ts-nocheck
import { FC, useState, useRef, useEffect } from "react";
import { CommonTable } from "@/components";
import { QUERY_KEYS } from "./constants";
import { CompanyUsagesList } from "./action";

interface AiUsageProps {
    search: string;
    refreshTrigger: number;
}

const AiUsage: FC<AiUsageProps> = ({ search, refreshTrigger }) => {
    const tableRef = useRef(null);
    const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);

    const handleRefetchTableData = () => {
        if (tableRef?.current) {
            tableRef?.current?.refetchTable();
        }
    };

    useEffect(() => {
        if (refreshTrigger > 0) {
            handleRefetchTableData();
        }
    }, [refreshTrigger]);

    const callColumns = [
        {
            header: "Name",
            accessor: "name",
            cell: (name) => <span className="font-semibold text-gray-850">{name || "--"}</span>,
        },
        {
            header: "Agent Count",
            accessor: "agentCount",
            cell: (count) => <span>{count ?? 0}</span>,
        },
        {
            header: "Session Count",
            accessor: "sessionCount",
            cell: (count) => <span>{count ?? 0}</span>,
        },
        {
            header: "Total Tokens",
            accessor: "totalTokens",
            cell: (tokens) => <span>{tokens ?? 0}</span>,
        },
        {
            header: "Total Cost (USD)",
            accessor: "totalCostUSD",
            cell: (cost) => <span>{cost !== undefined ? `$${Number(cost).toFixed(4)}` : "$0.0000"}</span>,
        },
    ];

    return (
        <div className="flex flex-col gap-4">
            <div>
                <CommonTable
                    {...{
                        queryKey: QUERY_KEYS.AI_COMPANY_USAGES_LIST,
                        queryFn: CompanyUsagesList,
                        service: filters?.[0]?.value ? filters?.[0]?.value : "",
                        columns: callColumns,
                        search: search,
                        filters,
                        sort: null,
                    }}
                    ref={tableRef}
                />
            </div>
        </div>
    );
};

export default AiUsage;
