var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var c12Permissions_exports = {};
__export(c12Permissions_exports, {
  C12_KEYS: () => C12_KEYS,
  C12_NUMBERS: () => C12_NUMBERS,
  C12_PEOPLE: () => C12_PEOPLE,
  C12_PHONE_SYSTEM: () => C12_PHONE_SYSTEM,
  C12_SITES: () => C12_SITES,
  resolvesInTree: () => resolvesInTree
});
module.exports = __toCommonJS(c12Permissions_exports);
const C12_PEOPLE = "account_setting.access.USER.action";
const C12_SITES = "account_setting.access.SITE.action";
const C12_NUMBERS = "virtual_numbers.action";
const C12_PHONE_SYSTEM = "phone_system_action.action";
const C12_KEYS = {
  extension_view: `${C12_PEOPLE}.view`,
  extension_edit: `${C12_PEOPLE}.edit`,
  extension_add: `${C12_PEOPLE}.add`,
  manager_edit: `${C12_PEOPLE}.edit`,
  office_prefix_view: `${C12_SITES}.view`,
  office_prefix_edit: `${C12_SITES}.edit`,
  office_default_edit: `${C12_SITES}.edit`,
  office_delete: `${C12_SITES}.delete`,
  company_caller_id_name_edit: `${C12_SITES}.edit`,
  number_caller_id_name_edit: `${C12_NUMBERS}.update_forwarding`,
  queue_member_edit: `${C12_PHONE_SYSTEM}.edit`,
  department_member_edit: `${C12_PHONE_SYSTEM}.edit`
};
function resolvesInTree(tree, key) {
  const root = tree && typeof tree === "object" ? tree : {};
  let node = root.plan_features ?? root;
  for (const part of String(key).split(".")) {
    if (!node || typeof node !== "object" || !(part in node)) return false;
    node = node[part];
  }
  return typeof node === "boolean";
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  C12_KEYS,
  C12_NUMBERS,
  C12_PEOPLE,
  C12_PHONE_SYSTEM,
  C12_SITES,
  resolvesInTree
});
