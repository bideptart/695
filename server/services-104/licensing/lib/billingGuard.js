"use strict";
/* Refuses the OLD billing routes for a company billed by Licensing, so one
   company is never billed twice (plan renew, trial upgrade, plan change charge,
   buy/revoke licence, add-on buy/cancel). Installed as
   dist/helpers/licensing/billingGuard.js and placed by patch_dist.py right
   after AuthMiddleware on each of those routes. Every other company passes
   through untouched.

   No licensing tables yet (ER_NO_SUCH_TABLE) = no company is on Licensing =
   pass. Any other database error refuses (503): a billing route that cannot
   tell must not take money twice. */

const MESSAGE = "Billing for this company is managed in Licensing.";

function createBillingGuard(deps = {}) {
  const isLicensed = deps.isLicensed || (async (companyUuid) => {
    const s = require("../../config/database").sequelize;
    const rows = await s.query("SELECT 1 AS x FROM licensing_subscriptions WHERE company_uuid = :c LIMIT 1", { replacements: { c: companyUuid }, type: s.QueryTypes.SELECT });
    return rows.length > 0;
  });
  return async function refuseIfLicensing(req, res, next) {
    const company = req.auth && req.auth.company_uuid;
    if (!company) return next();
    try {
      if (await isLicensed(String(company))) {
        return res.status(409).json({ success: false, code: "BILLED_IN_LICENSING", message: MESSAGE });
      }
      return next();
    } catch (e) {
      if (e && (e.original && e.original.code === "ER_NO_SUCH_TABLE" || e.code === "ER_NO_SUCH_TABLE")) return next();
      console.error("[licensing billing guard]", e && e.message);
      return res.status(503).json({ success: false, message: "Billing is unavailable for a moment. Nothing was charged; try again." });
    }
  };
}

let shared = null;
module.exports = {
  MESSAGE,
  createBillingGuard,
  refuseIfLicensing: (req, res, next) => (shared = shared || createBillingGuard())(req, res, next),
};
