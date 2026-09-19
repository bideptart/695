"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const base = __dirname;
const target = "/var/www/prod/default-api/dist";
const expected = require("./expected-live.json");
const hash = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const files = Object.keys(expected);
const backup = `/var/backups/unified-central-hardening-${new Date().toISOString().replace(/[:.]/g, "-")}`;
// Validate every preimage before the first write; never overwrite newer work.
execFileSync("sha256sum", ["-c", "SHA256SUMS"], { cwd: base, stdio: "inherit" });
for (const relative of files) {
    const old = path.join(target, relative);
    if (expected[relative] === null ? fs.existsSync(old) : !fs.existsSync(old) || hash(old) !== expected[relative]) {
        throw new Error(`Live drift: ${relative}; review required, nothing changed`);
    }
    execFileSync(process.execPath, ["--check", path.join(base, "dist", relative)]);
}
fs.mkdirSync(backup, { recursive: true });
fs.copyFileSync(path.join(base, "expected-live.json"), path.join(backup, "expected-live.json"));
for (const relative of files) {
    if (expected[relative] === null) continue;
    const destination = path.join(backup, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(target, relative), destination);
}
try {
    for (const relative of files) {
        const destination = path.join(target, relative);
        const temporary = `${destination}.central-hardening-next`;
        fs.copyFileSync(path.join(base, "dist", relative), temporary);
        fs.renameSync(temporary, destination);
    }
    execFileSync("pm2", ["restart", "default-api"], { stdio: "inherit" });
    execFileSync("pm2", ["save"], { stdio: "inherit" });
    for (const relative of files) {
        if (hash(path.join(target, relative)) !== hash(path.join(base, "dist", relative))) throw new Error(`Post-copy hash mismatch: ${relative}`);
    }
    console.log(JSON.stringify({ installed: files, backup }));
} catch (error) {
    for (const relative of files) {
        const destination = path.join(target, relative);
        if (expected[relative] === null) {
            if (fs.existsSync(destination)) fs.renameSync(destination, path.join(backup, path.basename(relative) + ".failed-new"));
        } else fs.copyFileSync(path.join(backup, relative), destination);
    }
    execFileSync("pm2", ["restart", "default-api"], { stdio: "inherit" });
    throw error;
}
