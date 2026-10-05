//@ts-nocheck
import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

/** Current master OTP settings. Never includes the code itself. */
export const getMasterOtp = () =>
  apiClient({ method: ROUTE.GET.METHOD, url: ROUTE.GET.URL });

/** Save. `otp` is optional: leave it out to keep the current code. */
export const saveMasterOtp = (data) =>
  apiClient({ method: ROUTE.SAVE.METHOD, url: ROUTE.SAVE.URL, data });

/** Admin portal IP allowlist. */
export const getPortalAccess = () =>
  apiClient({ method: ROUTE.ACCESS_GET.METHOD, url: ROUTE.ACCESS_GET.URL });

/** Save the allowlist. Must include the caller's own address. */
export const savePortalAccess = (data) =>
  apiClient({
    method: ROUTE.ACCESS_SAVE.METHOD,
    url: ROUTE.ACCESS_SAVE.URL,
    data,
  });
