export const ROUTE = {
  PLAN_INFO: {
    METHOD: "GET",
    URL: "admin/plan/info/",
  },
  /* What a company is on, holds and will be billed next. An addition to the
     admin API (docs/BACK-OFFICE-PLANS.md); a server without it answers 404. */
  COMPANY_OVERVIEW: {
    METHOD: "POST",
    URL: "admin/company-ops/overview",
  },
  /* The administrator actions on one company. On the server today. */
  COMPANY_HISTORY: {
    METHOD: "GET",
    URL: "admin/company-ops/history",
  },
};
