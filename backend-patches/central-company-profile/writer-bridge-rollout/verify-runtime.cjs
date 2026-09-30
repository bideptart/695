"use strict";

const fs = require("node:fs");
const path = require("node:path");

const runtime = process.argv[2] || "/var/www/prod/default-api/dist";
const read = (file) => fs.readFileSync(path.join(runtime, file), "utf8");
const controller = read("controllers/Admin/CompanyController.js");
const model = read("models/Company.js");
const service = read("services/CompanySelfService.js");

if (!controller.includes("CENTRAL_COMPANY_PROFILE_WRITER_V1") || !controller.includes("writeSelfCompany")) {
  throw new Error("admin company writer bridge is missing");
}
if (!model.includes("CENTRAL_COMPANY_PROFILE_CREATION_V1") || !model.includes("afterCreate")) {
  throw new Error("company creation hook is missing");
}
if (!service.includes("recordInitialCompanyProfile") || !service.includes("company_profile_history")) {
  throw new Error("initial company-profile service is missing");
}
console.log(JSON.stringify({ company_writer: true, company_creation_hook: true, initial_event_service: true }));
