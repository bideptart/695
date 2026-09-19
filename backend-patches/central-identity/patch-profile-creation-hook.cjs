"use strict";

const fs = require("node:fs");
const [userModelFile] = process.argv.slice(2);
if (!userModelFile) throw new Error("usage: node patch-profile-creation-hook.cjs User.js");

let source = fs.readFileSync(userModelFile, "utf8");
if (source.includes("CENTRAL_PROFILE_CREATION_V1")) {
  console.log("central profile creation hook already installed");
  process.exit(0);
}
const target = "exports.default = User;";
const first = source.indexOf(target);
if (first < 0 || source.indexOf(target, first + target.length) >= 0) {
  throw new Error("User model export marker missing or not unique");
}
const hook = `const ProfileSelfService_1 = require("../services/ProfileSelfService"); // CENTRAL_PROFILE_CREATION_V1
User.addHook("afterCreate", "central-profile-initial-event", async (user, options) => {
    await (0, ProfileSelfService_1.recordInitialProfile)({
        userUuid: String(user.uuid),
        tenantId: String(user.company_uuid),
        actorUuid: String(user.uuid),
        actorType: "service",
        transaction: (options && options.transaction) || null,
    });
});
`;
source = source.slice(0, first) + hook + source.slice(first);
fs.writeFileSync(userModelFile, source);
console.log("central profile creation hook installed");
