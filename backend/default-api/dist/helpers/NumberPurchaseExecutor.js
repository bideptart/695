"use strict";
/* number-purchase-script-104-131 - starts NumberPurchaseRunner.js outside the API process.
 * Detached and unref'd: the run carries on through an API reload. The runner holds the one-run lock,
 * checks the stock script's fingerprint and writes every result back to admin_number_purchases. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.isAlive = exports.start = exports.RUNNER = void 0;
const path = require("path");
const { spawn } = require("child_process");
const RUNNER = path.join(__dirname, "NumberPurchaseRunner.js");
exports.RUNNER = RUNNER;
/* dist/helpers -> the service root, where .env and node_modules live */
const ROOT = path.resolve(__dirname, "..", "..");

/** Starts a run; returns the runner's pid. mode: dry | apply | finalize */
const start = (uuid, mode) => {
    if (!/^[0-9a-f-]{36}$/i.test(String(uuid)) || !["dry", "apply", "finalize"].includes(mode)) throw new Error("bad run request");
    const child = spawn(process.execPath, [RUNNER, uuid, mode], {
        cwd: ROOT, detached: true, stdio: "ignore",
        env: Object.assign({}, process.env, { NODE_PATH: process.env.NODE_PATH || path.join(ROOT, "node_modules") }),
    });
    child.unref();
    return child.pid;
};
exports.start = start;

/** true while a process with this pid exists */
const isAlive = (pid) => {
    if (!pid) return false;
    try { process.kill(Number(pid), 0); return true; }
    catch (e) { return e && e.code === "EPERM"; }
};
exports.isAlive = isAlive;
