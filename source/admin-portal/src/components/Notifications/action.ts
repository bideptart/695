import { apiClient } from "@/services/axios/apiInstance";
import { NOTIFICATION_ROUTES } from "./route";
import type {
  NormalizedNotificationList,
  NotificationInput,
  NotificationListPayload,
  NotificationRecord,
} from "./types";

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const asPositiveInteger = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

const asNonNegativeInteger = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
};

const getNestedCandidates = (response: unknown) => {
  const responseRecord = isRecord(response) ? response : {};
  const dataRecord = isRecord(responseRecord.data) ? responseRecord.data : {};
  const resultRecord = isRecord(responseRecord.result) ? responseRecord.result : {};
  const dataResultRecord = isRecord(dataRecord.result) ? dataRecord.result : {};

  return [dataResultRecord, dataRecord, resultRecord, responseRecord];
};

export const getNotificationMessage = (
  response: unknown,
  fallback: string,
) => {
  for (const candidate of getNestedCandidates(response).reverse()) {
    if (typeof candidate.message === "string" && candidate.message.trim()) {
      return candidate.message;
    }
  }
  return fallback;
};

const ensureSuccessfulResponse = (response: unknown) => {
  const responseRecord = isRecord(response) ? response : {};
  if (responseRecord.success === false) {
    throw new Error(
      getNotificationMessage(response, "The notification request was not successful."),
    );
  }
  return response;
};

const findRows = (candidates: UnknownRecord[]): NotificationRecord[] => {
  for (const candidate of candidates) {
    const possibleRows = [candidate.rows, candidate.notifications, candidate.items];
    const rows = possibleRows.find(Array.isArray);
    if (Array.isArray(rows)) return rows as NotificationRecord[];
    if (Array.isArray(candidate.data)) return candidate.data as NotificationRecord[];
  }
  return [];
};

const findPaginationValue = (
  candidates: UnknownRecord[],
  keys: string[],
): unknown => {
  for (const candidate of candidates) {
    for (const key of keys) {
      if (candidate[key] !== undefined && candidate[key] !== null) {
        return candidate[key];
      }
    }
  }
  return undefined;
};

export const getNotifications = async (
  payload: NotificationListPayload,
): Promise<NormalizedNotificationList> => {
  const page = asPositiveInteger(payload.page, 1);
  const limit = asPositiveInteger(payload.limit, 25);
  const response = ensureSuccessfulResponse(
    (await apiClient({
      method: NOTIFICATION_ROUTES.LIST.method,
      url: NOTIFICATION_ROUTES.LIST.url,
      data: {
        page,
        limit,
        ...(payload.search?.trim() ? { search: payload.search.trim() } : {}),
        ...(payload.filter?.length ? { filter: payload.filter } : {}),
        sort_col: "created_at",
        sort_dir: "DESC",
      },
    })) as unknown,
  );

  const candidates = getNestedCandidates(response);
  const rows = findRows(candidates);
  const total = asNonNegativeInteger(
    findPaginationValue(candidates, ["totalItems", "total", "totalRecords"]),
    rows.length,
  );
  const normalizedLimit = asPositiveInteger(
    findPaginationValue(candidates, ["limit", "perPage"]),
    limit,
  );

  return {
    data: rows,
    page: asPositiveInteger(
      findPaginationValue(candidates, ["currentPage", "page"]),
      page,
    ),
    limit: normalizedLimit,
    total,
    totalPages: asNonNegativeInteger(
      findPaginationValue(candidates, ["totalPages"]),
      total ? Math.ceil(total / normalizedLimit) : 0,
    ),
    message: getNotificationMessage(response, "Notifications loaded successfully"),
  };
};

export const createNotification = async (payload: NotificationInput) =>
  ensureSuccessfulResponse(
    (await apiClient({
      method: NOTIFICATION_ROUTES.CREATE.method,
      url: NOTIFICATION_ROUTES.CREATE.url,
      data: payload,
    })) as unknown,
  );

export const updateNotification = async (
  payload: NotificationInput & { uuid: string },
) =>
  ensureSuccessfulResponse(
    (await apiClient({
      method: NOTIFICATION_ROUTES.UPDATE.method,
      url: NOTIFICATION_ROUTES.UPDATE.url,
      data: payload,
    })) as unknown,
  );
