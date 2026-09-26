import { apiClient } from "@/services/axios/apiInstance";
import { MEMBERS_ROUTE } from "./route";

export const getAllDID = (data: any) => {
  return apiClient({
    method: MEMBERS_ROUTE.GET_ALL_DID.METHOD,
    url: MEMBERS_ROUTE.GET_ALL_DID.URL,
    data,
  });
};

export const addMember = ({data,company_id}:{data:any,company_id:string}) => {
  
  return apiClient({
    method: MEMBERS_ROUTE.ADD_MEMBER.METHOD,
    url: MEMBERS_ROUTE.ADD_MEMBER.URL+"/" +company_id,
    data,
  });
};

export const rolesList = (data: any) => {
  return apiClient({
    method: MEMBERS_ROUTE.ROLES_LIST.METHOD,
    url: MEMBERS_ROUTE.ROLES_LIST.URL,
    data,
  });
};

export const siteList = () => {
  return apiClient({
    method: MEMBERS_ROUTE.SITE_LIST.METHOD,
    url: MEMBERS_ROUTE.SITE_LIST.URL,
  });
};
