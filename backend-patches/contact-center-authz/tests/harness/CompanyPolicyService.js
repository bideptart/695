"use strict";
/* Harness stub for dist/services/CompanyPolicyService.js. The guard reads the
   company duty lock only for `duty.own`; no test here turns it on, so this
   returns "no policy", which is the shape readPolicy gives a company that has
   never saved one. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = {
    readPolicy() {
        return Promise.resolve({ source: "none", settings: {} });
    },
};
