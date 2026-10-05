export const ROUTE = {
  METHOD: "POST",
  URL: "admin/dashboard",
  /* Asked for one row: the dashboard reads only its `logs`, the companies counted by state. */
  COMPANIES: {
    METHOD: "POST",
    URL: "admin/company/list",
  },
  /* Every plan, with how many companies are on it. */
  PLANS: {
    METHOD: "POST",
    URL: "admin/plan/list",
  },
};
