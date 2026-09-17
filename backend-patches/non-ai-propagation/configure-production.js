"use strict";

const fs = require("fs");
const { randomBytes } = require("crypto");
if (process.getuid && process.getuid() !== 0) throw new Error("production configuration must run as root");

const identityPath = "/etc/unified/identity-outbox.env";
const companyPath = "/etc/unified/company-profile-outbox.env";
if (!fs.existsSync(identityPath)) throw new Error("identity outbox configuration does not exist");

const readValue = (content, name) => {
  const line = content.split(/\r?\n/).find((candidate) => candidate.startsWith(`${name}=`));
  if (!line) return "";
  return line.slice(name.length + 1).trim().replace(/^'|'$/g, "").replace(/^"|"$/g, "");
};
const setLine = (content, name, value) => {
  const line = `${name}=${value}`;
  const expression = new RegExp(`^${name}=.*$`, "m");
  return expression.test(content) ? content.replace(expression, line) : `${content.replace(/\s*$/, "")}\n${line}\n`;
};
const writeAtomic = (destination, content) => {
  const temporary = `${destination}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
  fs.chmodSync(temporary, 0o600); fs.renameSync(temporary, destination); fs.chmodSync(destination, 0o600);
};
const backup = (source, label) => {
  if (!fs.existsSync(source)) return;
  const destination = `${source}.bak-${label}`;
  if (!fs.existsSync(destination)) { fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL); fs.chmodSync(destination, 0o600); }
};

const original = fs.readFileSync(identityPath, "utf8");
backup(identityPath, "before-non-ai-propagation-20260917");
const videoSecret = readValue(original, "IDENTITY_CONSUMER_SECRET_VIDEO") || randomBytes(32).toString("hex");
const identityConsumers = JSON.parse(readValue(original, "IDENTITY_OUTBOX_CONSUMERS_JSON") || "[]")
  .filter((consumer) => consumer?.key !== "video");
identityConsumers.push({ key: "video", url: "http://127.0.0.1:3034/events/identity-profile", secret: videoSecret });
let nextIdentity = setLine(original, "IDENTITY_CONSUMER_SECRET_VIDEO", videoSecret);
nextIdentity = setLine(nextIdentity, "IDENTITY_OUTBOX_CONSUMERS_JSON", `'${JSON.stringify(identityConsumers)}'`);
writeAtomic(identityPath, nextIdentity);

const required = ["PBX", "CAMPAIGN", "BILLING"];
const secrets = Object.fromEntries(required.map((name) => {
  const value = readValue(nextIdentity, `IDENTITY_CONSUMER_SECRET_${name}`);
  if (value.length < 16) throw new Error(`${name} consumer secret is missing`);
  return [name.toLowerCase(), value];
}));
secrets.video = videoSecret;
const companyConsumers = [
  { key: "pbx", url: "http://127.0.0.1:3032/events/company-profile", secret: secrets.pbx },
  { key: "video", url: "http://127.0.0.1:3034/events/company-profile", secret: secrets.video },
  { key: "campaign", url: "http://127.0.0.1:3031/events/company-profile", secret: secrets.campaign },
  { key: "billing", url: "http://127.0.0.1:3033/events/company-profile", secret: secrets.billing },
];
backup(companyPath, "before-non-ai-propagation-20260917");
const companyContent = [
  `COMPANY_PROFILE_OUTBOX_CONSUMERS_JSON='${JSON.stringify(companyConsumers)}'`,
  "COMPANY_PROFILE_OUTBOX_BATCH_SIZE=20",
  "COMPANY_PROFILE_OUTBOX_MAX_ATTEMPTS=10",
  "COMPANY_PROFILE_OUTBOX_POLL_MS=5000",
  "COMPANY_PROFILE_OUTBOX_STALE_LOCK_SECONDS=300",
  "",
].join("\n");
writeAtomic(companyPath, companyContent);
console.log("configured Video identity and PBX/Video/Campaign/Billing company propagation without printing secrets");
