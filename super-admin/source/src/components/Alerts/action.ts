import { apiClient } from "@/services/axios/apiInstance";
import { ALERT_ROUTES } from "./route";
import type {
  AlertRecord,
  AlertRuleUpdate,
  AlertSummaryItem,
  NormalizedAlertsResponse,
} from "./types";
import {
  asArray,
  getApiMessage,
  getApiResult,
  isRecord,
  toNonNegativeInteger,
  toPositiveInteger,
} from "./utils";

interface TableFilter {
  key?: string;
  value?: unknown;
}

interface AlertsTablePayload extends Record<string, unknown> {
  page?: number;
  limit?: number;
  filter?: TableFilter[];
}

const allowedFilterKeys = new Set([
  "severity",
  "alert_group",
  "status",
  "company_uuid",
  "user_uuid",
  "date_from",
  "date_to",
]);

const ensureSuccessfulResponse = (response: unknown): unknown => {
  if (isRecord(response) && response.success === false) {
    throw new Error(getApiMessage(response, "The alert request was not successful."));
  }
  return response;
};

export const getAlerts = async (
  tablePayload: AlertsTablePayload,
): Promise<NormalizedAlertsResponse> => {
  const { filter, ...requestPayload } = tablePayload;

  asArray<TableFilter>(filter).forEach((item) => {
    if (
      typeof item?.key === "string" &&
      allowedFilterKeys.has(item.key) &&
      typeof item.value === "string" &&
      item.value.trim()
    ) {
      requestPayload[item.key] = item.value.trim();
    }
  });

  const response = ensureSuccessfulResponse(await apiClient({
    method: ALERT_ROUTES.LIST.method,
    url: ALERT_ROUTES.LIST.url,
    data: requestPayload,
  }));
  const apiResult = getApiResult(response);
  const result = isRecord(apiResult) ? apiResult : {};

  return {
    data: asArray<AlertRecord>(result.rows),
    page: toPositiveInteger(result.currentPage ?? requestPayload.page),
    limit: toPositiveInteger(result.limit ?? requestPayload.limit, 25),
    total: toNonNegativeInteger(result.totalItems),
    totalPages: toNonNegativeInteger(result.totalPages),
    severitySummary: asArray<AlertSummaryItem>(result.severitySummary),
    groupSummary: asArray<AlertSummaryItem>(result.groupSummary),
    message: getApiMessage(response, "Success"),
  };
};

export const getAlertDetail = async (uuid: string) =>
  ensureSuccessfulResponse(await apiClient({
    method: ALERT_ROUTES.DETAIL.method,
    url: `${ALERT_ROUTES.DETAIL.url}/${encodeURIComponent(uuid)}`,
  }));

export const acknowledgeAlert = async ({ uuid }: { uuid: string }) =>
  ensureSuccessfulResponse(await apiClient({
    method: ALERT_ROUTES.ACKNOWLEDGE.method,
    url: `${ALERT_ROUTES.ACKNOWLEDGE.url}/${encodeURIComponent(uuid)}/acknowledge`,
  }));

export const resolveAlert = async ({ uuid }: { uuid: string }) =>
  ensureSuccessfulResponse(await apiClient({
    method: ALERT_ROUTES.RESOLVE.method,
    url: `${ALERT_ROUTES.RESOLVE.url}/${encodeURIComponent(uuid)}/resolve`,
  }));

export const releaseAlertBlock = async ({ uuid }: { uuid: string }) =>
  ensureSuccessfulResponse(await apiClient({
    method: ALERT_ROUTES.RELEASE_BLOCK.method,
    url: `${ALERT_ROUTES.RELEASE_BLOCK.url}/${encodeURIComponent(uuid)}/release-block`,
  }));

export const getAlertRules = async () =>
  ensureSuccessfulResponse(await apiClient({
    method: ALERT_ROUTES.RULES.method,
    url: ALERT_ROUTES.RULES.url,
  }));

export const saveAlertRules = async (data: unknown) =>
  ensureSuccessfulResponse(await apiClient({
    method: ALERT_ROUTES.UPDATE_RULES.method,
    url: ALERT_ROUTES.UPDATE_RULES.url,
    data,
  }));

export const getAlertRecipients = async () =>
  ensureSuccessfulResponse(await apiClient({
    method: ALERT_ROUTES.RECIPIENTS.method,
    url: ALERT_ROUTES.RECIPIENTS.url,
  }));

export const saveAlertRecipients = async (data: unknown) =>
  ensureSuccessfulResponse(await apiClient({
    method: ALERT_ROUTES.UPDATE_RECIPIENTS.method,
    url: ALERT_ROUTES.UPDATE_RECIPIENTS.url,
    data,
  }));

export const resetAlertRule = async (rule: AlertRuleUpdate) =>
  saveAlertRules({ rules: [rule] });

export const resetAllAlertRules = async (rules: AlertRuleUpdate[]) =>
  saveAlertRules({ rules });
