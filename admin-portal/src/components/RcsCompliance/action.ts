//@ts-nocheck
import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const listRcsSenders = (data) =>
  apiClient({ method: ROUTE.SENDERS.LIST.METHOD, url: ROUTE.SENDERS.LIST.URL, data });

export const approveRcsSender = (id) =>
  apiClient({
    method: ROUTE.SENDERS.APPROVE.METHOD,
    url: `${ROUTE.SENDERS.APPROVE.URL}/${id}/approve`,
    data: {},
  });

export const rejectRcsSender = ({ id, rejection_reason }) =>
  apiClient({
    method: ROUTE.SENDERS.REJECT.METHOD,
    url: `${ROUTE.SENDERS.REJECT.URL}/${id}/reject`,
    data: { rejection_reason },
  });
