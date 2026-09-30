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
var refusalStatus_exports = {};
__export(refusalStatus_exports, {
  C12_CONFLICT_CODES: () => C12_CONFLICT_CODES,
  statusForC12Refusal: () => statusForC12Refusal
});
module.exports = __toCommonJS(refusalStatus_exports);
const C12_CONFLICT_CODES = [
  "IN_USE",
  // an extension somebody else holds
  "CYCLE",
  // a reporting line that would close a loop
  "NO_SUCCESSOR",
  // the default office, with nowhere for it to go
  "LAST_OFFICE",
  // the only office there is
  "IS_DEFAULT",
  // the default office, being cleared rather than handed over
  "ALREADY_DEFAULT",
  // it is already the default
  "OVERLAP",
  // two offices' extension ranges touching
  "NO_LICENCES",
  // every contact-centre seat is taken
  "EXTENSION_TAKEN_SINCE_REMOVAL",
  // a restore, onto a number somebody else now has
  "NO_FREE_EXTENSION"
  // and no free number to offer instead
];
const statusForC12Refusal = (code) => C12_CONFLICT_CODES.includes(String(code ?? "")) ? 409 : 422;
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  C12_CONFLICT_CODES,
  statusForC12Refusal
});
