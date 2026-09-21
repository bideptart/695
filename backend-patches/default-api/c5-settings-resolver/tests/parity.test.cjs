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
      [
        entry, "--bundle", "--platform=node", "--format=cjs", `--outfile=${outfile}`,
        /* The mutant below is written outside `src/`, so esbuild cannot pick the
           alias up from tsconfig. Stated explicitly for every build so the real
           file and the mutant are compiled by identical means. */
        `--alias:@=${join(root, "src")}`,
      ],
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

  /* ---- THE RE-AUDIT'S RELEASE QUESTION, GATED ---------------------------
   *
   * Everything above resolves ONE key: `recording`. The re-audit measured why
   * that is not enough. Three lanes changed the same line in
   * `settings-resolver.ts` for the same reason, and the ruling was: read the
   * person's node at `ruleNodePath`, never at the bare feature key. For all
   * eight governed fields this lane's `personPaths` settings entry and
   * `ruleNodePath` agree — but the BARE KEY is wrong for three of them:
   *
   *     voicemail      is stored at  voicemail_pin
   *     business_hours is stored at  operational_hours
   *     regional       is stored at  operational_hours.regional
   *
   * A regression to the bare key leaves the 288 cases above completely green,
   * because `recording` and `international_calling` are keys where path and key
   * are the same string. So the whole table is now run again for every feature
   * where the two differ, and a mutant that reads by the key must fail it.
   */
  /* `officeGoverned` is carried here because the server twin has no feature
     table — the previous audit's qualification #2. `regional` is a company and
     person feature only, so its office blob is nulled on BOTH sides rather than
     letting the server read a level the browser's table forbids. That is the
     same accommodation the international-dialling case below already makes. */
  const KEY_DIFFERS_FROM_PATH = [
    ["voicemail", "voicemail_pin", true],
    ["business_hours", "operational_hours", true],
    ["regional", "operational_hours.regional", false],
  ];

  /* Builds the same 288-case table for a feature stored at `path`, so the
     person's node is written where the RECORD really holds it rather than
     under the feature's name. */
  const tableFor = (path, officeGoverned) => {
    const at = (leaf) => {
      const parts = path.split(".");
      const root = {};
      let node = root;
      parts.forEach((part, index) => {
        if (index === parts.length - 1) node[part] = leaf;
        else node = node[part] = {};
      });
      return root;
    };
    const out = [];
    [undefined, true, false].forEach((companyValue) => {
      [{ apply: false, locked: false }, { apply: true, locked: false }, { apply: false, locked: true }, { apply: true, locked: true }].forEach((companyFlags) => {
        [undefined, true].forEach((officeValue) => {
          [{ apply: false, locked: false }, { apply: true, locked: false }, { apply: false, locked: true }, { apply: true, locked: true }].forEach((officeFlags) => {
            [undefined, true, false].forEach((personValue) => {
              out.push({
                company: companyValue === undefined ? (Object.keys(companyFlags).length ? at(Object.assign({}, companyFlags)) : null) : at(node(companyValue, companyFlags)),
                office: officeGoverned && officeValue !== undefined ? at(node(officeValue, officeFlags)) : null,
                person: personValue === undefined ? null : at(node(personValue)),
              });
            });
          });
        });
      });
    });
    return out;
  };

  /* One run of the extended fixtures. Returned as a count of disagreements so
     the SAME function can be pointed at a mutant and required to disagree. */
  const runExtended = (resolver, label, record) => {
    let mismatches = 0;
    KEY_DIFFERS_FROM_PATH.forEach(([key, storedAt, officeGoverned]) => {
      tableFor(storedAt, officeGoverned).forEach((input, index) => {
        const reference = server.resolveSetting({ key, ...input });
        const actual = resolver.resolveSetting({ key, ...input });
        ["source", "locked", "lockedAt", "editable", "freezesOwnValue", "value"].forEach((field) => {
          const a = JSON.stringify(actual[field]);
          const b = JSON.stringify(reference[field]);
          if (a === b) return;
          mismatches += 1;
          if (record) {
            failed += 1;
            console.error(`FAIL ${label} ${key} case ${index}: ${field}\n  server ${b}\n  browser ${a}`);
          }
        });
        if (record && JSON.stringify(actual.source) === JSON.stringify(reference.source)) passed += 1;
      });
    });
    return mismatches;
  };

  const realMismatches = runExtended(browser, "extended", true);
  ok("the two twins agree on every feature whose key is not its path", realMismatches === 0);

  /* THE MUTANT. A copy of the browser resolver in which the person's node is
     read at the BARE KEY, which is exactly the regression the re-audit warned a
     merge could reintroduce. It must fail the fixtures above. If it passes, the
     fixtures are not guarding the thing the ruling was about. */
  const { readFileSync, writeFileSync } = require("node:fs");
  const resolverSource = join(root, "src/lib/settings-resolver.ts");
  const original = readFileSync(resolverSource, "utf8");
  ok(
    "the real resolver reads the person's node at ruleNodePath",
    original.includes("const settingsPath = ruleNodePath(key);"),
  );
  const mutantPath = join(scratch, "mutant-settings-resolver.ts");
  writeFileSync(
    mutantPath,
    original.replace("const settingsPath = ruleNodePath(key);", "const settingsPath = key;"),
  );
  ok("the mutant differs from the real file", readFileSync(mutantPath, "utf8") !== original);
  const mutant = compile(mutantPath, "mutant.cjs");
  const mutantMismatches = runExtended(mutant, "mutant", false);
  ok(
    "CONTROL: a resolver that reads by the bare feature key FAILS these fixtures",
    mutantMismatches > 0,
  );
  /* And it must still pass the old 288 — which is the whole point of adding
     them. A suite the mutant survives is a suite that was not guarding this. */
  let mutantOnRecording = 0;
  cases.forEach((input) => {
    const a = mutant.resolveSetting({ key: "recording", ...input });
    const b = server.resolveSetting({ key: "recording", ...input });
    if (JSON.stringify(a.value) !== JSON.stringify(b.value)) mutantOnRecording += 1;
  });
  ok(
    "CONTROL: and the mutant sails through the original recording-only table",
    mutantOnRecording === 0,
  );
  console.log(
    `  the bare-key mutant: ${mutantMismatches} disagreements on the new fixtures, ` +
    `${mutantOnRecording} on the original ${cases.length}-case table — which is why the new ones exist`,
  );

  /* The reading rule itself, pinned against the table, for every key including
     C10's voicemail rows. `ruleNodePath` is the single authority; where the
     server twin carries a row, its settings path must be the same string. */
  const ruleFlags = compile("src/lib/company-rule-flags.ts", "rule-flags.cjs");
  Object.keys(browserFeatures.SETTING_FEATURES).forEach((key) => {
    const serverRow = server.PERSON_PATHS[key];
    if (!serverRow) return;
    const serverPath = (serverRow.find((l) => l.column === "settings") || {}).path;
    if (serverPath === undefined) return;
    is(
      `${key}: the server twin's settings path is the cascade's node path`,
      serverPath,
      ruleFlags.ruleNodePath(key),
    );
  });
  /* C10's voicemail keys have no server row, so the server falls back to the
     key — which is what `ruleNodePath` answers for them too. Pinned, because
     that agreement is what keeps the two twins in step for those keys. */
  ["voicemail_to_email", "voicemail_to_text", "voicemail_retention"].forEach((key) => {
    ok(`${key}: has no server row, so both sides read it at the key`, !server.PERSON_PATHS[key]);
    is(`${key}: and ruleNodePath agrees that is the key`, ruleFlags.ruleNodePath(key), key);
  });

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

  /* RE-AUDIT R-5. The server twin now carries the LEVELS each feature may be
     governed at, because the apply-scope endpoint has to refuse a feature the
     level it is running at may not govern and cannot ask the browser. Every row
     is pinned against the real table, both ways, so neither can drift. */
  is(
    "the server twin knows about exactly the features the table does",
    Object.keys(server.FEATURE_LEVELS).sort(),
    Object.keys(browserFeatures.SETTING_FEATURES).sort(),
  );
  Object.keys(browserFeatures.SETTING_FEATURES).forEach((key) => {
    is(`${key}: the two tables agree on which levels may govern it`,
      server.FEATURE_LEVELS[key], browserFeatures.SETTING_FEATURES[key].levels);
    is(`${key}: and on whether a lock may reach it`,
      server.NOT_LOCKABLE.indexOf(key) === -1, browserFeatures.isLockable(key));
    /* The combined answer the endpoint actually asks. */
    ["company", "office", "person"].forEach((level) => {
      is(`${key}: lockable at ${level}`,
        server.isLockableAt(key, level),
        browserFeatures.isLockable(key) && browserFeatures.SETTING_FEATURES[key].levels.includes(level));
    });
  });
  /* CONTROLS: the answer is not a constant. One of each, named. */
  ok("CONTROL: a person-only feature is not lockable at company",
    server.isLockableAt("international_calling", "company") === false);
  ok("CONTROL: but recording is",
    server.isLockableAt("recording", "company") === true);
  ok("CONTROL: regional is not governed at office",
    server.isLockableAt("regional", "office") === false);
  ok("CONTROL: while it is at company",
    server.isLockableAt("regional", "company") === true);
  ok("CONTROL: an unknown key is refused everywhere",
    server.isLockableAt("not_a_feature", "company") === false);
  ok("CONTROL: and a prototype key cannot sneak through",
    server.isLockableAt("constructor", "company") === false);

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
