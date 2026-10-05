/* Build the back office for the browser tests.
 *
 *   node e2e/build.mjs
 *
 * It is the application's own vite.config.ts with two things changed and
 * nothing else:
 *
 *   envDir   e2e/env, which holds one file (.env.e2e) written for the tests.
 *            No .env beside the application is read - not .env.695, not
 *            .env.production, not .env - and every VITE_* variable in the
 *            shell is dropped first, so no real host or key can end up in the
 *            bundle under test.
 *   outDir   e2e/.build/dist (or E2E_DIST), so `dist/` - what a deploy
 *            installs - is never touched by a test run.
 *
 * The mode is `e2e`, a custom mode like the ones the portal is deployed with
 * (`--mode unified`, `--mode 695`): NODE_ENV is still production, the bundle
 * is minified, and React is the production build.
 *
 * E2E_ROOT builds another copy of the application (somebody's work in
 * progress, copied to a throwaway folder) with the SAME env file. E2E_DIST
 * says where the result goes.
 *
 * After the build the bundle is read back: every VITE_* value in it must be
 * the one .env.e2e gives, letter for letter, or the build is refused.
 */
import { build } from "vite";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.E2E_ROOT || path.join(here, ".."));
const envDir = path.join(here, "env");
const outDir = path.resolve(process.env.E2E_DIST || path.join(here, ".build", "dist"));

const refuse = (why) => {
  console.error(`e2e build refused: ${why}`);
  process.exit(1);
};

/* The env folder is exactly one file. A second one (somebody dropping a real
   .env here) would be merged in by Vite without a word. */
const envFiles = fs.readdirSync(envDir).filter((name) => name.startsWith(".env"));
if (envFiles.length !== 1 || envFiles[0] !== ".env.e2e") {
  refuse(`e2e/env must hold .env.e2e and nothing else; found: ${envFiles.join(", ") || "nothing"}`);
}

const wanted = Object.fromEntries(
  fs
    .readFileSync(path.join(envDir, ".env.e2e"), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
);
for (const [name, value] of Object.entries(wanted)) {
  if (/^https?:\/\//.test(value) && !/^https:\/\/[a-z0-9-]+\.test\.invalid$/.test(value)) {
    refuse(`${name} in e2e/env/.env.e2e is not a made-up host under .test.invalid`);
  }
}

/* Vite puts VITE_* from the shell ahead of any file. Nothing from the shell. */
for (const name of Object.keys(process.env)) {
  if (name.startsWith("VITE_")) delete process.env[name];
}

await build({
  root,
  configFile: path.join(root, "vite.config.ts"),
  mode: "e2e",
  envDir,
  logLevel: "warn",
  build: { outDir, emptyOutDir: true },
});

/* What actually went into the bundle. Vite writes the environment in as an
   object literal - VITE_API_BASE_URL:"https://..." - so it can be read back. */
const assets = path.join(outDir, "assets");
const scripts = fs.readdirSync(assets).filter((name) => name.endsWith(".js"));
const bundle = scripts.map((name) => fs.readFileSync(path.join(assets, name), "utf8")).join("\n");

const found = new Map();
for (const hit of bundle.matchAll(/\b(VITE_[A-Z0-9_]+)\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
  if (!found.has(hit[1])) found.set(hit[1], new Set());
  found.get(hit[1]).add(hit[2]);
}
if (!found.has("VITE_API_BASE_URL")) {
  refuse("the bundle carries no VITE_API_BASE_URL: it cannot be shown to have been built with e2e/env/.env.e2e");
}
for (const [name, values] of found) {
  for (const value of values) {
    if (!(name in wanted)) refuse(`the bundle carries ${name}, which e2e/env/.env.e2e does not set - it came from somewhere else`);
    if (wanted[name] !== value) refuse(`the bundle's ${name} is not the value e2e/env/.env.e2e gives`);
  }
}

console.log(
  `e2e build: ${path.relative(process.cwd(), outDir) || outDir} - ${scripts.length} script${scripts.length === 1 ? "" : "s"}, ` +
    `${[...found.keys()].sort().join(", ")} all from e2e/env/.env.e2e (API ${wanted.VITE_API_BASE_URL})`,
);
