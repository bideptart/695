// SMPP Gateway management (smpp-gateway-management-implementation-plan.md).
// Same route-table convention as Carrier/Plans (src/components/Carrier/
// route.ts) -- all requests go to default-api's thin
// Admin::SmppGatewayController proxy, never directly to inbox-api (see
// that controller's own header comment for why). UPDATE/DELETE URLs are
// base paths only -- action.ts appends `/${id}`, matching how
// default-api's smppGatewayRoute.ts actually mounts them
// (put "/update/:id", delete "/delete/:id").
export const ROUTE = {
  GET: {
    METHOD: "POST",
    URL: "admin/smpp-gateway/list",
  },
  CREATE: {
    METHOD: "POST",
    URL: "admin/smpp-gateway/create",
  },
  UPDATE: {
    METHOD: "PUT",
    URL: "admin/smpp-gateway/update",
  },
  DELETE: {
    METHOD: "DELETE",
    URL: "admin/smpp-gateway/delete",
  },
  TEST: {
    METHOD: "POST",
    URL: "admin/smpp-gateway/test",
  },
  STATUS: {
    METHOD: "GET",
    URL: "admin/smpp-gateway/status",
  },
};
