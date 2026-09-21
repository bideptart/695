/* Rebuild live-bytes/ from 181, so an auditor never has to trust the tarball.
 *
 * Usage, from the repository root, with a read-only shell to 181:
 *
 *     ssh mcm-api-new 'cd /var/www/prod/default-api/dist && \
 *         tar czf - --exclude=logs --exclude="*.bak-*" --exclude="*.map" .' > /tmp/live.tgz
 *     mkdir -p /tmp/live && tar xzf /tmp/live.tgz -C /tmp/live
 *     node backend-patches/default-api/c12-service-half/collect-live-bytes.cjs /tmp/live
 *
 * It writes live-bytes/default-api-dist-closure.tgz and live-bytes/MD5SUMS. If
 * the MD5SUMS it writes differ from the ones committed, the live tree has moved
 * since 21 September 2026 and the package has to be re-measured before it is
 * installed. THAT DIFFERENCE IS THE POINT: a package built against bytes that
 * are no longer there is a package that will not load.
 *
 * NOTHING HERE WRITES TO 181. It reads a local copy of a tree that was read
 * read-only.
 *
 * The closure is: every file the install files require, transitively, plus the
 * files the tests read as evidence or drive as a route - listed in EVIDENCE
 * below with the reason each one is there.
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const HERE = __dirname;
const INSTALL = path.join(HERE, "install");
const OUT = path.join(HERE, "live-bytes");

const LIVE = process.argv[2];
if (!LIVE || !fs.existsSync(path.join(LIVE, "app.js"))) {
    console.error("REFUSED: pass a directory holding a copy of 181's /var/www/prod/default-api/dist.");
    process.exit(2);
}

/* Files no install file requires, which the tests still need. */
const EVIDENCE = [
    "app.js",                                          // the one file the patcher edits
    "routers/userRoute.js",                            // the manager verb must not be shadowed by it
    "routers/callQueueRoute.js",                       // the licence guard is inserted into it
    "routers/TenantRouter/tenantDepartment.js",        // the room guard is inserted into it
    "controllers/CallQueue/CallQueueControllerNew.js", // what the licence guard sits in front of
    "controllers/Tenant/TenantDepartmentController.js",// what the room guard sits in front of
    "services/CampaignApiService.js",                  // the forward a refusal must not reach
    "services/TenantApiService.js",                    // the same, for departments
    "constants/workdayPermissions.js",                 // the control for "no key registry throws"
];

function resolveIn(root, rel) {
    for (const candidate of [rel, `${rel}.js`, path.join(rel, "index.js")]) {
        const full = path.join(root, candidate);
        if (fs.existsSync(full) && fs.statSync(full).isFile()) return path.relative(root, full);
    }
    return null;
}

/* app.js is in the closure as TEXT - it is the file the patcher edits, and the
   patch test reads its bytes. It is never require()d: doing that starts a
   server, and it pulls in ../swagger-output.json, which lives beside dist and
   not inside it. So its requires are not walked. */
const NOT_WALKED = new Set(["app.js"]);

function relativeRequiresOf(root, rel) {
    if (NOT_WALKED.has(rel)) return [];
    const code = fs.readFileSync(path.join(root, rel), "utf8");
    const out = [];
    for (const match of code.matchAll(/require\((["'])([^"']+)\1\)/g)) {
        if (!match[2].startsWith(".")) continue;
        out.push(path.normalize(path.join(path.dirname(rel), match[2])));
    }
    return out;
}

const installFiles = fs.readdirSync(INSTALL, { recursive: true })
    .filter((f) => typeof f === "string" && f.endsWith(".js"));

const queue = [];
installFiles.forEach((f) => relativeRequiresOf(INSTALL, f).forEach((t) => queue.push(t)));
EVIDENCE.forEach((f) => queue.push(f));

const seen = new Set();
const missing = [];
while (queue.length) {
    const rel = queue.shift();
    const found = resolveIn(LIVE, rel);
    if (!found) {
        /* C12's own files are not in the live tree - that is the whole point. */
        if (!installFiles.includes(`${rel}.js`) && !installFiles.includes(rel)) missing.push(rel);
        continue;
    }
    if (seen.has(found)) continue;
    seen.add(found);
    relativeRequiresOf(LIVE, found).forEach((t) => queue.push(t));
}

if (missing.length) {
    console.error(`REFUSED: these are required and are not in the live tree:\n  ${missing.join("\n  ")}`);
    process.exit(2);
}

const files = [...seen].sort();
fs.mkdirSync(OUT, { recursive: true });
const list = path.join(OUT, ".files.tmp");
fs.writeFileSync(list, `${files.join("\n")}\n`);
execFileSync("tar", ["czf", path.join(OUT, "default-api-dist-closure.tgz"), "-C", LIVE, "-T", list]);
const sums = execFileSync("md5sum", files, { cwd: LIVE, maxBuffer: 1 << 24 }).toString();
fs.writeFileSync(path.join(OUT, "MD5SUMS"), sums);
fs.rmSync(list);

console.log(`live-bytes: ${files.length} files from ${LIVE}`);
