"use strict";

const fs = require("node:fs");
const { randomBytes } = require("node:crypto");

if (process.getuid && process.getuid() !== 0) throw new Error("production configuration must run as root");
const apply = process.argv.includes("--apply");
const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);

const files = [
  {
    path: "/etc/unified/identity-outbox.env",
    variable: "IDENTITY_OUTBOX_CONSUMERS_JSON",
    url: "http://127.0.0.1:3035/events/identity-profile",
    includeSecret: true,
  },
  {
    path: "/etc/unified/company-profile-outbox.env",
    variable: "COMPANY_PROFILE_OUTBOX_CONSUMERS_JSON",
    url: "http://127.0.0.1:3035/events/company-profile",
  },
  {
    path: "/etc/unified/office-policy-outbox.env",
    variable: "OFFICE_POLICY_OUTBOX_CONSUMERS_JSON",
    url: "http://127.0.0.1:3035/events/office-policy",
  },
];

const valueOf = (content, name) => {
  const line = content.split(/\r?\n/).find((candidate) => candidate.startsWith(`${name}=`));
  if (!line) return "";
  return line.slice(name.length + 1).trim().replace(/^'|'$/g, "").replace(/^"|"$/g, "");
};
const replaceLine = (content, name, value) => {
  const line = `${name}=${value}`;
  const expression = new RegExp(`^${name}=.*$`, "m");
  return expression.test(content) ? content.replace(expression, line) : `${content.replace(/\s*$/, "")}\n${line}\n`;
};

const originals = new Map(files.map((item) => {
  if (!fs.existsSync(item.path)) throw new Error(`missing dispatcher configuration: ${item.path}`);
  return [item.path, fs.readFileSync(item.path, "utf8")];
}));
const identityOriginal = originals.get(files[0].path);
const secret = valueOf(identityOriginal, "IDENTITY_CONSUMER_SECRET_AI") || randomBytes(32).toString("hex");
const planned = files.map((item) => {
  const original = originals.get(item.path);
  const consumers = JSON.parse(valueOf(original, item.variable) || "[]");
  if (!Array.isArray(consumers)) throw new Error(`${item.variable} must be a JSON array`);
  const nextConsumers = consumers.filter((consumer) => consumer?.key !== "ai");
  nextConsumers.push({ key: "ai", url: item.url, secret });
  let next = replaceLine(original, item.variable, `'${JSON.stringify(nextConsumers)}'`);
  if (item.includeSecret) next = replaceLine(next, "IDENTITY_CONSUMER_SECRET_AI", secret);
  return { ...item, original, next, consumers: nextConsumers.length };
});

console.log(JSON.stringify({
  mode: apply ? "apply" : "dry_run",
  consumer: "ai",
  dispatchers: planned.map(({ variable, url, consumers }) => ({ variable, url, consumers })),
}));
if (!apply) process.exit(0);

for (const item of planned) {
  const backup = `${item.path}.bak-before-ai-${stamp}`;
  fs.copyFileSync(item.path, backup, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(backup, 0o600);
  const temporary = `${item.path}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, item.next, { encoding: "utf8", mode: 0o600, flag: "wx" });
  fs.renameSync(temporary, item.path);
  fs.chmodSync(item.path, 0o600);
}
console.log("AI consumer registered with all three dispatchers without printing secrets");
