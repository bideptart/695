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

// src/lib/fax-test-run.ts
var fax_test_run_exports = {};
__export(fax_test_run_exports, {
  testRunAllowedOn: () => testRunAllowedOn,
  wrapTestRunPage: () => wrapTestRunPage
});
module.exports = __toCommonJS(fax_test_run_exports);
var testRunAllowedOn = (version) => {
  const environment = String(version?.environment ?? "").trim().toLowerCase();
  return environment !== "production" && environment !== "prod" && environment !== "main";
};
var wrapTestRunPage = (fragment, theme) => [
  "<!doctype html>",
  `<html lang="en" data-theme="${theme === "dark" ? "dark" : "light"}">`,
  "<head>",
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta name="robots" content="noindex, nofollow">',
  '<meta name="referrer" content="no-referrer">',
  "<style>html{color-scheme:light}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style>",
  "</head>",
  "<body>",
  fragment,
  "</body>",
  "</html>"
].join("\n");
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  testRunAllowedOn,
  wrapTestRunPage
});
