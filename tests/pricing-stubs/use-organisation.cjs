/* The organisation record only supplies the header logo. Without it the page
   falls back to the bundled logo, which is what an anonymous visitor sees
   before the lookup answers. Stubbed so the test does not pull Stripe, axios
   and the whole organisation context into a node process. */
exports.useOrganization = () => ({ mainSiteInfo: null, isLoading: false, error: null });
