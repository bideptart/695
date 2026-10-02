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

// src/components/platform/people/scope.ts
var scope_exports = {};
__export(scope_exports, {
  describeScope: () => describeScope,
  emptyScope: () => emptyScope,
  scopeIsComplete: () => scopeIsComplete,
  scopeReducer: () => scopeReducer,
  scopeRejects: () => scopeRejects,
  toGrantScope: () => toGrantScope
});
module.exports = __toCommonJS(scope_exports);
var emptyScope = { kind: "all", ids: [], includesFuture: false };
var scopeReducer = (state, action) => {
  switch (action.type) {
    case "kind":
      return {
        kind: action.kind,
        ids: [],
        includesFuture: action.kind === "all" ? state.includesFuture : false
      };
    case "toggle": {
      if (state.kind === "all") return state;
      const has = state.ids.includes(action.id);
      return {
        ...state,
        ids: has ? state.ids.filter((id) => id !== action.id) : [...state.ids, action.id]
      };
    }
    case "set-ids":
      if (state.kind === "all") return state;
      return { ...state, ids: [...new Set(action.ids)] };
    case "includes-future":
      if (state.kind !== "all") return state;
      return { ...state, includesFuture: action.value };
    case "clear":
      return emptyScope;
    default:
      return state;
  }
};
var scopeIsComplete = (state) => state.kind === "all" ? true : state.ids.length > 0;
var scopeRejects = (state, topLevelOnlyKeys) => state.kind === "all" ? [] : [...topLevelOnlyKeys];
var describeScope = (state, counts) => {
  if (state.kind === "all") {
    return state.includesFuture ? "Every organisation, including ones created later." : "Every organisation that exists today. Ones created later are not included.";
  }
  const noun = state.kind === "organisation" ? "organisation" : "company";
  const n = state.ids.length;
  const label = counts?.label ? ` (${counts.label})` : "";
  return `${n} named ${n === 1 ? noun : `${noun}s`}${label}.`;
};
var toGrantScope = (state) => ({
  scope_kind: state.kind,
  ...state.kind === "all" ? {} : { scope_ids: state.ids },
  ...state.kind === "all" ? { includes_future: state.includesFuture } : {}
});
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  describeScope,
  emptyScope,
  scopeIsComplete,
  scopeReducer,
  scopeRejects,
  toGrantScope
});
