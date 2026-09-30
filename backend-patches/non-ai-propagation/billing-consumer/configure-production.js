"use strict";

const fs = require("fs");
const { randomBytes } = require("crypto");

const destination = "/etc/unified/identity-outbox.env";
const backup = "/etc/unified/identity-outbox.env.bak-before-billing-20260917";
if (process.getuid && process.getuid() !== 0) throw new Error("production configuration must run as root");
if (!fs.existsSync(destination)) throw new Error("identity outbox configuration does not exist");

const original = fs.readFileSync(destination, "utf8");
if (!fs.existsSync(backup)) {
  fs.copyFileSync(destination, backup, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(backup, 0o600);
}
const readValue = (name) => {
  const line = original.split(/\r?\n/).find((candidate) => candidate.startsWith(`${name}=`));
  if (!line) return "";
  return line.slice(name.length + 1).trim().replace(/^'|'$/g, "").replace(/^"|"$/g, "");
};
const replaceLine = (content, name, value) => {
  const line = `${name}=${value}`;
  const expression = new RegExp(`^${name}=.*$`, "m");
  return expression.test(content) ? content.replace(expression, line) : `${content.replace(/\s*$/, "")}\n${line}\n`;
};

const secret = readValue("IDENTITY_CONSUMER_SECRET_BILLING") || randomBytes(32).toString("hex");
const consumers = JSON.parse(readValue("IDENTITY_OUTBOX_CONSUMERS_JSON") || "[]");
const filtered = consumers.filter((consumer) => consumer?.key !== "billing");
filtered.push({ key: "billing", url: "http://127.0.0.1:3033/events/identity-profile", secret });

let next = replaceLine(original, "IDENTITY_CONSUMER_SECRET_BILLING", secret);
next = replaceLine(next, "IDENTITY_OUTBOX_CONSUMERS_JSON", `'${JSON.stringify(filtered)}'`);
const temporary = `${destination}.tmp-${process.pid}`;
fs.writeFileSync(temporary, next, { encoding: "utf8", mode: 0o600, flag: "wx" });
fs.chmodSync(temporary, 0o600);
fs.renameSync(temporary, destination);
fs.chmodSync(destination, 0o600);
console.log("Billing identity consumer configured without printing secrets");
