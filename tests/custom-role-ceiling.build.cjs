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

// src/lib/custom-role-ceiling.ts
var custom_role_ceiling_exports = {};
__export(custom_role_ceiling_exports, {
  capToParent: () => capToParent,
  describeRefusals: () => describeRefusals,
  exceedsParent: () => exceedsParent,
  isGranted: () => isGranted,
  isPlanFeatureWrapped: () => isPlanFeatureWrapped,
  permissionLeaves: () => permissionLeaves,
  planFeaturesOf: () => planFeaturesOf,
  withinParent: () => withinParent
});
module.exports = __toCommonJS(custom_role_ceiling_exports);
var isPlainObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
var isGranted = (value) => value === true || value === "true" || value === 1;
var planFeaturesOf = (tree) => {
  if (!isPlainObject(tree)) return {};
  const keys = Object.keys(tree);
  if (keys.length === 1 && keys[0] === "plan_features" && isPlainObject(tree.plan_features)) {
    return tree.plan_features;
  }
  return tree;
};
var isPlanFeatureWrapped = (tree) => {
  if (!isPlainObject(tree)) return false;
  const keys = Object.keys(tree);
  return keys.length === 1 && keys[0] === "plan_features" && isPlainObject(tree.plan_features);
};
var permissionLeaves = (tree) => {
  const into = /* @__PURE__ */ new Map();
  const walk = (node, path) => {
    if (!isPlainObject(node)) return;
    Object.keys(node).forEach((key) => {
      if (key === "IS_SHOW") return;
      const value = node[key];
      const here = [...path, key];
      if (isPlainObject(value)) {
        walk(value, here);
        return;
      }
      into.set(here.join("."), isGranted(value));
    });
  };
  walk(planFeaturesOf(tree), []);
  return into;
};
var exceedsParent = (proposed, parent) => {
  const parentLeaves = permissionLeaves(parent);
  const refused = [];
  permissionLeaves(proposed).forEach((granted, path) => {
    if (!granted) return;
    if (!parentLeaves.has(path)) {
      refused.push({ path, reason: "absent-from-parent" });
      return;
    }
    if (parentLeaves.get(path) !== true) {
      refused.push({ path, reason: "denied-by-parent" });
    }
  });
  return refused.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
};
var withinParent = (proposed, parent) => exceedsParent(proposed, parent).length === 0;
var capToParent = (proposed, parent) => {
  const refused = exceedsParent(proposed, parent);
  const refusedPaths = new Set(refused.map((item) => item.path));
  const wrapped = isPlanFeatureWrapped(proposed);
  const walk = (node, path) => {
    if (!isPlainObject(node)) return node;
    const out = {};
    Object.keys(node).forEach((key) => {
      const value = node[key];
      const here = [...path, key];
      if (isPlainObject(value)) {
        out[key] = walk(value, here);
        return;
      }
      if (key === "IS_SHOW") {
        out[key] = value;
        return;
      }
      out[key] = refusedPaths.has(here.join(".")) ? false : value;
    });
    return out;
  };
  const capped = walk(planFeaturesOf(proposed), []);
  return {
    permission: wrapped ? { plan_features: capped } : capped,
    refused,
    changed: refused.length > 0
  };
};
var describeRefusals = (refused) => {
  if (refused.length === 0) return "This role stays inside what its base role allows.";
  const denied = refused.filter((item) => item.reason === "denied-by-parent").length;
  const absent = refused.length - denied;
  const parts = [];
  if (denied > 0) {
    parts.push(`${denied} ${denied === 1 ? "box the base role does not have" : "boxes the base role does not have"}`);
  }
  if (absent > 0) {
    parts.push(`${absent} ${absent === 1 ? "box that is not in the base role at all" : "boxes that are not in the base role at all"}`);
  }
  return `Switched off ${parts.join(" and ")}. A role can never do more than the role it is based on.`;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  capToParent,
  describeRefusals,
  exceedsParent,
  isGranted,
  isPlanFeatureWrapped,
  permissionLeaves,
  planFeaturesOf,
  withinParent
});
