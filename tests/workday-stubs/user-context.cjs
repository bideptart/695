/* Stands in for src/context/user-context, which hooks/use-user pulls in and
   which needs a browser (it plays sounds). workday-permissions only needs
   `extractPlanFeatures` from hooks/rbac, never the context itself. */
module.exports = { UserContext: {} };
