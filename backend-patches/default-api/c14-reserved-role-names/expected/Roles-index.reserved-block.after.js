            /*MCM_C14_RESERVED_ROLE_NAMES_V1*/
            /* A custom role's NAME used to be copied into users.role, so a role
               named ADMIN made its holders the account owner. The name is display
               only now, but a custom role called ADMIN or AGENT would still confuse
               every screen that shows both, so the built-in names are reserved.
               "Super admin" is reserved beside them: name matching survives on
               this server (AuthController mfaIsAdmin reads custom_roles.name)
               and on two website screens, and the word already means the people
               who run the platform, not a customer's own staff. Separators are
               taken out, so "Super Admin", "SUPER-ADMIN", "Super_Admin" and
               "super  admin" are one word. "Billing Admin" is NOT reserved. */
            const __mcmBuiltInRoleNames = ["ADMIN", "SUB-ADMIN", "MANAGER", "AGENT", "SUPERVISOR"];
            const __mcmReservedRoleNames = __mcmBuiltInRoleNames.concat(["SUPER-ADMIN", "SUPERADMIN", "SUPER ADMIN"]);
            const __mcmCanonicalRoleName = (value) => String(value == null ? "" : value).trim().toUpperCase().replace(/[\s_-]+/g, "");
            const __mcmReservedRoleName = (value) => {
                const key = __mcmCanonicalRoleName(value);
                if (!key) return null;
                const hit = __mcmReservedRoleNames.find((reserved) => __mcmCanonicalRoleName(reserved) === key);
                return hit === undefined ? null : hit;
            };
            const __mcmReserved = __mcmReservedRoleName(name);
            if (__mcmReserved) {
                const __mcmBuiltIn = __mcmBuiltInRoleNames.some((n) => __mcmCanonicalRoleName(n) === __mcmCanonicalRoleName(__mcmReserved));
                return _super.sendError.call(this, res, __mcmBuiltIn
                    ? `"${name}" is the name of a built-in role. Choose a different name.`
                    : `"${name}" uses the reserved name "${__mcmReserved}". Choose a different name.`, null, 422);
            }
