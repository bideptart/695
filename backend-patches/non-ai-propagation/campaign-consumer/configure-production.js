"use strict";

const fs = require("fs");
const { randomBytes } = require("crypto");

const directory = "/etc/unified";
const destination = `${directory}/identity-outbox.env`;

if (process.getuid && process.getuid() !== 0) throw new Error("production configuration must run as root");
fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
if (fs.existsSync(destination)) {
  fs.chmodSync(destination, 0o600);
  console.log("identity outbox configuration already exists; left unchanged");
  process.exit(0);
}

const secret = randomBytes(32).toString("hex");
const consumers = JSON.stringify([{
  key: "campaign",
  url: "http://127.0.0.1:3031/events/identity-profile",
  secret,
}]);
const content = [
  `IDENTITY_CONSUMER_SECRET_CAMPAIGN=${secret}`,
  `IDENTITY_OUTBOX_CONSUMERS_JSON='${consumers}'`,
  "IDENTITY_OUTBOX_BATCH_SIZE=20",
  "IDENTITY_OUTBOX_MAX_ATTEMPTS=10",
  "IDENTITY_OUTBOX_POLL_MS=5000",
  "IDENTITY_OUTBOX_STALE_LOCK_SECONDS=300",
  "",
].join("\n");
fs.writeFileSync(destination, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
fs.chmodSync(destination, 0o600);
console.log("created root-only identity outbox configuration");
