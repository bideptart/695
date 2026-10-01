/* One object must not give two answers about the same lock.   RE-AUDIT R-3.
 *
 * `company-policy.ts` exposes both readings of the settings cascade on the same
 * returned object:
 *
 *   resolve(key)        -> settings-resolver.ts   (the CORRECTED cascade)
 *   freezesOwnValue()   -> resolveFieldLock       (the DEPLOYED cascade)
 *
 * Under an office lock that asserts no value, over an applied company default,
 * for somebody who chose for themselves, those two disagree. And
 * `src/components/common-settings/index.tsx` — the person's OWN settings screen
 * — asked the uncorrected one for all seven governed features, so the screen
 * that most needs the sentence "your own setting is still what runs; it can no
 * longer be changed here" was the single screen that suppressed it.
 *
 * `effective-policy.ts` is deliberately NOT changed: it is pinned to the
 * deployed `resolvePolicyNode` by its own 235-case suite and that pin is right.
 * The correction belongs above it.
 *
 * Unreachable today. On 181, 21 Sep 2026, `site_policy_sections` held 0 rows
 * against a control of 111 sites. C4 is what makes it reachable.
 *
 * Run:  node tests/policy-one-answer-test.cjs
 */

const { execFileSync } = require("node:child_process");
const { readFileSync, mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");

const root = resolve(__dirname, "..");
const scratch = mkdtempSync(join(tmpdir(), "r3-one-answer-"));

let passed = 0;
let failed = 0;
const ok = (name, condition, detail) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? `\n  ${detail}` : ""}`);
  }
};

try {
  const compile = (entry, name) => {
    const outfile = join(scratch, name);
    execFileSync(
      join(root, "node_modules/.bin/esbuild"),
      [entry, "--bundle", "--platform=node", "--format=cjs", `--outfile=${outfile}`, `--alias:@=${join(root, "src")}`],
      { cwd: root, stdio: "pipe" },
    );
    return require(outfile);
  };

  const resolver = compile("src/lib/settings-resolver.ts", "resolver.cjs");
  const lock = compile("src/lib/settings-lock.ts", "lock.cjs");

  /* THE R-3 FIXTURE, exactly as the re-auditor built it: an office lock that
     asserts NO value, sitting over a company default that IS applied, for
     somebody who chose OFF for themselves. */
  const companySettings = { recording: { automatic: { value: "all", enabled: true }, apply: true, locked: false } };
  const officeRow = { site_uuid: "site-1", settings: { recording: { locked: true } } };
  const userSettings = { recording: { automatic: { value: "all", enabled: false } } };

  const corrected = resolver.resolveSetting({
    key: "recording",
    company: companySettings,
    office: officeRow.settings,
    person: userSettings,
  });
  const deployed = lock.resolveFieldLock({
    companySettings,
    officePolicies: [officeRow],
    userSettings,
    field: "recording",
    enabled: true,
    siteUuid: "site-1",
  });

  /* THE CONTROL FOR THE WHOLE FILE. If these two ever agreed here, every
     assertion below would pass for the wrong reason — there would be no
     divergence left to route around. The re-audit measured this disagreement;
     this re-measures it rather than trusting the write-up. */
  ok(
    "CONTROL: the two cascades really do still disagree on this case",
    corrected.freezesOwnValue !== deployed.freezesOwnValue,
    `corrected ${corrected.freezesOwnValue} / deployed ${deployed.freezesOwnValue} — if these now agree, this test needs rewriting, not deleting`,
  );
  ok(
    "the CORRECTED cascade says the person is frozen on their own value",
    corrected.freezesOwnValue === true && corrected.source === "person",
    JSON.stringify({ source: corrected.source, freezes: corrected.freezesOwnValue }),
  );

  /* CONTROL the other way: on a company valueless lock the two agree, so the
     divergence above is specific to the office tier and not a blanket split. */
  const bothAgree = {
    corrected: resolver.resolveSetting({
      key: "recording",
      company: { recording: { locked: true } },
      person: userSettings,
    }).freezesOwnValue,
    deployed: lock.resolveFieldLock({
      companySettings: { recording: { locked: true } },
      officePolicies: [],
      userSettings,
      field: "recording",
      enabled: true,
    }).freezesOwnValue,
  };
  ok(
    "CONTROL: on a company valueless lock the two agree",
    bothAgree.corrected === bothAgree.deployed && bothAgree.corrected === true,
    JSON.stringify(bothAgree),
  );

  /* THE FIX, read off the source. `freezesOwnValue` on the policy object must
     go through the same `resolveKey` that `resolve()` does. */
  const policySource = readFileSync(join(root, "src/lib/company-policy.ts"), "utf8");
  /* The IMPLEMENTATION, not the interface declaration above it: both lines
     start the same way, and matching the first one tested nothing. */
  const line = policySource
    .split("\n")
    .find((l) => l.trim().startsWith("freezesOwnValue: (field") && l.includes("isActive"));
  ok("company-policy still exposes freezesOwnValue", !!line);
  ok(
    "R-3: it now answers through the corrected resolver",
    !!line && line.includes("resolveKey(field)"),
    line,
  );
  ok(
    "R-3: and no longer through the deployed cascade",
    !!line && !line.includes("lockOf(field)"),
    line,
  );

  /* The seven reads the re-audit named are all the SAME call, so fixing the one
     place covers all seven — asserted rather than assumed. */
  const screen = readFileSync(join(root, "src/components/common-settings/index.tsx"), "utf8");
  const calls = screen.split("\n").filter((l) => l.includes("companyPolicy.freezesOwnValue("));
  ok(
    "R-3: the person's own settings screen asks the policy object, for all seven features",
    calls.length === 7,
    `${calls.length} calls found, expected 7`,
  );
  const features = calls
    .map((l) => (/freezesOwnValue\('([a-z_]+)'\)/.exec(l) || [])[1])
    .filter(Boolean)
    .sort();
  ok(
    "and they are the seven governed features, by name",
    JSON.stringify(features) === JSON.stringify([
      "ai_call_monitoring", "business_hours", "display_number", "recording",
      "regional", "transcription", "voicemail",
    ]),
    JSON.stringify(features),
  );
  ok(
    "R-3: and the screen never reaches past the policy object to the raw cascade",
    !screen.includes("resolveFieldLock"),
  );

  /* effective-policy.ts is untouched: its pin to the deployed node resolver is
     correct and the correction must not be pushed down into it. */
  const effective = readFileSync(join(root, "src/lib/effective-policy.ts"), "utf8");
  ok(
    "effective-policy.ts is still the deployed cascade and does not IMPORT the corrected one",
    !/^\s*import[^;]*settings-resolver/m.test(effective),
    "it now imports the corrected resolver, which would push the correction below its own pin",
  );
  /* CONTROL: the file does mention it, in prose, so a plain substring test
     would have failed for the wrong reason - and did, while this was written. */
  ok(
    "CONTROL: it does still talk about it in a comment, so the import test is the narrow one",
    effective.includes("settings-resolver"),
  );

  console.log(`policy one answer: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
