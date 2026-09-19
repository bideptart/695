"use strict";

/* Patch the production-derived Admin CompanyController so the legacy admin
   endpoint cannot bypass the authoritative company-profile writer. Billing,
   plan, feature and allowed-country fields remain owned by their existing
   domains. The patch is idempotent and fails closed if the expected runtime
   shape changes. */
const fs = require("node:fs");

const [companyControllerFile] = process.argv.slice(2);
if (!companyControllerFile) {
  throw new Error("usage: node patch-company-profile-writer.cjs CompanyController.js");
}

const replaceOnce = (source, before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0) throw new Error(`${label}: expected source block not found`);
  if (source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`${label}: source block is not unique`);
  }
  return source.slice(0, first) + after + source.slice(first + before.length);
};

let source = fs.readFileSync(companyControllerFile, "utf8");
if (source.includes("CENTRAL_COMPANY_PROFILE_WRITER_V1")) {
  console.log("central company-profile writer bridge already installed");
  process.exit(0);
}

source = replaceOnce(
  source,
  'const Company_1 = __importDefault(require("../../models/Company"));',
  'const Company_1 = __importDefault(require("../../models/Company"));\n' +
    'const CompanySelfService_1 = require("../../services/CompanySelfService"); // CENTRAL_COMPANY_PROFILE_WRITER_V1\n' +
    'const companySelfLogic_1 = require("../../services/companySelfLogic");',
  "company-profile imports",
);

source = replaceOnce(
  source,
`            const data = {
                name,
                address,
                city,
                state,
                country,
                postal_code,
                plan_features,
                allow_country,
            };
            if (uuid) {
                const company = yield Company_1.default.update(data, { where: { uuid } });
                if (company[0] == 0) {
                    return this.sendError(res, \`Company not found\`, null, 422);
                }
            }
            else {
                // await Company.create(data)
            }
`,
`            if (uuid) {
                const rawProfileValues = { name, address, city, state, country, postal_code };
                const suppliedProfileValues = Object.fromEntries(Object.entries(rawProfileValues)
                    .filter(([, fieldValue]) => fieldValue !== undefined));
                let profileFound = true;
                if (Object.keys(suppliedProfileValues).length) {
                    const checked = (0, companySelfLogic_1.sanitiseCompanySelf)(suppliedProfileValues);
                    if (!checked.ok) return this.sendError(res, checked.message, null, 422);
                    const saved = yield (0, CompanySelfService_1.writeSelfCompany)({
                        companyUuid: uuid,
                        values: checked.values,
                        actor: { uuid: String((req.auth && req.auth.uuid) || "platform-admin"), type: "service" },
                        correlationId: req.header("x-correlation-id"),
                    });
                    profileFound = Boolean(saved.row);
                }
                const operationalData = {};
                if (plan_features !== undefined) operationalData.plan_features = plan_features;
                if (allow_country !== undefined) operationalData.allow_country = allow_country;
                let operationalFound = true;
                if (Object.keys(operationalData).length) {
                    const company = yield Company_1.default.update(operationalData, { where: { uuid } });
                    operationalFound = company[0] !== 0;
                }
                if (!profileFound || !operationalFound) {
                    return this.sendError(res, \`Company not found\`, null, 422);
                }
            }
            else {
                // await Company.create(data)
            }
`,
  "legacy admin company write",
);

fs.writeFileSync(companyControllerFile, source);
console.log("central company-profile writer bridge installed");
