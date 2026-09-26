export const ROUTE = {
  LIST: {
    METHOD: "POST",
    URL: "admin/company/list",
  },
  DELETE_BILLING: {
    METHOD: "DELETE",
    URL: "admin/billing/delete",
  },
  BILLING_INFO: {
    METHOD: "GET",
    URL: "admin/billing/info",
  },
  CREATE_COMPANY: {
    METHOD: "POST",
    URL: "admin/company/create",
  },
  LOGIN_USER: {
    METHOD: "GET",
    URL: "api/admin/login-with-token",
  },
  ASSIGN_DID_NUMBER: {
    METHOD: "POST",
    URL: "admin/company/assign-did",
  },
  CALCULATE_TAX: {
    METHOD: "POST",
    URL: "plan/calculate-tax",
  },
};
