import { apiClient, apiClientDup } from "../../services/axios/apiInstance";
import { LOGIN_ROUTE } from "./route";
import { ILoginFormValueType } from "./type";

export const login = (data: ILoginFormValueType) => {
  return apiClient({
    method: LOGIN_ROUTE.METHOD,
    url: LOGIN_ROUTE.URL,
    data,
  });
};
