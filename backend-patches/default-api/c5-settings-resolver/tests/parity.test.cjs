/* Two implementations of one cascade must answer identically.
 *
 * The brief for C5 says: ONE pure resolver, the SAME algorithm in `src/lib/`
 * and server side. Two copies of a rule that decides call recording is two
 * things to keep in step, and this project has already lost time to exactly
 * that. It cannot be one file — the browser's is TypeScript behind an alias and
 * the server's has to be plain CommonJS inside `dist` — so it is two files with
 * a test that refuses to let them drift.
 *
 * The browser side is COMPILED FRESH here, never read from a checked-in
 * artefact, for the same reason the core gate compiles its own.
 *
 * Run:  node backend-patches/default-api/c5-settings-resolver/tests/parity.test.cjs
 */

const { copyFileSync, mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { spawnSync } = require("node:child_process");

const root = resolve(__dirname, "../../../..");
const scratch = mkdtempSync(join(tmpdir(), "c5-resolver-parity-"));

let passed = 0;
let failed = 0;
const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  browser ${b}\n  server  ${a}`);
  }
};
const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

try {
  const compile = (entry, name) => {
    const outfile = join(scratch, name);
    const build = spawnSync(
      join(root, "node_modules/.bin/esbuild"),
      [entry, "--bundle", "--platform=node", "--format=cjs", `--outfile=${outfile}`],
      { cwd: root, stdio: "pipe" },
    );
    if (build.status !== 0) throw new Error(`esbuild failed on ${entry}: ${build.stderr}`);
    return require(outfile);
  };

  const browser = compile("src/lib/settings-resolver.ts", "settings-resolver.cjs");
  const browserFeatures = compile("src/lib/settings-features.ts", "features.cjs");
  /* Copied out to a `.cjs` name before it is loaded. The shipped file has to be
     `.js`, because that is what it is called inside default-api's dist — but
     this repository's own package.json says `"type": "module"`, so a `.js`
     required from in here is read as an ES module and throws. Copying rather
     than renaming keeps the artefact honest. */
  const serverCopy = join(scratch, "settingsResolver.cjs");
  copyFileSync(join(__dirname, "..", "src", "services", "settingsResolver.js"), serverCopy);
  const server = require(serverCopy);

  /* The cases. Every combination of the two flags crossed with whether each
     level holds a value — which is the whole truth table the three
     instructions live in — for a feature the office may govern and one it may
     not. */
  const node = (value, flags) => Object.assign({ automatic: { value: "all", enabled: value } }, flags || {});

  const cases = [];
  [undefined, true, false].forEach((companyValue) => {
    [{ apply: false, locked: false }, { apply: true, locked: false }, { apply: false, locked: true }, { apply: true, locked: true }].forEach((companyFlags) => {
      [undefined, true].forEach((officeValue) => {
        [{ apply: false, locked: false }, { apply: true, locked: false }, { apply: false, locked: true }, { apply: true, locked: true }].forEach((officeFlags) => {
          [undefined, true, false].forEach((personValue) => {
            cases.push({
              company: companyValue === undefined ? (Object.keys(companyFlags).length ? { recording: Object.assign({}, companyFlags) } : null) : { recording: node(companyValue, companyFlags) },
              office: officeValue === undefined ? null : { recording: node(officeValue, officeFlags) },
              person: personValue === undefined ? null : { recording: node(personValue) },
            });
          });
        });
      });
    });
  });

  let compared = 0;
  cases.forEach((input, index) => {
    const b = browser.resolveSetting({ key: "recording", ...input });
    const s = server.resolveSetting({ key: "recording", ...input });
    compared += 1;
    /* The five answers both sides are responsible for. `lockedBy` is authorship
       and only the browser is given it, so it is not compared. */
    is(`case ${index}: source`, s.source, b.source);
    is(`case ${index}: locked`, s.locked, b.locked);
    is(`case ${index}: lockedAt`, s.lockedAt, b.lockedAt);
    is(`case ${index}: editable`, s.editable, b.editable);
    is(`case ${index}: freezesOwnValue`, s.freezesOwnValue, b.freezesOwnValue);
    is(`case ${index}: value`, s.value, b.value);
  });

  ok("the truth table is not empty", compared === 288);

  /* The per-feature rule, on both sides. A feature the table says may not live
     at a level is never read there, and the person's value survives. */
  const intlBrowser = browser.resolveSetting({
    key: "international_calling",
    company: { international_calling: { enabled: false, apply: true, locked: true } },
    person: { international_calling: { enabled: true } },
  });
  const intlServer = server.resolveSetting({
    key: "international_calling",
    /* The server's resolver takes the levels from its caller, exactly as the
       browser's takes them from the table — so the caller nulls them. */
    company: null,
    person: { international_calling: { enabled: true } },
    lockable: false,
  });
  is("international dialling: source", intlServer.source, intlBrowser.source);
  is("international dialling: locked", intlServer.locked, intlBrowser.locked);
  is("international dialling: value", intlServer.value, intlBrowser.value);

  /* CONTROL. The same comparison on a case the two are KNOWN to answer
     differently would have to fail, so the loop above proves something. Here
     the server is asked about a lock it is told to ignore and the browser about
     one it honours: the two must disagree, which is what shows the assertions
     are live rather than vacuously true. */
  const controlBrowser = browser.resolveSetting({
    key: "recording",
    company: { recording: node(true, { apply: true, locked: true }) },
    person: { recording: node(false) },
  });
  const controlServer = server.resolveSetting({
    key: "recording",
    company: { recording: node(true, { apply: true, locked: true }) },
    person: { recording: node(false) },
    lockable: false,
  });
  ok("CONTROL: the comparison can fail — these two deliberately disagree",
    controlBrowser.locked === true && controlServer.locked === false);

  /* The two feature tables list the same person paths. */
  Object.keys(server.PERSON_PATHS).forEach((key) => {
    const declared = browserFeatures.featureFor(key);
    is(`${key}: the two tables agree on where it lands on a person`,
      server.PERSON_PATHS[key], declared ? declared.personPaths : null);
  });

  console.log(`c5 resolver parity: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
