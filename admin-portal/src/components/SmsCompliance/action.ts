//@ts-nocheck
import { apiClient } from "../../services/axios/apiInstance";
import { ROUTE } from "./route";

export const listDltEntities = (data) =>
  apiClient({ method: ROUTE.ENTITIES.LIST.METHOD, url: ROUTE.ENTITIES.LIST.URL, data });

export const approveDltEntity = (id) =>
  apiClient({
    method: ROUTE.ENTITIES.APPROVE.METHOD,
    url: `${ROUTE.ENTITIES.APPROVE.URL}/${id}/approve`,
    data: {},
  });

export const rejectDltEntity = ({ id, rejection_reason }) =>
  apiClient({
    method: ROUTE.ENTITIES.REJECT.METHOD,
    url: `${ROUTE.ENTITIES.REJECT.URL}/${id}/reject`,
    data: { rejection_reason },
  });

/** Fetch a DLT proof document as a Blob (auth via apiClient). */
export const fetchDltDocument = async (entityId, documentId, disposition = "inline") => {
  // apiClient response interceptor returns response.data already.
  const data = await apiClient({
    method: ROUTE.ENTITIES.DOCUMENT.METHOD,
    url: `${ROUTE.ENTITIES.DOCUMENT.URL}/${entityId}/documents/${documentId}`,
    params: { disposition },
    responseType: "blob",
  });
  return data instanceof Blob ? data : new Blob([data]);
};

export const openDltDocument = async (entityId, documentId, disposition = "inline") => {
  const blob = await fetchDltDocument(entityId, documentId, disposition);
  const url = window.URL.createObjectURL(blob);
  if (disposition === "attachment") {
    const a = document.createElement("a");
    a.href = url;
    a.download = `dlt-document-${documentId}`;
    a.click();
    window.URL.revokeObjectURL(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
  // Revoke later so the tab can finish loading.
  setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
};

export const listSmsSenders = (data) =>
  apiClient({ method: ROUTE.SENDERS.LIST.METHOD, url: ROUTE.SENDERS.LIST.URL, data });

export const approveSmsSender = (id) =>
  apiClient({
    method: ROUTE.SENDERS.APPROVE.METHOD,
    url: `${ROUTE.SENDERS.APPROVE.URL}/${id}/approve`,
    data: {},
  });

export const rejectSmsSender = ({ id, rejection_reason }) =>
  apiClient({
    method: ROUTE.SENDERS.REJECT.METHOD,
    url: `${ROUTE.SENDERS.REJECT.URL}/${id}/reject`,
    data: { rejection_reason },
  });

export const listSmsTemplates = (data) =>
  apiClient({ method: ROUTE.TEMPLATES.LIST.METHOD, url: ROUTE.TEMPLATES.LIST.URL, data });

export const approveSmsTemplate = (id) =>
  apiClient({
    method: ROUTE.TEMPLATES.APPROVE.METHOD,
    url: `${ROUTE.TEMPLATES.APPROVE.URL}/${id}/approve`,
    data: {},
  });

export const rejectSmsTemplate = ({ id, rejection_reason }) =>
  apiClient({
    method: ROUTE.TEMPLATES.REJECT.METHOD,
    url: `${ROUTE.TEMPLATES.REJECT.URL}/${id}/reject`,
    data: { rejection_reason },
  });
