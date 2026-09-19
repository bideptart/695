"use strict";

/* The legacy CRM controller duplicates the main user-update endpoint. Route
   its central profile fields through the authoritative writer and tenant-scope
   all reads/writes, while leaving telephony/role/settings fields unchanged. */
const fs = require("node:fs");
const [crmControllerFile] = process.argv.slice(2);
if (!crmControllerFile) throw new Error("usage: node patch-crm-profile-writer.cjs CRMController.js");

const replaceOnce = (source, before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0) throw new Error(`${label}: expected source block not found`);
  if (source.indexOf(before, first + before.length) >= 0) throw new Error(`${label}: source block is not unique`);
  return source.slice(0, first) + after + source.slice(first + before.length);
};

let source = fs.readFileSync(crmControllerFile, "utf8");
if (source.includes("CENTRAL_CRM_PROFILE_WRITER_V1")) {
  console.log("central CRM profile writer bridge already installed");
  process.exit(0);
}
source = replaceOnce(
  source,
  'const User_1 = __importDefault(require("../models/User"));',
  'const User_1 = __importDefault(require("../models/User"));\n' +
    'const ProfileSelfService_1 = require("../services/ProfileSelfService"); // CENTRAL_CRM_PROFILE_WRITER_V1\n' +
    'const profileSelfLogic_1 = require("../services/profileSelfLogic");',
  "CRM imports",
);
source = replaceOnce(
  source,
`            let obj = {};
            if (first_name) {
                obj["first_name"] = first_name;
                obj["last_name"] = last_name;
            }
            if (profile) {
                obj["profile"] = profile;
            }
            if (job_title) {
                obj["job_title"] = job_title;
            }
`,
`            let obj = {};
            const rawProfileValues = { first_name, last_name, job_title };
            const suppliedProfileValues = Object.fromEntries(Object.entries(rawProfileValues)
                .filter(([, fieldValue]) => fieldValue !== undefined));
            let centralProfileValues = {};
            if (Object.keys(suppliedProfileValues).length) {
                const checked = (0, profileSelfLogic_1.sanitiseSelfProfile)(suppliedProfileValues);
                if (!checked.ok) return _super.sendError.call(this, res, checked.message, null, 422);
                centralProfileValues = checked.values;
            }
            if (profile) {
                obj["profile"] = profile;
            }
`,
  "CRM central fields",
);
source = replaceOnce(
  source,
  '            const getUser = yield User_1.default.findOne({ where: { uuid: uuid } });',
  '            const getUser = yield User_1.default.findOne({ where: { uuid: uuid, company_uuid: requestUser.company_uuid } });\n' +
    '            if (!getUser) return _super.sendError.call(this, res, "User not found", null, 404);',
  "CRM tenant read",
);
source = replaceOnce(
  source,
`            yield User_1.default.update(userRequestObj, {
                where: {
                    uuid,
                },
            });
            yield CommonHelper_1.default.profileAndRoleUpdates(req, uuid);`,
`            yield User_1.default.update(userRequestObj, {
                where: {
                    uuid,
                    company_uuid: requestUser.company_uuid,
                },
            });
            if (Object.keys(centralProfileValues).length) {
                const profileResult = yield (0, ProfileSelfService_1.writeSelfProfile)({
                    userUuid: uuid,
                    tenantId: requestUser.company_uuid,
                    actorUuid: requestUser.uuid,
                    actorType: "user",
                    correlationId: req.header("x-correlation-id"),
                    values: centralProfileValues,
                });
                if (!profileResult.profile) return _super.sendError.call(this, res, "User not found", null, 404);
            }
            yield CommonHelper_1.default.profileAndRoleUpdates(req, uuid);`,
  "CRM central write",
);
fs.writeFileSync(crmControllerFile, source);
console.log("central CRM profile writer bridge installed");
