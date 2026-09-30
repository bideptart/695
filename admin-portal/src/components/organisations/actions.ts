import { apiClient } from "@/services/axios/apiInstance";
import { ROUTE } from "./routes";

/* Which organisations this admin build is allowed to show.
 *
 * `website_settings` is one shared table for the whole platform - every
 * white-label portal is a row in it, and every admin build reads the same
 * list. An admin that exists to run ONE stack has no business listing, or
 * being able to edit, another operator's portal.
 *
 * Set `VITE_ORG_DOMAIN_ALLOWLIST` to a comma-separated list of domains to
 * narrow it. Left empty (the default, and what every existing build does) the
 * list is unfiltered, so nothing changes for admin builds that are meant to
 * see everything.
 *
 * Filtering here rather than in the API on purpose: the endpoint is shared by
 * every admin build, so a server-side filter would need to know which build
 * is calling, and getting that wrong hides rows from the operator who needs
 * them. This is a per-build display rule, and it is only that - it does not
 * pretend to be a security boundary. Anyone who can reach this admin can
 * still call the API directly; the real restriction is the IP allowlist in
 * front of the site. */
const ORG_DOMAIN_ALLOWLIST = String(import.meta.env.VITE_ORG_DOMAIN_ALLOWLIST ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

const belongsToThisAdmin = (row: any): boolean => {
    const domain = String(row?.domain ?? "").trim().toLowerCase();
    const subDomain = String(row?.sub_domain ?? "").trim().toLowerCase();

    return ORG_DOMAIN_ALLOWLIST.some(
        (allowed) =>
            domain === allowed ||
            subDomain === allowed ||
            /* A subdomain of an allowed domain counts too, so listing
               "mycountrymobile.com" covers unified./ucaas./portal. without
               having to name each one. */
            domain.endsWith(`.${allowed}`) ||
            subDomain.endsWith(`.${allowed}`),
    );
};

/* The response is unwrapped differently depending on the endpoint, so every
   shape that carries a `rows` array is filtered rather than guessing at one.
   The count fields are corrected alongside it - leaving them at the unfiltered
   total makes the pager offer pages that then come back empty. */
const filterOrganisationRows = (response: any) => {
    if (!ORG_DOMAIN_ALLOWLIST.length) return response;

    const holders = [
        response?.data?.result,
        response?.data?.data?.result,
        response?.result,
    ];

    for (const holder of holders) {
        if (!holder || !Array.isArray(holder.rows)) continue;
        holder.rows = holder.rows.filter(belongsToThisAdmin);
        for (const key of ["count", "totalRecords", "totalCount", "total"]) {
            if (typeof holder[key] === "number") holder[key] = holder.rows.length;
        }
        if (typeof holder.totalPages === "number") holder.totalPages = 1;
    }

    return response;
};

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
    }).then(filterOrganisationRows);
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

