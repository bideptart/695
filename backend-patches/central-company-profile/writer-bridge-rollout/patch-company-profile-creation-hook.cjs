"use strict";

/* Register one model-level hook so every current and future Company.create
   path emits the initial authoritative company-profile snapshot. */
const fs = require("node:fs");

const [companyModelFile] = process.argv.slice(2);
if (!companyModelFile) {
  throw new Error("usage: node patch-company-profile-creation-hook.cjs Company.js");
}

let source = fs.readFileSync(companyModelFile, "utf8");
if (source.includes("CENTRAL_COMPANY_PROFILE_CREATION_V1")) {
  console.log("central company-profile creation hook already installed");
  process.exit(0);
}

const target = "exports.default = Company;";
const first = source.indexOf(target);
if (first < 0 || source.indexOf(target, first + target.length) >= 0) {
  throw new Error("Company model export marker missing or not unique");
}

const hook = `const CompanySelfService_1 = require("../services/CompanySelfService"); // CENTRAL_COMPANY_PROFILE_CREATION_V1
Company.addHook("afterCreate", "central-company-profile-initial-event", async (company, options) => {
    await (0, CompanySelfService_1.recordInitialCompanyProfile)({
        companyUuid: String(company.uuid),
        actor: { uuid: String(company.uuid), type: "service" },
        transaction: (options && options.transaction) || null,
    });
});
`;

source = source.slice(0, first) + hook + source.slice(first);
fs.writeFileSync(companyModelFile, source);
console.log("central company-profile creation hook installed");
