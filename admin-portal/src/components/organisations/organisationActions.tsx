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
import AddAiDetailsDrawer from "./addAiDetailsDrawer";
import AddGoogleDetailsDrawer from "./addGoogleDetailsDrawer";
import AddAzureDetailsDrawer from "./addAzureDetailsDrawer";
import AddMetaAiDetailsDrawer from "./addMetaAiDetailsDrawer";
import AddTelnyxDetailsDrawer from "./addTelnyxDetailsDrawer";
import AddHubspotDetailsDrawer from "./addHubspotDetailsDrawer";
import AddZohoDetailsDrawer from "./addZohoDetailsDrawer";
import AddMondayDetailsDrawer from "./addMondayDetailsDrawer";
import AddClientCredentialsDetailsDrawer from "./addClientCredentialsDetailsDrawer";
import {
    AddPipedriveDetails,
    AddSalesforceDetails,
    AddZendeskDetails,
    OrganisationList,
    toggleOrganisationStatus,
} from "./actions";
import { Bot, BriefcaseBusiness, CalendarDays, Check, Chrome, Cloud, CloudLightning, CreditCard, Eye, Headphones, Key, PhoneCall, WandSparkles, Waypoints } from "lucide-react";


const OrganisationListingActions: FC = () => {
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

    const hasAiDetails = (props) => {
        const details = props?.ai_details || {};
        return Boolean(
            details?.llm_provider ||
            details?.chat_model ||
            details?.stt_provider ||
            details?.stt_model ||
            details?.tts_provider ||
            details?.tts_model ||
            details?.llm_azure_key ||
            details?.llm_azure_endpoint ||
            details?.llm_gemini_key ||
            details?.stt_azure_key ||
            details?.stt_azure_region ||
            details?.stt_google_credentials ||
            details?.stt_deepgram_key ||
            details?.tts_azure_key ||
            details?.tts_azure_region ||
            details?.tts_google_credentials ||
            details?.embedding_model
        );
    };


    const optionsAssigned = (props) => {
        const isStripeDetailsAdded = Boolean(
            props?.stripe_publish_key?.toString()?.trim() ||
            props?.stripe_secret_key?.toString()?.trim() ||
            props?.stripe_webhook_secret?.toString()?.trim() ||
            props?.stripe_account_name?.toString()?.trim()
        );
        const isAiDetailsAdded = hasAiDetails(props);
        const isGoogleDetailsAdded = Boolean(
            props?.google_details?.web?.client_id ||
            props?.google_details?.web?.project_id ||
            props?.google_details?.web?.auth_uri ||
            props?.google_details?.web?.token_uri ||
            props?.google_details?.web?.auth_provider_x509_cert_url ||
            props?.google_details?.web?.client_secret ||
            props?.google_details?.web?.redirect_uris?.length ||
            props?.google_details?.web?.javascript_origins?.length
        );
        const isAzureDetailsAdded = Boolean(
            props?.azure_details?.clientId ||
            props?.azure_details?.client_id ||
            props?.azure_details?.authority ||
            props?.azure_details?.clientSecret ||
            props?.azure_details?.client_secret
        );
        const isMetaAiDetailsAdded = Boolean(
            props?.omni_details?.meta_app_id ||
            props?.omni_details?.meta_app_secret ||
            props?.omni_details?.meta_graph_url ||
            props?.omni_details?.webhook_verify_token ||
            props?.omni_details?.system_token ||
            props?.omni_details?.meta_oauth_version ||
            props?.omni_details?.meta_business_id ||
            props?.omni_details?.meta_config_id_whatsapp ||
            props?.omni_details?.meta_config_id_instagram ||
            props?.omni_details?.meta_config_id_messenger
        );
        const isTelnyxDetailsAdded = Boolean(
            props?.telnyx_details?.clientSecret ||
            props?.telnyx_details?.telnyx_api_key ||
            props?.telnyx_details?.telnyx_fax_connection_id
        );
        const isHubspotDetailsAdded = Boolean(
            props?.hubspot_details?.app_id ||
            props?.hubspot_details?.client_id ||
            props?.hubspot_details?.client_secret ||
            props?.hubspot_details?.developer_api_key
        );
        const isZohoDetailsAdded = Boolean(
            props?.zoho_details?.client_id ||
            props?.zoho_details?.client_secret
        );
        const isMondayDetailsAdded = Boolean(
            props?.monday_details?.client_id ||
            props?.monday_details?.client_secret ||
            props?.monday_details?.signing_secret ||
            props?.monday_details?.app_id ||
            props?.monday_details?.app_slug
        );
        const isPipedriveDetailsAdded = Boolean(
            props?.pipedrive_details?.client_id ||
            props?.pipedrive_details?.client_secret
        );
        const isZendeskDetailsAdded = Boolean(
            props?.zenddesk_details?.client_id ||
            props?.zenddesk_details?.client_secret
        );
        const isSalesforceDetailsAdded = Boolean(
            props?.salesforce_details?.client_id ||
            props?.salesforce_details?.client_secret
        );

        const options = [
            // {
            //     id: 0,
            //     name: "View",
            //     value: "select",
            //     icon: <Eye className="w-4 h-4 text-green" />,
            //     cb: (props) => {
            //         localStorage.setItem("organisation_uuid", props?.uuid);
            //         window.location.href = "/dashboard";
            //     },
            // },
            {
                id: 1,
                name: "Edit",
                value: "edit",
                icon: <Icon name="Pen" />,
                cb: (props) => {
                    handleAddDomain(props);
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
            {
                id: 3,
                name: "Website",
                value: "website",
                icon: <Icon name="Website" />,
                cb: (props) => {
                    navigate("/upsert-organisation-setting/add", { state: { initialData: props } });
                },
            },
            {
                id: 4,
                name: "Email",
                value: "email",
                icon: <Icon name="Email" />,
                cb: (props) => {
                    handleOpenEmail(props);
                },
            },
            {
                id: 7,
                name: isStripeDetailsAdded ? "Update Stripe Details" : "Add Stripe Details",
                value: "stripe-details",
                icon: <CreditCard className="size-[19px]" />,
                cb: (props) => {
                    handleOpenStripeDetails(props);
                },
            },
            {
                id: 8,
                name: isAiDetailsAdded ? "Update AI Tool" : "Add AI Tool",
                value: "add-ai-tool",
                icon: <WandSparkles className="size-[19px]" />,
                cb: (props) => {
                    handleOpenAiDetails(props);
                },
            },
            {
                id: 9,
                name: isGoogleDetailsAdded ? "Update Google Details" : "Add Google Details",
                value: "add-google-details",
                icon: <Chrome className="size-[19px]" />,
                cb: (props) => {
                    handleOpenGoogleDetails(props);
                },
            },
            {
                id: 10,
                name: isAzureDetailsAdded ? "Update Azure Details" : "Add Azure Details",
                value: "add-azure-details",
                icon: <Key className="size-[19px]" />,
                cb: (props) => {
                    handleOpenAzureDetails(props);
                },
            },
            {
                id: 11,
                name: isMetaAiDetailsAdded ? "Update Omni Channel Details" : "Add Omni Channel Details",
                value: "add-meta-ai-details",
                icon: <Bot className="size-[19px]" />,
                cb: (props) => {
                    handleOpenMetaAiDetails(props);
                },
            },
            {
                id: 12,
                name: isTelnyxDetailsAdded ? "Update Telnyx Details" : "Add Telnyx Details",
                value: "add-telnyx-details",
                icon: <PhoneCall className="size-[19px]" />,
                cb: (props) => {
                    handleOpenTelnyxDetails(props);
                },
            },
            {
                id: 13,
                name: isHubspotDetailsAdded ? "Update HubSpot Details" : "Add HubSpot Details",
                value: "add-hubspot-details",
                icon: <Waypoints className="size-[19px]" />,
                cb: (props) => {
                    handleOpenHubspotDetails(props);
                },
            },
            {
                id: 14,
                name: isZohoDetailsAdded ? "Update Zoho Details" : "Add Zoho Details",
                value: "add-zoho-details",
                icon: <Cloud className="size-[19px]" />,
                cb: (props) => {
                    handleOpenZohoDetails(props);
                },
            },
            {
                id: 15,
                name: isMondayDetailsAdded ? "Update Monday Details" : "Add Monday Details",
                value: "add-monday-details",
                icon: <CalendarDays className="size-[19px]" />,
                cb: (props) => {
                    handleOpenMondayDetails(props);
                },
            },
            {
                id: 16,
                name: isPipedriveDetailsAdded
                    ? "Update Pipedrive Details"
                    : "Add Pipedrive Details",
                value: "add-pipedrive-details",
                icon: <BriefcaseBusiness className="size-[19px]" />,
                cb: (props) => {
                    handleOpenClientCredentialsDetails(props, {
                        providerName: "Pipedrive",
                        detailsKey: "pipedrive_details",
                        mutationFn: AddPipedriveDetails,
                        mutationKey: "addPipedriveDetails",
                    });
                },
            },
            {
                id: 17,
                name: isZendeskDetailsAdded
                    ? "Update Zendesk Details"
                    : "Add Zendesk Details",
                value: "add-zendesk-details",
                icon: <Headphones className="size-[19px]" />,
                cb: (props) => {
                    handleOpenClientCredentialsDetails(props, {
                        providerName: "Zendesk",
                        detailsKey: "zenddesk_details",
                        mutationFn: AddZendeskDetails,
                        mutationKey: "addZendeskDetails",
                    });
                },
            },
            {
                id: 18,
                name: isSalesforceDetailsAdded
                    ? "Update Salesforce Details"
                    : "Add Salesforce Details",
                value: "add-salesforce-details",
                icon: <CloudLightning className="size-[19px]" />,
                cb: (props) => {
                    handleOpenClientCredentialsDetails(props, {
                        providerName: "Salesforce",
                        detailsKey: "salesforce_details",
                        mutationFn: AddSalesforceDetails,
                        mutationKey: "addSalesforceDetails",
                    });
                },
            },
            ...(props?.status == 1
                ? [
                    {
                        id: 5,
                        name: "Deactivate",
                        value: "deactivate",
                        icon: (
                            <Icon name="CloseIcon" className="w-[17px] h-2.5 text-red" />
                        ),
                        cb: () => {
                            toggleOrganisationStatusFunc({
                                uuid: props?.uuid,
                                status: 0,
                            });
                        },
                    },
                ]
                : []),
            ...(props?.status == 0
                ? [
                    {
                        id: 6,
                        name: "Activate",
                        value: "activate",
                        icon: <Check className="w-4 h-4 text-green" />,
                        cb: () => {
                            toggleOrganisationStatusFunc({
                                uuid: props?.uuid,
                                status: 1,
                            });
                        },
                    },
                ]
                : []),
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

    const handleOpenStripeDetails = (props: any) => {
        dispatch(
            setOpenDrawer({
                content: (
                    <AddStripeDetailsDrawer
                        drawerConfig={{
                            title: props?.uuid
                                ? props?.stripe_publish_key ||
                                    props?.stripe_secret_key ||
                                    props?.stripe_webhook_secret ||
                                    props?.stripe_account_name
                                    ? "Update Stripe Details"
                                    : "Add Stripe Details"
                                : "Add Stripe Details",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenAiDetails = (props: any) => {
        const isAiAdded = hasAiDetails(props);
        dispatch(
            setOpenDrawer({
                content: (
                    <AddAiDetailsDrawer
                        drawerConfig={{
                            title:
                                props?.uuid && isAiAdded
                                    ? "Update AI Tool"
                                    : "Add AI Tool",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenGoogleDetails = (props: any) => {
        const isGoogleAdded = Boolean(
            props?.google_details?.web?.client_id ||
            props?.google_details?.web?.project_id ||
            props?.google_details?.web?.auth_uri ||
            props?.google_details?.web?.token_uri ||
            props?.google_details?.web?.auth_provider_x509_cert_url ||
            props?.google_details?.web?.client_secret ||
            props?.google_details?.web?.redirect_uris?.length ||
            props?.google_details?.web?.javascript_origins?.length
        );
        dispatch(
            setOpenDrawer({
                content: (
                    <AddGoogleDetailsDrawer
                        drawerConfig={{
                            title:
                                props?.uuid && isGoogleAdded
                                    ? "Update Google Details"
                                    : "Add Google Details",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenAzureDetails = (props: any) => {
        const isAzureAdded = Boolean(
            props?.azure_details?.clientId ||
            props?.azure_details?.client_id ||
            props?.azure_details?.authority ||
            props?.azure_details?.clientSecret ||
            props?.azure_details?.client_secret
        );
        dispatch(
            setOpenDrawer({
                content: (
                    <AddAzureDetailsDrawer
                        drawerConfig={{
                            title:
                                props?.uuid && isAzureAdded
                                    ? "Update Azure Details"
                                    : "Add Azure Details",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenMetaAiDetails = (props: any) => {
        const isMetaAiAdded = Boolean(
            props?.omni_details?.meta_app_id ||
            props?.omni_details?.meta_app_secret ||
            props?.omni_details?.meta_graph_url ||
            props?.omni_details?.webhook_verify_token ||
            props?.omni_details?.system_token ||
            props?.omni_details?.meta_oauth_version ||
            props?.omni_details?.meta_business_id ||
            props?.omni_details?.meta_config_id_whatsapp ||
            props?.omni_details?.meta_config_id_instagram ||
            props?.omni_details?.meta_config_id_messenger
        );
        dispatch(
            setOpenDrawer({
                content: (
                    <AddMetaAiDetailsDrawer
                        drawerConfig={{
                            title:
                                props?.uuid && isMetaAiAdded
                                    ? "Update Omni Channel Details"
                                    : "Add Omni Channel Details",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenTelnyxDetails = (props: any) => {
        const isTelnyxAdded = Boolean(
            props?.telnyx_details?.clientSecret ||
            props?.telnyx_details?.telnyx_api_key ||
            props?.telnyx_details?.telnyx_fax_connection_id
        );
        dispatch(
            setOpenDrawer({
                content: (
                    <AddTelnyxDetailsDrawer
                        drawerConfig={{
                            title:
                                props?.uuid && isTelnyxAdded
                                    ? "Update Telnyx Details"
                                    : "Add Telnyx Details",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenHubspotDetails = (props: any) => {
        const isHubspotAdded = Boolean(
            props?.hubspot_details?.app_id ||
            props?.hubspot_details?.client_id ||
            props?.hubspot_details?.client_secret ||
            props?.hubspot_details?.developer_api_key
        );
        dispatch(
            setOpenDrawer({
                content: (
                    <AddHubspotDetailsDrawer
                        drawerConfig={{
                            title:
                                props?.uuid && isHubspotAdded
                                    ? "Update HubSpot Details"
                                    : "Add HubSpot Details",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenZohoDetails = (props: any) => {
        const isZohoAdded = Boolean(
            props?.zoho_details?.client_id ||
            props?.zoho_details?.client_secret
        );
        dispatch(
            setOpenDrawer({
                content: (
                    <AddZohoDetailsDrawer
                        drawerConfig={{
                            title:
                                props?.uuid && isZohoAdded
                                    ? "Update Zoho Details"
                                    : "Add Zoho Details",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenMondayDetails = (props: any) => {
        const isMondayAdded = Boolean(
            props?.monday_details?.client_id ||
            props?.monday_details?.client_secret ||
            props?.monday_details?.signing_secret ||
            props?.monday_details?.app_id ||
            props?.monday_details?.app_slug
        );
        dispatch(
            setOpenDrawer({
                content: (
                    <AddMondayDetailsDrawer
                        drawerConfig={{
                            title:
                                props?.uuid && isMondayAdded
                                    ? "Update Monday Details"
                                    : "Add Monday Details",
                            width: "30%",
                        }}
                        initialData={props}
                    />
                ),
                header: true,
            })
        );
    }

    const handleOpenClientCredentialsDetails = (
        props: any,
        { providerName, detailsKey, mutationFn, mutationKey }: any
    ) => {
        const hasDetails = Boolean(
            props?.[detailsKey]?.client_id ||
            props?.[detailsKey]?.client_secret
        );
        dispatch(
            setOpenDrawer({
                content: (
                    <AddClientCredentialsDetailsDrawer
                        drawerConfig={{
                            title:
                                props?.uuid && hasDetails
                                    ? `Update ${providerName} Details`
                                    : `Add ${providerName} Details`,
                            width: "30%",
                        }}
                        providerName={providerName}
                        detailsKey={detailsKey}
                        mutationFn={mutationFn}
                        mutationKey={mutationKey}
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
            header: "Stripe Publish Key",
            accessor: "stripe_publish_key",
            cell: (stripe_publish_key, data) => {
                const key = stripe_publish_key;

                return (
                    <span className="flex flex-col">
                        {typeof key === "string" && key.length >= 4
                            ? key
                            : "--"}
                    </span>
                );
            },
        },
        {
            header: "AI Key",
            accessor: "ai_details",
            cell: (ai_details) => {
                const key =
                    ai_details?.llm_azure_key ||
                    ai_details?.llm_gemini_key ||
                    ai_details?.stt_azure_key ||
                    ai_details?.stt_google_credentials ||
                    ai_details?.stt_deepgram_key ||
                    ai_details?.tts_azure_key ||
                    ai_details?.tts_google_credentials;

                return (
                    <span className="flex flex-col">
                        {typeof key === "string" && key.length > 0
                            ? key
                            : "--"}
                    </span>
                );
            },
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


            <SideDrawer />
        </>
    );
};

export default OrganisationListingActions;
