export const NOTIFICATION_ROUTES = {
  LIST: {
    method: "POST",
    url: "admin/notifications/list",
  },
  CREATE: {
    method: "POST",
    url: "admin/notifications/create",
  },
  UPDATE: {
    method: "POST",
    url: "admin/notifications/update",
  },
} as const;
