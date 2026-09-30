export const ROUTE = {
  CUSTOMERS_LIST: {
    METHOD: "POST",
    URL: "admin/customer/list",
  },
  INVITED_LIST: {
    METHOD: "POST",
    URL: "admin/customer/invited",
  },
  UPSERT_CUSTOMER: {
    METHOD: "POST",
    URL: "admin/customer/upsert",
  },
  UPDATE_CUSTOMER: {
    METHOD: "POST",
    URL: "admin/customer/update",
  },
  DELETE_CUSTOMER: {
    METHOD: "DELETE",
    URL: "admin/customer/delete",
  },
  INVITED_CUSTOMER_DELETE: {
    METHOD: "DELETE",
    URL: "admin/customer/delete/invited",
  },
  INVITED_CUSTOMER_UPDATE: {
    METHOD: "POST",
    URL: "admin/customer/invited/update",
  },
  INSERT_RATE: {
    METHOD: "POST",
    URL: "admin/rate/call-rate/upsert",
  },
  CUSTOMER_INFO: {
    METHOD: "GET",
    URL: "admin/customer/info",
  },
};
