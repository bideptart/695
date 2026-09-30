//@ts-nocheck

import axios from "axios";
import conf from "../../conf";
import { RootState, store } from "../redux/store";
import { showErrorToast } from "../../Widgets/Toaster";

export const apiClient = axios.create({
  baseURL: `${conf.VITE_API_BASE_URL}/api/`,
  headers: {
    Accept: "application/json",
    "Content-Type": "application/json; charset=utf-8",
  },
});

export const apiClientDup = axios.create({
  baseURL: `${conf.VITE_API_BASE_URL_DUP}/api/`,
  headers: {
    Accept: "application/json",
    "Content-Type": "application/json; charset=utf-8",
  },
});

apiClient.interceptors.request.use(
  (config: any) => {
    const state = store.getState() as RootState;

    const token = state.user?.user?.token || state.user?.user?.result?.token;
    if (token) {
      config.headers["Authorization"] = `Bearer ${token}`;
    }

    const orgUuid = localStorage.getItem("organisation_uuid");
    if (orgUuid) {
      config.headers["X-ORG-ID"] = orgUuid;
    }

    return config;
  },
  (error: any) => Promise.reject(error)
);

apiClientDup.interceptors.request.use(
  (config: any) => {
    const state = store.getState() as RootState;
    const access_token = state.user?.user?.token || state.user?.user?.result?.token;

    if (access_token) {
      config.headers["Authorization"] = `Bearer ${access_token}`;
    }

    const orgUuid = localStorage.getItem("organisation_uuid");
    if (orgUuid) {
      config.headers["X-ORG-ID"] = orgUuid;
    }

    return config;
  },
  (error: any) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response: any) => {
    return response?.data;
  },
  (error: any) => {
    const errorText =
      error?.response?.data?.data?.message ||
      error?.response?.data?.message ||
      "Something went wrong";
    showErrorToast(errorText);
    switch (error?.response?.status) {
      case 401:
        localStorage.clear();
        sessionStorage.clear();
        window.location.reload();
        break;
      case 404:
        // window.location = "/org-not-found"
        break;
      default:
        break;
    }
    return Promise.reject(error);
  }
);
apiClientDup.interceptors.response.use(
  (response: any) => {
    const fullResponse = response?.data;

    const resp = fullResponse?.data;
    let result = {};

    if (resp?.data && Array.isArray(resp?.data)) {
      result = resp;
    } else if (resp?.rows) {
      result["data"] = resp?.rows;
      result["limit"] = resp?.limit;
      result["page"] = resp?.currentPage;
      result["total"] = resp?.totalItems;
      result["totalPages"] = resp?.totalPages;
    } else {
      result = resp;
    }

    return {
      ...result,
      ...(fullResponse?.message && { message: fullResponse.message }),
      // ...(fullResponse?.success !== undefined && { success: fullResponse.success }), // use if needed
    };
  },
  (error: any) => {
    const errorText =
      error?.response?.data?.data?.message ||
      error?.response?.data?.message ||
      "Something went wrong";
    showErrorToast(errorText);
    switch (error?.response?.status) {
      case 401:
        localStorage.clear();
        sessionStorage.clear();
        window.location.reload();
        break;
      case 404:
        // window.location = "/org-not-found"
        break;
      default:
        break;
    }
    return Promise.reject(error);
  }
);
