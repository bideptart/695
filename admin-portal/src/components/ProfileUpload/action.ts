import { apiClient } from "../../services/axios/apiInstance";
import { PROFILE_ROUTES } from "./route";

export const mediaUploadUrl = (data:any) => {
    return apiClient({
      method: PROFILE_ROUTES.MEDIA_UPLOAD_URL.METHOD,
      url: PROFILE_ROUTES.MEDIA_UPLOAD_URL.URL,
      data,
    });
  };