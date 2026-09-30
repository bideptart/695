"use strict";
/* The permission keys C12's routes are guarded with, and why they are these
 * and not the ones the routes beside them use.
 *
 * A PERMISSION KEY IS A DOT-PATH INTO role_features.permission.plan_features.
 * It is only a guard if that path exists in the tree a real role carries. A key
 * that resolves nowhere is not "closed by default": PermissionTreeService
 * cannot find it, and what happens next is decided by PERMISSION_ENFORCE, which
 * is "report" on 181 - so the guard logs and lets the request through, for
 * every role, forever.
 *
 * MEASURED ON 104.194.8.181, live, read-only, 21 Sep 2026.
 * 51 rows in role_features; 27 have permission NULL; 24 carry a tree.
 *
 *   SHAPE USED AT EXISTING CALL SITES                          RESOLVES IN
 *   virtual_numbers.access.VIRTUAL_NUMBER.action.update_forwarding   0/24
 *     control  virtual_numbers.action.update_forwarding              24/24  bool
 *   virtual_numbers.access.VIRTUAL_NUMBER.action.assign_number        0/24
 *     control  virtual_numbers.action.assign_number                  24/24  bool
 *   phone_system_action.access.QUEUE.action.edit                      0/24
 *     control  phone_system_action.action.edit                       24/24  bool
 *   phone_system_action.access.DEPARTMENT.action.edit                 0/24
 *     control  phone_system_action.action.edit                       24/24  bool
 *   account_setting.access.USER.action.edit                          21/24  bool
 *   account_setting.access.SITE.action.edit                          21/24  bool
 *
 * The controls are the proof the reader is not broken: the same reader, the
 * same 24 trees, finds the second shape every time it fails to find the first.
 *
 * So `didRoute.ts` and the commented-out block in `callQueueRoute.ts` guard
 * with paths no tree on the platform contains. THIS FILE DOES NOT FIX THOSE -
 * changing a live guard's key is a behaviour change on routes another lane
 * owns, and in enforce mode it would start refusing people who pass today.
 * It is reported in the README so somebody decides on purpose.
 *
 * WHAT C12 USES:
 *   people and their manager   account_setting.access.USER.action.*
 *   offices and their prefix   account_setting.access.SITE.action.*
 *   a number's own name        virtual_numbers.action.*
 *   queue and department       phone_system_action.action.*
 *
 * THE THREE TREES THAT ARE STILL NOT COVERED, stated rather than hidden.
 * 3 of the 24 store account_setting WITHOUT the `access` wrapper - the tree is
 * `account_setting.USER.action.edit`. The majority shape is the one the live
 * call sites already use, so C12 matches it rather than inventing a third; on
 * those three roles the people and office keys resolve nowhere and behave
 * exactly as `virtual_numbers.access.VIRTUAL_NUMBER.*` does today. Repairing
 * those three rows is a data change on 181 and is not this lane's to make.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.C12_KEYS = exports.C12_PHONE_SYSTEM = exports.C12_NUMBERS = exports.C12_SITES = exports.C12_PEOPLE = void 0;
exports.resolvesInTree = resolvesInTree;
/** People. The shape 21 of 24 live trees carry, and every user call site uses. */
exports.C12_PEOPLE = "account_setting.access.USER.action";
/** Offices. Same shape, same 21 of 24. */
exports.C12_SITES = "account_setting.access.SITE.action";
/** Numbers. NOT the `access.VIRTUAL_NUMBER` shape: that resolves in 0 of 24. */
exports.C12_NUMBERS = "virtual_numbers.action";
/** Queues and departments. NOT `access.QUEUE.action`: that resolves in 0 of 24. */
exports.C12_PHONE_SYSTEM = "phone_system_action.action";
/** Every key C12 adds, so a test can assert each one against a real tree. */
exports.C12_KEYS = {
    extension_view: `${exports.C12_PEOPLE}.view`,
    extension_edit: `${exports.C12_PEOPLE}.edit`,
    extension_add: `${exports.C12_PEOPLE}.add`,
    manager_edit: `${exports.C12_PEOPLE}.edit`,
    office_prefix_view: `${exports.C12_SITES}.view`,
    office_prefix_edit: `${exports.C12_SITES}.edit`,
    office_default_edit: `${exports.C12_SITES}.edit`,
    office_delete: `${exports.C12_SITES}.delete`,
    company_caller_id_name_edit: `${exports.C12_SITES}.edit`,
    number_caller_id_name_edit: `${exports.C12_NUMBERS}.update_forwarding`,
    queue_member_edit: `${exports.C12_PHONE_SYSTEM}.edit`,
    department_member_edit: `${exports.C12_PHONE_SYSTEM}.edit`,
};
/**
 * Does this key resolve in this tree? The same walk PermissionTreeService does,
 * kept here with no imports so a test can run it over a snapshot of the real
 * role_features rows and fail when a key stops resolving.
 */
function resolvesInTree(tree, key) {
    var _a;
    const root = tree && typeof tree === "object" ? tree : {};
    let node = (_a = root.plan_features) !== null && _a !== void 0 ? _a : root;
    for (const part of String(key).split(".")) {
        if (!node || typeof node !== "object" || !(part in node))
            return false;
        node = node[part];
    }
    return typeof node === "boolean";
}
