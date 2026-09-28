
import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./routes";


export const insertDNC = (data: any) => {
    return apiClient({
        method: ROUTE.DNC_LIST.METHOD,
        url: ROUTE.DNC_LIST.URL,
        data,
        headers: {
            "Content-Type": "multipart/form-data",
        },
    });
};

export const dnc_listing = (data: any) => {
    return apiClient({
        method: ROUTE.DNC_LISTING.METHOD,
        url: ROUTE.DNC_LISTING.URL,
        data,

    });
};

export const dnc_delete = (data: any) => {
    return apiClient({
        method: ROUTE.DNC_DELETE.METHOD,
        url: ROUTE.DNC_DELETE.URL,
        data,

    });
};

export const add_dnc = (data: any) => {
    return apiClient({
        method: ROUTE.ADD_SINGLE_DNC.METHOD,
        url: ROUTE.ADD_SINGLE_DNC.URL,
        data,

    });
};