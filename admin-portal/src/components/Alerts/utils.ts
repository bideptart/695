export const asArray = <T = unknown>(value: unknown): T[] =>
  Array.isArray(value) ? value : [];

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const getApiResult = (response: unknown): unknown => {
  if (!isRecord(response)) return undefined;

  if (isRecord(response.data) && "result" in response.data) {
    return response.data.result;
  }

  return response.result;
};

export const getApiMessage = (response: unknown, fallback: string): string => {
  if (!isRecord(response)) return fallback;

  const message = isRecord(response.data) ? response.data.message : response.message;
  return typeof message === "string" && message.trim() ? message : fallback;
};

export const getErrorMessage = (error: unknown, fallback: string): string => {
  if (isRecord(error)) {
    const response = isRecord(error.response) ? error.response : undefined;
    const responseData = response && isRecord(response.data) ? response.data : undefined;
    const nestedData = responseData && isRecord(responseData.data) ? responseData.data : undefined;
    const message =
      nestedData?.message ?? responseData?.message ?? error.message;

    if (typeof message === "string" && message.trim()) return message;
  }

  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
};

export const displayText = (value: unknown, fallback = "---"): string => {
  if (typeof value === "string") return value.trim() || fallback;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return fallback;
};

export const formatLabel = (value: unknown): string => {
  const text = displayText(value, "");
  if (!text) return "---";

  return text
    .replace(/[_-]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
};

export const toNonNegativeInteger = (value: unknown, fallback = 0): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : fallback;
};

export const toPositiveInteger = (value: unknown, fallback = 1): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.trunc(parsed) : fallback;
};

export const formatAlertDateTime = (value: unknown): string => {
  const text = displayText(value, "");
  if (!text) return "---";

  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return "---";

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

export const safeJsonStringify = (value: unknown): string => {
  try {
    return JSON.stringify(
      value ?? {},
      (_key, nestedValue) =>
        typeof nestedValue === "bigint" ? nestedValue.toString() : nestedValue,
      2,
    );
  } catch {
    return "Evidence payload could not be displayed.";
  }
};
