//@ts-nocheck
import { FC, useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";

import { TAB } from "../User/constant";

import { showSuccessToast } from "@/Widgets/Toaster";

import { setOpenDrawer } from "../../services/redux/drawerSlice";

import { resetUser } from "../../services/redux/userSlice";

import { formatDate } from "@/utils";
import { FormSelect, Search, ConfirmationAlert, SideDrawer } from "@/Widgets";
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
import AddOrganisationDrawer from "./addOrganisation";
import AddDomainDrawer from "./addDomainDrawer";
import AddEmailDetailsDrawer from "./addEmailDetailsDrawer";
import AddStripeDetailsDrawer from "./addStripeDetailsDrawer";
import FaxSettingsDrawer from "./FaxSettingsDrawer";
import { OrganisationList, toggleOrganisationStatus } from "./actions";
import { Check, CreditCard, Eye, Printer } from "lucide-react";

const hasStripeDetails = (props: any) =>
    Boolean(
        props?.stripe_publish_key?.toString()?.trim() ||
        props?.stripe_secret_key?.toString()?.trim() ||
        props?.stripe_webhook_secret?.toString()?.trim() ||
        props?.stripe_account_name?.toString()?.trim()
    );

const OrganisationListing: FC = () => {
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

    const { mutateAsync: toggleOrganisationStatusFunc } = useMutation({
        mutationFn: toggleOrganisationStatus,
        onSuccess: () => {
            showSuccessToast("Organisation status changed successfully");
            queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
        },
    });

    useEffect(() => {
        localStorage.removeItem("organisation_uuid");
        window.history.pushState(null, "", window.location.href);
        const handlePopState = () => {
            window.history.pushState(null, "", window.location.href);
        };
        window.addEventListener("popstate", handlePopState);
        return () => window.removeEventListener("popstate", handlePopState);
    }, []);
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
        // mutationFn: dnc_delete,
        onSuccess: (data) => {
            showSuccessToast(data?.data?.message || "Rate Deleted Successfully");
            queryClient.invalidateQueries({ queryKey: ["getDncList"] });
        },
    });

    const optionsAssigned = (props) => {
        const isStripeDetailsAdded = hasStripeDetails(props);
        const options = [
            {
                id: 0,
                name: "View",
                value: "select",
                icon: <Eye className="w-4 h-4 text-green" />,
                cb: (props) => {
                    const constructURL = (subDomain?: string, domain?: string) => {
                        const host = subDomain?.trim() || domain?.trim() || "";
                        if (!host) return "";
                        if (/^https?:\/\//i.test(host)) {
                            return host.replace(/\/+$/, "");
                        }
                        return `https://${host.replace(/\/+$/, "")}`;
                    };
                    localStorage.setItem("organisation_uuid", props?.uuid);
                    localStorage.setItem("organisation_large_logo", props?.large_logo || "");
                    localStorage.setItem("organisation_small_logo", props?.small_logo || "");
                    localStorage.setItem("organisation_api_url", props?.api_url || "");
                    localStorage.setItem("organisation_web_app_url", constructURL(props?.sub_domain, props?.domain));

                    window.location.href = "/dashboard";
                },
            },
            {
                id: 1,
                name: "Edit",
                value: "edit",
                icon: <Icon name="Pen" />,
                cb: (props) => {
                    handleAddDomain(props);
                },
            },
            /* The Stripe form only lived on /upsert-organisation-setting, which
               no menu links to, so a site's payment keys could not be reached
               from here. Same drawer, same save. */
            {
                id: 7,
                name: isStripeDetailsAdded ? "Update Stripe Details" : "Add Stripe Details",
                value: "stripe-details",
                icon: <CreditCard className="size-[19px]" />,
                cb: (props) => {
                    handleOpenStripeDetails(props);
                },
            },
            /* Fax and fax numbers: the organisation's Telnyx key, Fax Application,
               webhook public key and webhook addresses, with a check against Telnyx. */
            {
                id: 8,
                name: "Fax settings (Telnyx)",
                value: "fax-settings",
                icon: <Printer className="size-[18px]" />,
                cb: (props) => {
                    handleOpenFaxSettings(props);
                },
            },
            // {
            //     id: 2,
            //     name: "Delete",
            //     value: "delete",
            //     icon: <Icon name="TrashBin" />,
            //     cb: (props) => {
            //         setShowDeleteConfirmation(props);
            //     },
            // },
            // {
            //     id: 3,
            //     name: "Website",
            //     value: "website",
            //     icon: <Icon name="Website" />,
            //     cb: (props) => {
            //         navigate("/organisations/add", { state: { initialData: props } });
            //     },
            // },
            // {
            //     id: 4,
            //     name: "Email",
            //     value: "email",
            //     icon: <Icon name="Email" />,
            //     cb: (props) => {
            //         handleOpenEmail(props);
            //     },
            // },
            // ...(props?.status == 1
            //     ? [
            //         {
            //             id: 5,
            //             name: "Deactivate",
            //             value: "deactivate",
            //             icon: (
            //                 <Icon name="CloseIcon" className="w-[17px] h-2.5 text-red" />
            //             ),
            //             cb: () => {
            //                 toggleOrganisationStatusFunc({
            //                     uuid: props?.uuid,
            //                     status: 0,
            //                 });
            //             },
            //         },
            //     ]
            //     : []),
            // ...(props?.status == 0
            //     ? [
            //         {
            //             id: 6,
            //             name: "Activate",
            //             value: "activate",
            //             icon: <Check className="w-4 h-4 text-green" />,
            //             cb: () => {
            //                 toggleOrganisationStatusFunc({
            //                     uuid: props?.uuid,
            //                     status: 1,
            //                 });
            //             },
            //         },
            //     ]
            //     : []),
        ].filter(Boolean);

        return options;
    };

    const handleOpenEmail = (props: any) => {

        dispatch(
            setOpenDrawer({
                content: (
                    <AddEmailDetailsDrawer
                        drawerConfig={{
                            title: "Email details",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenStripeDetails = (props: any) => {
        dispatch(
            setOpenDrawer({
                content: (
                    <AddStripeDetailsDrawer
                        drawerConfig={{
                            title: hasStripeDetails(props) ? "Update Stripe Details" : "Add Stripe Details",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenFaxSettings = (props: any) => {
        dispatch(
            setOpenDrawer({
                content: (
                    <FaxSettingsDrawer
                        key={props?.uuid}
                        drawerConfig={{
                            title: "Fax settings (Telnyx)",
                            width: "min(calc(100vw - 1rem), max(36%, 34rem))",
                            closeOnEsc: true,
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleAddDomain = (props: any) => {

        dispatch(
            setOpenDrawer({
                content: (
                    <AddDomainDrawer
                        drawerConfig={{
                            title: props?.uuid ? "Edit Organisation" : "Add Organisation",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }



    const callColumns = [
        {
            header: "Date",
            accessor: "created_at",
            cell: (value: string) => formatDate(value),
        },

        {
            header: "Domain Name",
            accessor: "domain",
            cell: (name, data) => <span className="flex flex-col">{name || "--"}</span>,
        },
        {
            header: "Sub Domain Name",
            accessor: "sub_domain",
            cell: (name, data) => <span className="flex flex-col">{name || "--"}</span>,
        },
        {
            header: "Source",
            accessor: "source_name",
            cell: (source_name, data) => <span className="flex flex-col">{source_name || "--"}</span>,
        },
        {
            header: "Status",
            accessor: "status",
            cell: (status) => (
                <span
                    className={`flex  ${status == "1" ? "text-green" : "text-red"
                        }`}
                >
                    {status == "1" ? "Active" : "Inactive"}
                </span>
            ),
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
                                    {/* <Search
                                        placeholder="Search"
                                        inputClasses="h-full"
                                        onChange={(e) => setSearch(e.target.value)}
                                        extraClasses="h-full"
                                        value={search}
                                    /> */}
                                    <CommonButton
                                        submitText={"Add Organisation"}
                                        btnType="button"
                                        bgColor="bg-white"
                                        border="border-[#009FC9]"
                                        hoverBgColor="hover:bg-[#009FC9]/90"
                                        textColor="text-[#009FC9]"
                                        extraClasses="hover:text-white"
                                        contentClasses="flex-row-reverse"
                                        isIcon={true}
                                        Icon={<Icon name="AddIcon" />}
                                        onClick={() => handleAddDomain({})}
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
                                    <CommonButton
                                        btnType="button"
                                        bgColor="bg-red-100"
                                        border="border-red-500"
                                        hoverBgColor="hover:bg-red-500"
                                        textColor="text-red-600"
                                        extraClasses="hover:text-white"
                                        contentClasses=""
                                        isIcon={false}
                                        submitText="Logout"
                                        onClick={() => setShowDeleteConfirmation(true)}
                                    />
                                </div>
                            </div>

                        </div>
                        <div>
                            <CommonTable
                                {...{
                                    queryKey: "getOrganisationList",
                                    queryFn: OrganisationList,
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
                    navigate("/");
                    dispatch(resetUser());
                    setShowDeleteConfirmation(null);
                }}
                message={`Are you sure you want to Logout?`}
                btnText='Yes'
            />
            <SideDrawer />
        </>
    );
};

export default OrganisationListing;
