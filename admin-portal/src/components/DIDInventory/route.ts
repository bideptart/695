export const ROUTE = {
  /* Under /api/admin, not /api/did: the super-admin portal authenticates against
     AdminMiddleware. Pointed at the tenant route, the portal's token came back
     401 and its axios interceptor read that as an expired session and logged the
     operator out the moment they opened this screen. */
  LEVELS: {
    METHOD: "GET",
    URL: "admin/did/inventory/levels",
  },
  LIST: {
    METHOD: "GET",
    URL: "admin/did/inventory/list",
  },
};
