
export const ROUTE = {
  LIST: {
    METHOD: "POST",
    URL: "admin/did/list",
  },
  RELEASED_LIST: {
    METHOD: "POST",
    URL: "admin/did/released-number-list",
  },
  DELETE_BILLING: {
    METHOD: "DELETE",
    URL: "admin/billing/delete",
  },
  DELETE_DID: {
    METHOD: "DELETE",
    URL: "admin/did/delete",
  },
  DEACTIVATE_ACTIVATE: {
    METHOD: "POST",
    URL: "admin/company/action",
  },

  ACTIVATE_DEACTIVATE_DID: {
    METHOD: "POST",
    URL: "admin/did/activate",
  },
  IS_PACKAGE_EXISTS: {
    METHOD: "POST",
    URL: "admin/did/package/is_exists",
  },

  BILLING_INFO: {
    METHOD: "GET",
    URL: "admin/billing/info",
  },
  LOGIN_USER: {
    METHOD: "GET",
    URL: "admin/login-with-token",
  },



  // new apis for DID Country
  ADD_COUNTRY_DID: {
    METHOD: "POST",
    URL: "admin/did/add-did-country",
  },
  GET_ALL_COUNTRY_JSON: {
    METHOD: "GET",
    // URL: "admin/did/countries/list",
    URL: "/didw/country-list",
  },
  DID_COUNTRY_LIST: {
    METHOD: "POST",
    URL: "admin/did/country-list-V2",
  },
  UPDATE_DID_COUNTRY_STATUS: {
    METHOD: "POST",
    URL: "admin/did/update-did-country",
  },
  DELETE_DID_COUNTRY: {
    METHOD: "DELETE",
    URL: "admin/did/country/remove",
  },


  //new apis for DID cost

  CREATE_DID_PACKAGE: {
    METHOD: "POST",
    URL: "admin/did/package/add",
  },
  UPDATE_DID_PACKAGE: {
    METHOD: "PUT",
    URL: "admin/did/package/update",
  },
  DID_PACKAGE_LIST: {
    METHOD: "POST",
    URL: "admin/did/package/list",
  },
  ACTIVATE_DID_PACKAGE: {
    METHOD: "PUT",
    URL: "admin/did/package/status",
  },
  VALIDATE_DID_TYPE_WITH_COUNTRY: {
    METHOD: "GET",
    URL: "didw/group-types",
  },
  BUY_DID_NUMBER: {
    METHOD: "POST",
    URL: "admin/did/add",
  },
  COMPANY_LIST: {
    METHOD: "POST",
    URL: "admin/company/list",
  },
  ASSIGN_DID: {
    METHOD: "POST",
    URL: "admin/user/assign-did"
  }
};
