"use strict";

const fs = require("fs");
const file = process.argv[2];
if (!file) throw new Error("usage: node patch-user-controller.cjs /path/to/UserController.ts");

let source = fs.readFileSync(file, "utf8");
const marker = "await CompanyPolicyService.seedNewUserSettings(";
const start = source.indexOf(marker);
if (start === -1) throw new Error("seedNewUserSettings call not found");
if (source.indexOf(marker, start + marker.length) !== -1) {
  throw new Error("seedNewUserSettings call is not unique");
}

const tail = "\n                            )\n                        ).settings;";
const close = source.indexOf(tail, start);
if (close === -1) throw new Error("seedNewUserSettings closing block not found");
const block = source.slice(start, close);
if (block.includes("\n                                site_uuid,")) {
  console.log("UserController office policy seed already installed");
  process.exit(0);
}

source = source.slice(0, close) +
  "\n                                site_uuid," +
  source.slice(close);
fs.writeFileSync(file, source);
console.log("UserController office policy seed installed");
