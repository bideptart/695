            /* A custom role's NAME used to be copied into users.role, so a role
               named ADMIN made its holders the account owner. The name is display
               only now, but a custom role called ADMIN or AGENT would still confuse
               every screen that shows both, so the four built-in names are reserved. */
            if (name && (0, roleGuard_1.normaliseSystemRole)(name)) {
                return _super.sendError.call(this, res, `"${name}" is the name of a built-in role. Choose a different name.`, null, 422);
            }