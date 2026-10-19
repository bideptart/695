"use strict";
/* MCM_SMART_LISTS_V1 test harness: load contact-api's webpack bundle from a
 * COPY without starting it. The bundle's last lines run ./src/server.ts
 * (listen, connect to Mongo, NATS); the harness file replaces that one line
 * with an export of webpack's own module loader, so a test can take the real
 * routes / controller / repository modules and give them a fake database.
 *
 *   node harness.cjs <bundle> <out.js>     -> writes the harness file
 *   require(<out.js>).__webpack_require__  -> the bundle's loader
 *
 * The copy must sit in a folder whose node_modules is contact-api's (symlink)
 * and the process must run with cwd = a folder WITHOUT .env (secret.ts calls
 * dotenv.config()), REDIS_ENABLED=false and NATS_ENABLED=false.
 */
const fs = require("node:fs");

const STARTUP = 'let __webpack_exports__ = __webpack_require__("./src/server.ts");';

function makeHarness(bundle, out) {
    const text = fs.readFileSync(bundle, "utf8");
    const n = text.split(STARTUP).length - 1;
    if (n !== 1) throw new Error(`startup line found ${n} times in ${bundle}, expected 1`);
    fs.writeFileSync(out, text.replace(STARTUP, "exports.__webpack_require__ = __webpack_require__; let __webpack_exports__ = {};"));
    return out;
}

module.exports = { makeHarness };

if (require.main === module) {
    const [bundle, out] = process.argv.slice(2);
    if (!bundle || !out) { console.error("usage: node harness.cjs <bundle> <out.js>"); process.exit(2); }
    makeHarness(bundle, out);
}
