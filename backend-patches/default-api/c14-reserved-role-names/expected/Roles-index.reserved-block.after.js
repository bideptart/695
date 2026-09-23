            /*MCM_C14_RESERVED_ROLE_NAMES_V2*/
            /* A custom role's NAME used to be copied into users.role, so a role
               named ADMIN made its holders the account owner. The name is display
               only now, but a custom role called ADMIN or AGENT would still confuse
               every screen that shows both, so the built-in names are reserved.
               "Super admin" is reserved beside them: name matching survives on
               this server (AuthController mfaIsAdmin reads custom_roles.name)
               and on two website screens, and the word already means the people
               who run the platform, not a customer's own staff.

               V2, after the 21 Sep audit: the comparison is on a SKELETON, not
               on upper-cased text. Seven spellings that all DISPLAY as "Super
               Admin" walked round V1 - a dot, a trailing digit, a Cyrillic a or
               p, a zero-width space, a zero-width joiner and fullwidth letters.
               The decision lives in ../../lib/reservedRoleNames.js, installed
               by the same patch, so the server and the website run one
               algorithm. "Billing Admin" is still accepted. */
            const __mcmRoleNames = require("../../lib/reservedRoleNames");
            const __mcmRefusal = __mcmRoleNames.roleNameRefusal(name);
            if (__mcmRefusal) {
                return _super.sendError.call(this, res, __mcmRefusal, null, 422);
            }
