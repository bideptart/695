export const ALERT_ROUTES = {
  LIST: {
    method: "POST",
    url: "admin/alerts/list",
  },
  RULES: {
    method: "GET",
    url: "admin/alerts/rules",
  },
  UPDATE_RULES: {
    method: "PUT",
    url: "admin/alerts/rules",
  },
  RECIPIENTS: {
    method: "GET",
    url: "admin/alerts/recipients",
  },
  UPDATE_RECIPIENTS: {
    method: "PUT",
    url: "admin/alerts/recipients",
  },
  DETAIL: {
    method: "GET",
    url: "admin/alerts",
  },
  ACKNOWLEDGE: {
    method: "POST",
    url: "admin/alerts",
  },
  RESOLVE: {
    method: "POST",
    url: "admin/alerts",
  },
  RELEASE_BLOCK: {
    method: "POST",
    url: "admin/alerts",
  },
} as const;
