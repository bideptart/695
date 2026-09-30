import { apiClient } from "../../services/axios/apiInstance";
import { USER_ROUTE } from "./route";

export const getUserList = (data:any) => {
    return apiClient({
      method: USER_ROUTE.METHOD,
      url: USER_ROUTE.URL,
      data,
    });
  };