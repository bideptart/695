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
import { FormSelect, Search, ConfirmationAlert } from "@/Widgets";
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
import { deleteRate, ratesList } from "../Rates/action";
import AddDncDrawer from "./addDnc";
import { dnc_delete, dnc_listing } from "./actions";
import AddSingleDncDrawer from "./addSingleDnc";


const DncPage: FC = () => {
    const queryClient = useQueryClient();
    const tableRef = useRef(null);
    const filterRef = useRef(null);
    const dispatch = useDispatch();
    const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);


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
    //console.log(filters,'filters');

    const handleFilterChange = (data) => {
        setFilters(transFilterObject(data));
    };

    const handleRefetchTableData = () => {
        if (tableRef?.current) {
            tableRef?.current?.refetchTable();
        }
    };

    const tabArray = [
        {
            id: 1,
            name: TAB.CALL,
            cb: (tab: string) => {
                setSelectedTab(tab);
                setIsFiltered(false);
                setFilters([]);
            },
            error: "",
        },
        // {
        //   id: 2,
        //   name: TAB.DID,
        //   cb: (tab: string) => {
        //     setSelectedTab(tab);
        //     setIsFiltered(false);
        //     setFilters([]);
        //   },
        //   error: "",
        // },
    ];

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
    const { mutate: mutateDeleteRate } = useMutation({
        mutationFn: dnc_delete,
        onSuccess: (data) => {
            showSuccessToast(data?.data?.message || "Rate Deleted Successfully");
            queryClient.invalidateQueries({ queryKey: ["getDncList"] });
        },
    });

    const optionsAssigned = (props) => {
        const options = [

            {
                id: 1,
                name: "Delete",
                value: "delete",
                icon: <Icon name="TrashBin" />,
                cb: (props) => {
                    setShowDeleteConfirmation(props);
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
            accessor: "createdAt",
            cell: (value: string) => formatDate(value),
        },
        {
            header: "User name",
            accessor: "name",
            cell: (name, data) => <span className="flex flex-col">{name || "--"}</span>,
        },
        {
            header: "Phone Number",
            accessor: "phone",
            cell: (value: string) => <span>{value || "--"}</span>,
        },
        {
            header: "Email",
            accessor: "email",
            cell: (value: string) => <span>{value || "--"}</span>,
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

    const handleUploadDnc = () => {

        dispatch(
            setOpenDrawer({
                content: (
                    <AddDncDrawer
                        drawerConfig={{
                            title: "Upload DNC ",
                            width: "30%",
                        }}
                    />
                ),
                header: true,
            })
        );
    }

    const handleAddDnc = () => {

        dispatch(
            setOpenDrawer({
                content: (
                    <AddSingleDncDrawer
                        drawerConfig={{
                            title: "Add DNC ",
                            width: "30%",
                        }}
                    />
                ),
                header: true,
            })
        );
    }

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
                                        submitText={"Upload DNC"}
                                        btnType="button"
                                        bgColor="bg-white"
                                        border="border-[#009FC9]"
                                        hoverBgColor="hover:bg-[#009FC9]/90"
                                        textColor="text-[#009FC9]"
                                        extraClasses="hover:text-white"
                                        contentClasses="flex-row-reverse"
                                        isIcon={true}
                                        Icon={<Icon name="AddIcon" />}
                                        onClick={handleUploadDnc}
                                    />
                                    <CommonButton
                                        submitText={"Add DNC"}
                                        btnType="button"
                                        bgColor="bg-white"
                                        border="border-[#009FC9]"
                                        hoverBgColor="hover:bg-[#009FC9]/90"
                                        textColor="text-[#009FC9]"
                                        extraClasses="hover:text-white"
                                        contentClasses="flex-row-reverse"
                                        isIcon={true}
                                        Icon={<Icon name="AddIcon" />}
                                        onClick={handleAddDnc}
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
                                    queryKey: "getDncList",
                                    queryFn: dnc_listing,
                                    columns: callColumns,
                                    search: search,

                                }}
                                ref={tableRef}
                            />
                        </div>
                    </div>
                </div>
            </section>

            <ConfirmationAlert
                show={!!showDeleteConfirmation}
                onClose={() => setShowDeleteConfirmation(null)}
                onConfirm={() => {
                    mutateDeleteRate({ dncId: showDeleteConfirmation?._id });
                    setShowDeleteConfirmation(null);
                }}
                message={`Are you sure want to delete this DNC ?`}
            />
        </>
    );
};

export default DncPage;
