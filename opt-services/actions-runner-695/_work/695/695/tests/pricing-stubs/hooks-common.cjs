/* The one hook on the pricing page that talks to the network. The page reads
   `data` straight off it, so the test can hand it the rows /api/plan/list
   returns without a server, a query client or a browser. */
exports.useGetPlans = () => ({
  data: globalThis.__TEST_PLANS__ || [],
  isLoading: Boolean(globalThis.__TEST_PLANS_LOADING__),
});
