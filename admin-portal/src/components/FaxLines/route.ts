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
  /* These two are everything this screen asks. The company filter is made
     from the fax lines answer itself: the company list answers with far more
     than names for every company, and is not asked from here. */
};
