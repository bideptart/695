"use strict";
/* Harness stub. Stands in for dist/services/PermissionTreeService.js so the
   PATCHED WorkdayPermissionGuard.js can be loaded and driven off the live box.
   It resolves the caller's system role, which is all the guard asks of it, and
   returns an empty tree so the decision falls to the built-in column - the
   same path a company with no custom role tree takes in production.

   The role half under test is therefore the REAL one: constants/
   workdayPermissions.js and helpers/permissionTree.js are copied verbatim from
   181 and are not stubbed. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = {
    contextForCaller(auth) {
        if (auth && auth.__treeThrows) {
            return Promise.reject(new Error("harness: tree lookup unavailable"));
        }
        return Promise.resolve({
            systemRole: (auth && auth.role) || null,
            customRoleUuid: (auth && auth.custom_role_uuid) || null,
            chosen: { tree: (auth && auth.__tree) || null },
        });
    },
};
