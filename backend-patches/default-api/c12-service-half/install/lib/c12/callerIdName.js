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
var callerIdName_exports = {};
__export(callerIdName_exports, {
  CALLER_ID_DISPLAY_CAVEAT: () => CALLER_ID_DISPLAY_CAVEAT,
  CALLER_ID_NAME_MAX: () => CALLER_ID_NAME_MAX,
  CALLER_ID_NAME_PRECEDENCE: () => CALLER_ID_NAME_PRECEDENCE,
  CALLER_ID_NAME_SECTION: () => CALLER_ID_NAME_SECTION,
  callerIdNameOrigin: () => callerIdNameOrigin,
  checkCallerIdName: () => checkCallerIdName,
  normaliseCallerIdName: () => normaliseCallerIdName,
  readCallerIdNameSettings: () => readCallerIdNameSettings,
  resolveCallerIdName: () => resolveCallerIdName,
  stripUnsafe: () => stripUnsafe
});
module.exports = __toCommonJS(callerIdName_exports);
const CALLER_ID_NAME_MAX = 15;
const CALLER_ID_NAME_SECTION = "company_caller_id_name";
const readCallerIdNameSettings = (settings) => {
  const source = settings && typeof settings === "object" ? settings : {};
  return {
    schema_version: 1,
    name: normaliseCallerIdName(source.name)
  };
};
const ALLOWED = /^[A-Za-z0-9 .,'()+-]+$/;
const STRIPPED = /[^A-Za-z0-9 .,'()+-]/g;
const normaliseCallerIdName = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const stripUnsafe = (value) => normaliseCallerIdName(String(value ?? "").replace(STRIPPED, " "));
const checkCallerIdName = (value, required = false) => {
  const name = normaliseCallerIdName(value);
  if (!name) {
    return required ? { ok: false, code: "EMPTY", message: "Enter the name to show on outbound calls." } : { ok: true };
  }
  if (name.length > CALLER_ID_NAME_MAX) {
    return {
      ok: false,
      code: "TOO_LONG",
      message: `Caller ID names are at most ${CALLER_ID_NAME_MAX} characters. This one is ${name.length}.`
    };
  }
  if (!ALLOWED.test(name)) {
    return {
      ok: false,
      code: "CHARACTERS",
      message: "Use letters, numbers, spaces and . , ' ( ) + - only. An & cannot be sent."
    };
  }
  if (/^[0-9]+$/.test(name)) {
    return {
      ok: false,
      code: "DIGITS_ONLY",
      message: "A caller ID name cannot be only digits \u2014 the handset already shows the number."
    };
  }
  return { ok: true };
};
const resolveCallerIdName = (sources) => {
  const usable = (value) => {
    const name = normaliseCallerIdName(value);
    if (!name) return null;
    return checkCallerIdName(name).ok ? name : null;
  };
  const fromNumber = usable(sources.number_name);
  if (fromNumber) return { name: fromNumber, source: "number" };
  const fromCompany = usable(sources.company_name);
  if (fromCompany) return { name: fromCompany, source: "company" };
  return { name: null, source: "none" };
};
const callerIdNameOrigin = (resolution) => {
  if (resolution.source === "number") return "This number has its own name, which overrides the company default.";
  if (resolution.source === "company") return "Using the company default.";
  return "No name is sent. Calls go out exactly as they do today.";
};
const CALLER_ID_NAME_PRECEDENCE = "If the office this call comes from has its own caller-ID rule, that rule wins and nothing here changes the call. Otherwise the number's own name wins over the company name, and the company name is used when the number has none.";
const CALLER_ID_DISPLAY_CAVEAT = "This is the name we send with the call. Whether the person you are calling sees it is decided by their phone company, not by us. In the United States and Canada the name is not carried with the call at all: it is looked up in the carrier's own CNAM directory, and being listed there is a separate registration we do not do for you.";
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CALLER_ID_DISPLAY_CAVEAT,
  CALLER_ID_NAME_MAX,
  CALLER_ID_NAME_PRECEDENCE,
  CALLER_ID_NAME_SECTION,
  callerIdNameOrigin,
  checkCallerIdName,
  normaliseCallerIdName,
  readCallerIdNameSettings,
  resolveCallerIdName,
  stripUnsafe
});
