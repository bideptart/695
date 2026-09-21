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

// backend-patches/default-api/c14-reserved-role-names/src/lib/reservedRoleNames.ts
var reservedRoleNames_exports = {};
__export(reservedRoleNames_exports, {
  BUILT_IN_ROLE_NAMES: () => BUILT_IN_ROLE_NAMES,
  RESERVED_ROLE_NAMES: () => RESERVED_ROLE_NAMES,
  canonicalRoleName: () => canonicalRoleName,
  isBuiltInRoleName: () => isBuiltInRoleName,
  mixedScriptRule: () => mixedScriptRule,
  mixedScriptWord: () => mixedScriptWord,
  reservedRoleName: () => reservedRoleName,
  reservedRoleNameRule: () => reservedRoleNameRule,
  roleNameRefusal: () => roleNameRefusal,
  roleNameSkeleton: () => roleNameSkeleton
});
module.exports = __toCommonJS(reservedRoleNames_exports);
var BUILT_IN_ROLE_NAMES = [
  "ADMIN",
  "SUB-ADMIN",
  "MANAGER",
  "AGENT",
  "SUPERVISOR"
];
var RESERVED_ROLE_NAMES = [
  ...BUILT_IN_ROLE_NAMES,
  "SUPER-ADMIN",
  "SUPERADMIN",
  "SUPER ADMIN"
];
var CONFUSABLE = {
  /* Cyrillic */
  \u0410: "A",
  \u0430: "a",
  \u0412: "B",
  \u0432: "b",
  \u0415: "E",
  \u0435: "e",
  \u0405: "S",
  \u0455: "s",
  \u0406: "I",
  \u0456: "i",
  \u0408: "J",
  \u0458: "j",
  \u041A: "K",
  \u043A: "k",
  \u041C: "M",
  \u041D: "H",
  \u041E: "O",
  \u043E: "o",
  \u0420: "P",
  \u0440: "p",
  \u0421: "C",
  \u0441: "c",
  \u0422: "T",
  \u0442: "t",
  \u0423: "Y",
  \u0443: "y",
  \u0425: "X",
  \u0445: "x",
  "\u0500": "D",
  "\u0501": "d",
  "\u051A": "Q",
  "\u051B": "q",
  "\u051C": "W",
  "\u051D": "w",
  \u0492: "F",
  \u0493: "f",
  "\u050C": "G",
  "\u050D": "g",
  \u0548: "n",
  \u054D: "U",
  /* Greek */
  \u0391: "A",
  \u03B1: "a",
  \u0392: "B",
  \u03B2: "b",
  \u0395: "E",
  \u0396: "Z",
  \u0397: "H",
  \u0399: "I",
  \u03B9: "i",
  \u039A: "K",
  \u03BA: "k",
  \u039C: "M",
  \u039D: "N",
  \u039F: "O",
  \u03BF: "o",
  \u03A1: "P",
  \u03C1: "p",
  \u03A4: "T",
  \u03C4: "t",
  \u03A5: "Y",
  \u03C5: "u",
  \u03A7: "X",
  \u03C7: "x",
  \u03BD: "v",
  \u03F2: "c",
  "\u03F9": "C",
  \uFF4D: "m",
  /* Latin look-alikes that case folding leaves alone */
  \u0131: "i",
  \u0130: "i",
  \u0251: "a",
  \u0261: "g",
  \u01C3: "i",
  \u017F: "s",
  /* Latin small capitals. NFKC leaves them alone, so "Sᴜᴘᴇʀ Aᴅᴍɪɴ" read as
     a name in an unknown alphabet and was accepted until 21 September 2026. */
  "\u1D00": "a",
  \u0299: "b",
  "\u1D04": "c",
  "\u1D05": "d",
  "\u1D07": "e",
  "\uA730": "f",
  \u0262: "g",
  \u029C: "h",
  \u026A: "i",
  "\u1D0A": "j",
  "\u1D0B": "k",
  \u029F: "l",
  "\u1D0D": "m",
  \u0274: "n",
  "\u1D0F": "o",
  "\u1D18": "p",
  "\uA7AF": "q",
  \u0280: "r",
  "\uA731": "s",
  "\u1D1B": "t",
  "\u1D1C": "u",
  "\u1D20": "v",
  "\u1D21": "w",
  \u028F: "y",
  "\u1D22": "z"
};
var ZERO_WIDTH = [8203, 8204, 8205, 8288, 65279];
var FORMAT_CHAR = new RegExp("\\p{Cf}", "u");
var isFormatChar = (char) => ZERO_WIDTH.includes(char.codePointAt(0) ?? 0) || FORMAT_CHAR.test(char);
var isAscii = (char) => (char.codePointAt(0) ?? 0) < 128;
var foldConfusables = (text) => Array.from(text).map((char) => isAscii(char) ? char : CONFUSABLE[char] ?? char).join("");
var cleaned = (value) => Array.from(String(value ?? "").normalize("NFKC")).filter((char) => !isFormatChar(char)).join("").trim();
var roleNameSkeleton = (value) => foldConfusables(cleaned(value)).normalize("NFD").replace(new RegExp("\\p{M}+", "gu"), "").toLowerCase().replace(new RegExp("\\p{L}", "gu"), (char) => /[a-z]/.test(char) ? char : "?").replace(/[^a-z0-9?]+/g, "").replace(/[0-9]+$/, "");
var canonicalRoleName = roleNameSkeleton;
var reservedRoleName = (value) => {
  const key = roleNameSkeleton(value);
  if (!key) return null;
  return RESERVED_ROLE_NAMES.find((reserved) => roleNameSkeleton(reserved) === key) ?? null;
};
var NON_LATIN_LETTER = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
var mixedScriptWord = (value) => {
  for (const word of cleaned(value).split(/[\s._-]+/)) {
    if (!word) continue;
    const hasAscii = /[A-Za-z]/.test(word);
    if (!hasAscii) continue;
    for (const char of word) {
      if (new RegExp("\\p{L}", "u").test(char) && NON_LATIN_LETTER.test(char)) return word;
    }
  }
  return null;
};
var isBuiltInRoleName = (reserved) => BUILT_IN_ROLE_NAMES.some((name) => roleNameSkeleton(name) === roleNameSkeleton(reserved));
var reservedRoleNameRule = (proposed, reserved) => isBuiltInRoleName(reserved) ? `"${String(proposed).trim()}" is the name of a built-in role. Choose a different name.` : `"${String(proposed).trim()}" uses the reserved name "${reserved}". Choose a different name.`;
var mixedScriptRule = (proposed, word) => `"${String(proposed).trim()}" mixes letters from two alphabets in "${word}", which can make one role look like another. Write the name in one alphabet.`;
var roleNameRefusal = (value) => {
  const reserved = reservedRoleName(value);
  if (reserved) return reservedRoleNameRule(value, reserved);
  const word = mixedScriptWord(value);
  if (word) return mixedScriptRule(value, word);
  return null;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  BUILT_IN_ROLE_NAMES,
  RESERVED_ROLE_NAMES,
  canonicalRoleName,
  isBuiltInRoleName,
  mixedScriptRule,
  mixedScriptWord,
  reservedRoleName,
  reservedRoleNameRule,
  roleNameRefusal,
  roleNameSkeleton
});
