//@ts-nocheck
import { FC, useState, useRef, useEffect } from "react";
import { Dialog } from "@/Widgets";
import { CommonTable } from "@/components";
import { Icon } from "@/assets";
import AddPromptModal from "./AddPromptModal";
import AgentPromptEditorModal from "./AgentPromptEditorModal";
import { QUERY_KEYS } from "./constants";
import { AiStatisticsList } from "./action";

interface SystemAiAgentProps {
    search: string;
    refreshTrigger: number;
    openAddPrompt: boolean;
    setOpenAddPrompt: (val: boolean) => void;
}

const SystemAiAgent: FC<SystemAiAgentProps> = ({ search, refreshTrigger, openAddPrompt, setOpenAddPrompt }) => {
    const tableRef = useRef(null);
    const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
    const [editorData, setEditorData] = useState<{
        show: boolean;
        agentUuid: string;
        fieldName: string;
        displayName: string;
        value: string;
    }>({
        show: false,
        agentUuid: "",
        fieldName: "",
        displayName: "",
        value: "",
    });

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

    const handleOpenEditor = (rowData: any, fieldName: string, displayName: string) => {
        setEditorData({
            show: true,
            agentUuid: rowData?.uuid || "",
            fieldName,
            displayName,
            value: rowData?.[fieldName] || "",
        });
    };

    const callColumns = [
        {
            header: "Agent Name",
            accessor: "label",
            cell: (label) => <span className="font-semibold text-gray-850">{label || "--"}</span>,
        },
        {
            header: "Token Used",
            accessor: "totalTokens",
        },
        {
            header: "Welcome Greeting",
            accessor: "welcome_greeting",
            cell: (greeting, rowData) => (
                <span className="flex items-center gap-2 text-gray-600 justify-between">

                    <span className="block max-w-xs truncate">
                        {greeting || "--"}
                    </span>
                    <span
                        onClick={() => handleOpenEditor(rowData, "welcome_greeting", "Welcome Greeting")}
                        className="cursor-pointer hover:text-primary transition-colors flex-shrink-0"
                    >
                        <Icon name="EyeLine" className="w-4 h-4 text-[#009FC9]" />
                    </span>
                </span>
            ),
        },
        {
            header: "Voice Prompt",
            accessor: "voicePrompt",
            cell: (prompt, rowData) => (
                <span className="flex items-center gap-2 text-gray-600 justify-between">

                    <span className="block max-w-xs truncate">
                        {prompt || "--"}
                    </span>
                    <span
                        onClick={() => handleOpenEditor(rowData, "voicePrompt", "Voice Prompt")}
                        className="cursor-pointer hover:text-primary transition-colors flex-shrink-0"
                    >
                        <Icon name="EyeLine" className="w-4 h-4 text-[#009FC9]" />
                    </span>
                </span>
            ),
        },
        {
            header: "Chat Prompt",
            accessor: "chatPrompt",
            cell: (prompt, rowData) => (
                <span className="flex items-center gap-2 text-gray-600 justify-between">

                    <span className="block max-w-xs truncate">
                        {prompt || "--"}
                    </span>
                    <span
                        onClick={() => handleOpenEditor(rowData, "chatPrompt", "Chat Prompt")}
                        className="cursor-pointer hover:text-primary transition-colors flex-shrink-0"
                    >
                        <Icon name="EyeLine" className="w-4 h-4 text-[#009FC9]" />
                    </span>
                </span>
            ),
        },
    ];

    return (
        <>
            <div className="flex flex-col gap-4">
                <div>
                    <CommonTable
                        {...{
                            queryKey: QUERY_KEYS.AI_STATISTICS_LIST,
                            queryFn: AiStatisticsList,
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

            {/* Prompt/Greeting Editor Modal */}
            <Dialog
                show={!!editorData.show}
                hideCancel
                hideSubmit
                showCloseIcon
                title={`Edit ${editorData.displayName}`}
                mainClass="w-[65%]"
                onClose={() => setEditorData(prev => ({ ...prev, show: false }))}
            >
                <AgentPromptEditorModal
                    uuid={editorData.agentUuid}
                    fieldName={editorData.fieldName}
                    displayName={editorData.displayName}
                    value={editorData.value}
                    onClose={() => setEditorData(prev => ({ ...prev, show: false }))}
                    onSuccess={handleRefetchTableData}
                />
            </Dialog>

            {/* Add Prompt Modal */}
            <Dialog
                show={!!openAddPrompt}
                hideCancel
                hideSubmit
                showCloseIcon
                title="Add Default Prompt"
                mainClass="w-[50%]"
                onClose={() => setOpenAddPrompt(false)}
            >
                <AddPromptModal setOpen={setOpenAddPrompt} />
            </Dialog>
        </>
    );
};

export default SystemAiAgent;
