/* B-NEW-4: prove the strict reader's behaviour, and that it is a NO-OP while
   PERMISSION_ENFORCE=enforce. Extracted verbatim from the patched dist. */
const strict = (raw) => String(raw !== null && raw !== void 0 ? raw : "").trim().toLowerCase() === "report" ? "report" : "enforce";
const old    = (raw) => String(raw !== null && raw !== void 0 ? raw : "").trim().toLowerCase() === "enforce" ? "enforce" : "report";

const cases = [
  // [input,            old,       strict,    note]
  ["enforce",           "enforce", "enforce", "the live value - IDENTICAL, so today is a no-op"],
  ["  enforce  ",       "enforce", "enforce", "whitespace tolerated both ways"],
  ["ENFORCE",           "enforce", "enforce", "case tolerated both ways"],
  ["report",            "report",  "report",  "explicit report still reports - shadow routes keep working"],
  ["  RePoRt ",         "report",  "report",  "explicit report, messy spelling"],
  [undefined,           "report",  "enforce", "MISSING VAR: was fail-OPEN, now fail-CLOSED"],
  [null,                "report",  "enforce", "null: was fail-open, now fail-closed"],
  ["",                  "report",  "enforce", "empty: was fail-open, now fail-closed"],
  ["enforcee",          "report",  "enforce", "typo: was fail-OPEN, now fail-closed"],
  ["enfoce",            "report",  "enforce", "typo: was fail-open, now fail-closed"],
  ["true",              "report",  "enforce", "wrong word: was fail-open, now fail-closed"],
  ["0",                 "report",  "enforce", "junk: was fail-open, now fail-closed"],
];

let pass = 0, fail = 0, diverged = 0;
for (const [input, wantOld, wantStrict, note] of cases) {
  const o = old(input), s = strict(input);
  const ok = o === wantOld && s === wantStrict;
  ok ? pass++ : fail++;
  if (o !== s) diverged++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${String(JSON.stringify(input)).padEnd(12)} old=${o.padEnd(7)} strict=${s.padEnd(7)} ${o === s ? "same " : "DIFF "} ${note}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
console.log(`Diverges from the old reader in ${diverged}/${cases.length} cases - every one of them a MISSING or MALFORMED value.`);
console.log(`For the value the live .env actually holds ("enforce") the two are identical: the change is provably a no-op today.`);
process.exit(fail ? 1 : 0);
