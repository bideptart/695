"use strict";

const fs = require("fs");

const identityPath = "/etc/unified/identity-outbox.env";
const destination = "/etc/unified/office-policy-outbox.env";
if (process.getuid && process.getuid() !== 0) throw new Error("production configuration must run as root");
if (!fs.existsSync(identityPath)) throw new Error("identity outbox configuration does not exist");

const readValue = (content, name) => {
  const line = content.split(/\r?\n/).find((candidate) => candidate.startsWith(`${name}=`));
  if (!line) return "";
  const raw = line.slice(name.length + 1).trim();
  return raw.replace(/^'|'$/g, "").replace(/^"|"$/g, "");
};

const identity = fs.readFileSync(identityPath, "utf8");
const secret = readValue(identity, "IDENTITY_CONSUMER_SECRET_PBX");
if (secret.length < 16) throw new Error("PBX consumer secret is missing or too short");
const consumers = JSON.stringify([{
  key: "pbx",
  url: "http://127.0.0.1:3032/events/office-policy",
  secret,
}]);
const content = [
  `OFFICE_POLICY_OUTBOX_CONSUMERS_JSON='${consumers}'`,
  "OFFICE_POLICY_OUTBOX_BATCH_SIZE=20",
  "OFFICE_POLICY_OUTBOX_MAX_ATTEMPTS=10",
  "OFFICE_POLICY_OUTBOX_POLL_MS=5000",
  "OFFICE_POLICY_OUTBOX_STALE_LOCK_SECONDS=300",
  "",
].join("\n");

if (fs.existsSync(destination)) {
  const backup = `${destination}.bak-${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}`;
  fs.copyFileSync(destination, backup, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(backup, 0o600);
}
const temporary = `${destination}.tmp-${process.pid}`;
fs.writeFileSync(temporary, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
fs.renameSync(temporary, destination);
fs.chmodSync(destination, 0o600);
console.log("Office-policy outbox configured without printing secrets");
