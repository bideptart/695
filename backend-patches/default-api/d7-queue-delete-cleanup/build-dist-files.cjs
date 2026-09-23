#!/usr/bin/env node
/* Compiles the three NEW dist files this patch installs, from the source
 * twins beside it, with the project's own compiler options (es6 / commonjs /
 * esModuleInterop, tsconfig.json on 215). The `@/` path aliases are rewritten
 * to the relative requires the rest of the live dist uses.
 *
 * It exists so the shipped .js is REPRODUCIBLE rather than hand-written:
 * run it and the md5s the patcher pins must come out the same.
 *
 *   node build-dist-files.cjs            # write dist/ beside this script
 *   node build-dist-files.cjs --check    # print the md5s, write nothing
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const HERE = __dirname;
const OUT = path.join(HERE, "dist");

const TS_CANDIDATES = [
    process.env.TS_PATH,
    "typescript",
    "/home/ucaas/UCAAS/mcm-repos/default-api/node_modules/typescript",
].filter(Boolean);
let ts = null;
for (const candidate of TS_CANDIDATES) {
    try { ts = require(candidate); break; } catch (e) { /* try the next */ }
}
if (!ts) { console.error("cannot load typescript"); process.exit(2); }

/* published path -> source twin, and how deep it sits under dist/ */
const FILES = [
    { out: "helpers/routingSlots.js", src: "src/helpers/routingSlots.ts", up: ".." },
    { out: "helpers/queueRemoval.js", src: "src/helpers/queueRemoval.ts", up: ".." },
    { out: "services/QueueReferenceCleanup.js", src: "src/services/QueueReferenceCleanup.ts", up: ".." },
];

const check = process.argv.includes("--check");
const md5 = (text) => crypto.createHash("md5").update(text, "utf8").digest("hex");

for (const file of FILES) {
    const source = fs.readFileSync(path.join(HERE, file.src), "utf8");
    let js = ts.transpileModule(source, {
        compilerOptions: {
            target: ts.ScriptTarget.ES2015,
            module: ts.ModuleKind.CommonJS,
            esModuleInterop: true,
        },
        fileName: path.basename(file.src),
    }).outputText;
    /* `@/x/y` is a tsconfig path alias; the emitted dist uses plain relative
       requires, so rewrite them the way the rest of the tree is written. */
    js = js.replace(/require\("@\/([^"]+)"\)/g, (m, rest) => `require("${file.up}/${rest}")`);
    if (js.includes('require("@/')) {
        console.error("an @/ alias survived in " + file.out);
        process.exit(2);
    }
    console.log(`${file.out}  md5 ${md5(js)}  ${js.split("\n").length} lines`);
    if (check) continue;
    const target = path.join(OUT, file.out);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, js);
}
if (!check) console.log("written under " + OUT);
