export const ROUTE = {
  /* Both are additions to the admin API (docs/BACK-OFFICE-PLANS.md). A server
     that does not have them yet answers 404, and the screen says so plainly. */
  LINES: {
    METHOD: "POST",
    URL: "admin/fax/lines",
  },
  /* Asks the carrier about one line, read-only. On demand only - never for the whole list. */
  CARRIER: {
    METHOD: "POST",
    URL: "admin/fax/lines/carrier",
  },
  /* The existing company list, for the company filter's choices. */
  COMPANIES: {
    METHOD: "POST",
    URL: "admin/company/list",
  },
};
