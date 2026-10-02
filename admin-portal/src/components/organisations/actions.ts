import { apiClient } from "@/services/axios/apiInstance";
import { ROUTE } from "./routes";

export const AddOrganisation = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_ORGANISATION.METHOD,
        url: ROUTE.ADD_ORGANISATION.URL,
        data,
    });
};


export const UpdateOrganisation = ({ data, id }: { data: any, id: string }) => {
    return apiClient({
        method: ROUTE.UPDATE_ORGANISATION.METHOD,
        url: ROUTE.UPDATE_ORGANISATION.URL + `/${id}`,
        data,
    });
};


export const UpdateEmailDetails = ({ data, id }: { data: any, id: string }) => {
    return apiClient({
        method: ROUTE.UPDATE_EMAIL_DETAILS.METHOD,
        url: ROUTE.UPDATE_EMAIL_DETAILS.URL + `/${id}`,
        data,
        headers: {
            "Content-Type": "multipart/form-data",
        },
    });
};

export const AddStripeDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_STRIPE_DETAILS.METHOD,
        url: ROUTE.ADD_STRIPE_DETAILS.URL,
        data,
    });
};

export const AddAiDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_AI_DETAILS.METHOD,
        url: ROUTE.ADD_AI_DETAILS.URL,
        data,
    });
};

export const AddOmniDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_OMNI_DETAILS.METHOD,
        url: ROUTE.ADD_OMNI_DETAILS.URL,
        data,
    });
};

export const AddGoogleDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_GOOGLE_DETAILS.METHOD,
        url: ROUTE.ADD_GOOGLE_DETAILS.URL,
        data,
    });
};

export const AddAzureDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_AZURE_DETAILS.METHOD,
        url: ROUTE.ADD_AZURE_DETAILS.URL,
        data,
    });
};

export const AddTelnyxDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_TELNYX_DETAILS.METHOD,
        url: ROUTE.ADD_TELNYX_DETAILS.URL,
        data,
    });
};

export const AddHubspotDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_HUBSPOT_DETAILS.METHOD,
        url: ROUTE.ADD_HUBSPOT_DETAILS.URL,
        data,
    });
};

export const AddZohoDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_ZOHO_DETAILS.METHOD,
        url: ROUTE.ADD_ZOHO_DETAILS.URL,
        data,
    });
};

export const AddMondayDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_MONDAY_DETAILS.METHOD,
        url: ROUTE.ADD_MONDAY_DETAILS.URL,
        data,
    });
};

export const AddPipedriveDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_PIPEDRIVE_DETAILS.METHOD,
        url: ROUTE.ADD_PIPEDRIVE_DETAILS.URL,
        data,
    });
};

export const AddZendeskDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_ZENDESK_DETAILS.METHOD,
        url: ROUTE.ADD_ZENDESK_DETAILS.URL,
        data,
    });
};

export const AddSalesforceDetails = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_SALESFORCE_DETAILS.METHOD,
        url: ROUTE.ADD_SALESFORCE_DETAILS.URL,
        data,
    });
};


export const UpdateWebsiteDetails = ({ data, id }: { data: FormData; id: string }) => {
    return apiClient({
        method: ROUTE.UPDATE_WEBSITE_DETAILS.METHOD,
        url: ROUTE.UPDATE_WEBSITE_DETAILS.URL + `/${id}`,
        data,
        headers: {
            "Content-Type": "multipart/form-data",
        },
    });
};

export const OrganisationList = (data: any) => {
    return apiClient({
        method: ROUTE.ORGANISATION_LIST.METHOD,
        url: ROUTE.ORGANISATION_LIST.URL,
        data,
    });
};

export const mediaUploadUrl = (data: any) => {
    return apiClient({
        method: ROUTE.MEDIA_UPLOAD_URL.METHOD,
        url: ROUTE.MEDIA_UPLOAD_URL.URL,
        data,
    });
};

export const toggleOrganisationStatus = (data: any) => {
    return apiClient({
        method: ROUTE.TOGGLE_STATUS.METHOD,
        url: ROUTE.TOGGLE_STATUS.URL,
        data,
    });
};

