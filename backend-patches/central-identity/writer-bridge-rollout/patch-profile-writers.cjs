"use strict";

/* Build-time bridge for the two legacy profile writers. The authoritative
   service remains the only code that may mutate central profile fields. */
const fs = require("node:fs");

const [userFile, scimFile] = process.argv.slice(2);
if (!userFile || !scimFile) {
  throw new Error("usage: node patch-profile-writers.cjs UserController.ts ScimService.ts");
}

const replaceOnce = (source, before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0) throw new Error(`${label}: expected source block not found`);
  if (source.indexOf(before, first + before.length) >= 0) throw new Error(`${label}: source block is not unique`);
  return source.slice(0, first) + after + source.slice(first + before.length);
};

let user = fs.readFileSync(userFile, "utf8");
if (!user.includes("CENTRAL_PROFILE_WRITER_V1")) {
  user = replaceOnce(
    user,
    'import CompanyPolicyService from "@/services/CompanyPolicyService";',
    'import CompanyPolicyService from "@/services/CompanyPolicyService";\nimport { writeSelfProfile } from "@/services/ProfileSelfService"; // CENTRAL_PROFILE_WRITER_V1',
    "UserController import",
  );
  user = replaceOnce(
    user,
`        let obj: any = {};

        if (first_name) {
            obj["first_name"] = first_name;
            obj["last_name"] = last_name;
        }

        obj["profile"] = profile ?? null;

        if (job_title) {
            obj["job_title"] = job_title;
        }
`,
`        let obj: any = {};
        const centralProfileValues: any = {};
        if (first_name !== undefined) centralProfileValues.first_name = first_name;
        if (last_name !== undefined) centralProfileValues.last_name = last_name;
        if (job_title !== undefined) centralProfileValues.job_title = job_title;

        obj["profile"] = profile ?? null;
`,
    "UserController profile fields",
  );
  user = replaceOnce(
    user,
`        await User.update(userRequestObj, {
            where: {
                uuid,
                company_uuid: userData?.company_uuid,
            },
        });

        await CommonHelper.profileAndRoleUpdates(req, uuid);`,
`        await User.update(userRequestObj, {
            where: {
                uuid,
                company_uuid: userData?.company_uuid,
            },
        });

        if (Object.keys(centralProfileValues).length) {
            const profileResult = await writeSelfProfile({
                userUuid: uuid,
                tenantId: userData.company_uuid,
                actorUuid: userData.uuid,
                actorType: "user",
                correlationId: req.header("x-correlation-id"),
                values: centralProfileValues,
            });
            if (!profileResult.profile) return super.sendError(res, "User not found");
        }

        await CommonHelper.profileAndRoleUpdates(req, uuid);`,
    "UserController central write",
  );
  fs.writeFileSync(userFile, user);
}

let scim = fs.readFileSync(scimFile, "utf8");
if (!scim.includes("CENTRAL_PROFILE_WRITER_V1")) {
  scim = replaceOnce(
    scim,
    'const PersonStateService_1 = require("../services/PersonStateService");',
    'const PersonStateService_1 = require("../services/PersonStateService");\nconst ProfileSelfService_1 = require("../services/ProfileSelfService"); // CENTRAL_PROFILE_WRITER_V1',
    "SCIM import",
  );
  scim = replaceOnce(
    scim,
`async function applyChanges(auth, uuid, changes, baseUrl) {
    const row = await getUser(auth, uuid);
    const fields = {};
    if (changes.first_name !== undefined) fields.first_name = changes.first_name;
    if (changes.last_name !== undefined) fields.last_name = changes.last_name;
    if (changes.email !== undefined && changes.email !== String(row.email).toLowerCase()) {
        const clash = await User_1.default.findOne({ where: { email: changes.email }, attributes: ["uuid"], paranoid: false, raw: true });
        if (clash) throw scimError(409, "This userName cannot be used", "uniqueness");
        fields.email = changes.email;
    }
    if (Object.keys(fields).length) await User_1.default.update(fields, { where: { uuid, company_uuid: auth.company_uuid }, hooks: false });
    if (changes.externalId !== undefined) await setExternalId(auth, uuid, changes.externalId);`,
`async function applyChanges(auth, uuid, changes, baseUrl) {
    const row = await getUser(auth, uuid);
    const profileValues = {};
    const fields = {};
    if (changes.first_name !== undefined) profileValues.first_name = changes.first_name;
    if (changes.last_name !== undefined) profileValues.last_name = changes.last_name;
    if (changes.email !== undefined && changes.email !== String(row.email).toLowerCase()) {
        const clash = await User_1.default.findOne({ where: { email: changes.email }, attributes: ["uuid"], paranoid: false, raw: true });
        if (clash) throw scimError(409, "This userName cannot be used", "uniqueness");
        fields.email = changes.email;
    }
    if (Object.keys(fields).length) await User_1.default.update(fields, { where: { uuid, company_uuid: auth.company_uuid }, hooks: false });
    if (Object.keys(profileValues).length) {
        const profileResult = await ProfileSelfService_1.writeSelfProfile({
            userUuid: uuid,
            tenantId: auth.company_uuid,
            actorUuid: auth.uuid,
            actorType: "scim",
            values: profileValues,
        });
        if (!profileResult.profile) throw scimError(404, "User not found");
    }
    if (changes.externalId !== undefined) await setExternalId(auth, uuid, changes.externalId);`,
    "SCIM central write",
  );
  fs.writeFileSync(scimFile, scim);
}

console.log("central profile writer bridge installed");
