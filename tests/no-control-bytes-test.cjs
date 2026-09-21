/* No tracked text source may contain a NUL or other control byte.
 *
 * RE-AUDIT R-10. `backend-patches/default-api/c5-settings-resolver/src/services/
 * settingsResolver.js` and `.ts` each held a literal NUL — a deliberate
 * canonicalisation sentinel, written as a raw byte instead of an escape. It is
 * harmless at runtime and poisonous to review: `grep` classifies the whole file
 * as binary and exits 1 WITHOUT PRINTING ANYTHING. The re-auditor's
 * `grep -n 'exports.resolveSetting'` returned a silent zero on a line `tail`
 * showed, and so did mine while writing this fix.
 *
 * In a codebase whose whole review discipline is "a zero proves nothing without
 * a control", a source file that silently defeats grep is a defect on its own.
 * The sentinel is kept exactly as it was AT RUNTIME (`"\u0000undefined"` is the
 * same ten characters); only the source spelling changed.
 *
 * Tab, newline and carriage return are allowed — the repo has real CRLF files.
 *
 * Run:  node tests/no-control-bytes-test.cjs
 */

const { execFileSync } = require("node:child_process");
const { readFileSync, writeFileSync, rmSync, mkdirSync } = require("node:fs");
const { join, resolve, extname } = require("node:path");

const root = resolve(__dirname, "..");

let passed = 0;
let failed = 0;
const ok = (name, condition, detail) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? `\n  ${detail}` : ""}`);
  }
};

/* Extensions that are text by definition. Anything else tracked in these trees
   (a .png fixture, a .bundle) is left alone deliberately. */
const TEXT = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".cjs", ".mjs", ".json", ".css", ".scss",
  ".md", ".py", ".sh", ".sql", ".xml", ".html", ".yml", ".yaml", ".txt",
]);

/* Only what git tracks. An untracked scratch file is nobody's problem, and a
   build artefact under node_modules is not ours to police. */
const tracked = (pathspec) =>
  execFileSync("git", ["-C", root, "ls-files", "-z", "--", pathspec], { maxBuffer: 1 << 28 })
    .toString("utf8")
    .split("\0")
    .filter(Boolean);

const SCOPES = ["src", "tests", "scripts", "backend-patches/*/src", "backend-patches/*/*/src"];

const files = [];
SCOPES.forEach((scope) => tracked(scope).forEach((f) => files.push(f)));
const textFiles = [...new Set(files)].filter((f) => TEXT.has(extname(f)));

/* The scan itself, as a function, so the planted control runs the SAME code. */
const offendersIn = (paths) => {
  const hits = [];
  paths.forEach((relative) => {
    const bytes = readFileSync(join(root, relative));
    for (let i = 0; i < bytes.length; i += 1) {
      const b = bytes[i];
      const allowed = b === 0x09 || b === 0x0a || b === 0x0d;
      if (b < 0x20 && !allowed) {
        const line = bytes.subarray(0, i).toString("utf8").split("\n").length;
        hits.push(`${relative}:${line} byte 0x${b.toString(16).padStart(2, "0")}`);
        break;
      }
    }
  });
  return hits;
};

ok("the sweep found files to sweep", textFiles.length > 500, `only ${textFiles.length} files`);

const offenders = offendersIn(textFiles);
ok(
  "no tracked text source carries a NUL or other control byte",
  offenders.length === 0,
  offenders.join("\n  "),
);

/* THE CONTROL. A zero above means nothing unless the same scan can produce a
   one. Plant the exact byte R-10 was about into a scratch file and require the
   sweep to catch it. */
const plantDir = join(root, "tests", "__control_planted__");
let plantedCaught = false;
try {
  mkdirSync(plantDir, { recursive: true });
  const planted = join(plantDir, "planted.ts");
  writeFileSync(planted, Buffer.concat([
    Buffer.from('export const sentinel = "', "utf8"),
    Buffer.from([0x00]),
    Buffer.from('undefined";\n', "utf8"),
  ]));
  plantedCaught = offendersIn(["tests/__control_planted__/planted.ts"]).length === 1;
} finally {
  rmSync(plantDir, { recursive: true, force: true });
}
ok("CONTROL: the sweep catches a planted NUL byte", plantedCaught);

/* And the symptom itself, named: plain grep cannot see through one. This is
   what made R-10 worth a test rather than a tidy-up. */
/* Judged on what grep PRINTS, not on its exit code: GNU grep answers a binary
   file with "Binary file X matches" and exits 0, ugrep exits 1, and the repo
   has both on PATH depending on the shell. Neither prints the line — which is
   the harm, because a reviewer reads the output. */
const grepSees = (file, needle) => {
  try {
    const out = execFileSync("grep", ["-n", needle, file], { cwd: root, stdio: ["ignore", "pipe", "ignore"] });
    return out.toString("utf8").includes(needle);
  } catch (error) {
    const out = (error.stdout || Buffer.alloc(0)).toString("utf8");
    return out.includes(needle);
  }
};
const plantDir2 = join(root, "tests", "__control_planted2__");
let grepBlinded = false;
let grepSighted = false;
try {
  mkdirSync(plantDir2, { recursive: true });
  const dirty = join(plantDir2, "dirty.ts");
  const clean = join(plantDir2, "clean.ts");
  writeFileSync(dirty, Buffer.concat([
    Buffer.from("export const findMe = 1;\nconst s = \"", "utf8"),
    Buffer.from([0x00]),
    Buffer.from("undefined\";\n", "utf8"),
  ]));
  writeFileSync(clean, "export const findMe = 1;\nconst s = \"\\u0000undefined\";\n");
  grepBlinded = grepSees(dirty, "findMe") === false;
  grepSighted = grepSees(clean, "findMe") === true;
} finally {
  rmSync(plantDir2, { recursive: true, force: true });
}
ok("CONTROL: plain grep is blinded by a raw NUL", grepBlinded);
ok("CONTROL: plain grep finds the same line once it is escaped", grepSighted);

/* The two files R-10 named, by name, so a revert is caught by identity and not
   only by the sweep. */
[
  "backend-patches/default-api/c5-settings-resolver/src/services/settingsResolver.js",
  "backend-patches/default-api/c5-settings-resolver/src/services/settingsResolver.ts",
].forEach((relative) => {
  const raw = readFileSync(join(root, relative));
  ok(`R-10: ${relative} has no raw NUL`, !raw.includes(0x00));
  ok(
    `R-10: ${relative} still carries the sentinel, escaped`,
    raw.toString("utf8").includes("\\u0000undefined"),
  );
});

console.log(`no control bytes: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
