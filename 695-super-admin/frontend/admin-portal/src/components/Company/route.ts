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
  // Company ops: the manage-company and bulk-manage drawers.
  OPS_STATUS: { METHOD: "POST", URL: "admin/company-ops/status" },
  OPS_PLAN: { METHOD: "POST", URL: "admin/company-ops/plan" },
  OPS_VALIDITY: { METHOD: "POST", URL: "admin/company-ops/validity" },
  OPS_FUNDS: { METHOD: "POST", URL: "admin/company-ops/funds" },
  OPS_HISTORY: { METHOD: "GET", URL: "admin/company-ops/history" },
};
