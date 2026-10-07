//@ts-nocheck
import { FC, useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { TAB } from "../User/constant";
import { showSuccessToast } from "@/Widgets/Toaster";
import { setOpenDrawer } from "../../services/redux/drawerSlice";
import { formatDate } from "@/utils";
import { FormSelect, Search, ConfirmationAlert, Dialog } from "@/Widgets";
import {
    CommonButton,
    TextInput,
    CustomSelect,
    CommonTable,
    Tab,
} from "@/components";
import { Icon } from "@/assets";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { RATE_CARD_FILTER_FIELDS } from "@/constants";
import CostDetails from "../Plans/CostDetails";
import ChatDetails from "./chatDetails";
import ReplyModal from "./ReplyModal";
import { QUERY_KEYS } from "./constants";
import { CustomePlanList } from "./action";


const CustomPlanRequest: FC = () => {
    const queryClient = useQueryClient();
    const tableRef = useRef(null);
    const filterRef = useRef(null);
    const dispatch = useDispatch();
    const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
    const [replyData, setReplyData] = useState({
        replyModal: false,
        replyDataDetails: [],
    });
    const [openSend, setOpenSend] = useState<boolean>(false);
    const [id, setId] = useState<string>("");
    const { register, setValue, watch } = useForm({
        defaultValues: {
            name: "",
            rate: "",
            rate_type: "",
            date: "",
        },
    });
    const [search, setSearch] = useState("");
    const [dropdownVal, setDropdownVal] = useState();
    const [selectedTab, setSelectedTab] = useState<string>("Call");
    const [isFilter, setIsFiltered] = useState(false);
    const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
    const navigate = useNavigate();


    const handleFilterChange = (data) => {
        setFilters(transFilterObject(data));
    };

    const handleRefetchTableData = () => {
        if (tableRef?.current) {
            tableRef?.current?.refetchTable();
        }
    };



    const handleFilter = () => {
        setIsFiltered((prev) => !prev);
    };

    const handleReset = () => {
        setSearch("");
        setDropdownVal(dropdownInitialVal);
        setFilters([]);
        if (filterRef?.current) {
            filterRef.current?.resetFilters();
        }
    };


    const optionsAssigned = (props) => {
        const options = [
            {
                id: 1,
                name: "View",
                value: "view",
                icon: <Icon name="EyeLine" />,
                cb: (initialData) => {

                    setReplyData({
                        replyModal: true,
                        replyDataDetails: initialData,
                    })

                }
            },
            {
                id: 2,
                name: "Reply",
                value: "reply",
                icon: <Icon name="PlanIcon" />,
                cb: (props) => {
                    setId(props?.id)
                    setOpenSend(true)

                },
            },
        ].filter(Boolean);

        return options;
    };

    const handleDIDRateDetail = (initialData) => {
        dispatch(
            setOpenDrawer({
                content: (
                    <DidRateDetail
                        drawerConfig={{
                            title: "DID Rate Details",
                            width: "60%",
                        }}
                        initialData={initialData}
                        uuid={initialData?.uuid}
                    />
                ),
                header: true,
            })
        );
    };

    const callColumns = [
        {
            header: "Date",
            accessor: "created_at",
            cell: (name, data) => <span className="flex flex-col">{formatDate(name) || "--"}</span>,
        },

        {
            header: "Name",
            accessor: "name",
            cell: (name, data) => <span className="flex flex-col">{name || "--"}</span>,
        },
        {
            header: "Contact No.",
            accessor: "contact_no",
            cell: (value: string) => <span>{value ? "+" + value?.slice(0, 2) + "-" + value?.slice(2) : "--"}</span>,
        },
        {
            header: "Email Address",
            accessor: "email",
            cell: (value: string, props) => {
                return (
                    <span>{value || "--"}</span>
                );
            },
        },
        {
            header: "Message",
            accessor: "requests",
            cell: (value: string, props) => {
                return (
                    <span>{value?.[0]?.message?.length > 100 ? value?.[0]?.message?.slice(0, 100) + "..." : value?.[0]?.message ? value?.[0]?.message : "--"}</span>
                );
            },
        },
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
                                isActionDropdown={true}
                                rowData={props}
                            />
                        </span>
                    </span>
                );
            },
        },
    ];


    return (
        <>
            <section className="w-full bg-white flex overflow-y-auto">
                <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
                    <div className="px-3 flex flex-col">
                        <div className="pb-2 gap-3 flex flex-col">
                            <div className="flex justify-between">
                                <div className="flex gap-3 w-2xs">

                                </div>
                                <div className="flex gap-2">
                                    <Search
                                        placeholder="Search"
                                        inputClasses="h-full"
                                        onChange={(e) => setSearch(e.target.value)}
                                        extraClasses="h-full"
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
                                        onClick={() => handleRefetchTableData()}
                                    />
                                </div>
                            </div>

                        </div>
                        <div>
                            <CommonTable
                                {...{

                                    queryKey: QUERY_KEYS.CUSTOM_PLAN_LIST,
                                    queryFn: CustomePlanList,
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
                </div>
            </section>

            <Dialog
                show={!!replyData?.replyModal}
                hideCancel
                hideSubmit
                showCloseIcon
                title="Request Message Details"
                mainClass="w-[50%]"
                onClose={() =>
                    setReplyData({
                        replyModal: false,
                        replyDataDetails: [],
                    })
                }
            >
                <ChatDetails data={replyData?.replyDataDetails} />
            </Dialog>
            <Dialog
                show={!!openSend}
                hideCancel
                hideSubmit
                showCloseIcon
                mainClass="w-[50%]"
                onClose={() =>
                    setOpenSend(false)
                }
            >
                <ReplyModal id={id} setOpenSend={setOpenSend} />
            </Dialog>

        </>
    );
};

export default CustomPlanRequest;
