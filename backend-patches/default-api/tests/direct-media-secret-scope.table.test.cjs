/* B-NEW-3: run the REAL patched directTypeGuard, lifted out of the patched dist
   file by regex, so the table tests the shipped bytes rather than a re-typed copy. */
const fs = require("fs");
const path = process.argv[2];
const src = fs.readFileSync(path, "utf8");

const pub    = src.match(/const DIRECT_PUBLIC_TYPES = new Set\(\[[^\]]*\]\);/)[0];
const secret = src.match(/const DIRECT_SECRET_TYPES = new Set\(\[[^\]]*\]\);/);
if (!secret) { console.error("DIRECT_SECRET_TYPES not found - file is not patched"); process.exit(1); }
const guard  = src.match(/const directTypeGuard = \(request, response, next\) => \{[\s\S]*?\n\};/)[0];

const SECRET = "the-real-secret";
const factory = new Function("process", `${pub}\n${secret[0]}\n${guard}\nreturn directTypeGuard;`);
const directTypeGuard = factory({ env: { PRIVATE_CALL_SECRET: SECRET } });

function call(type, authHeader) {
  let out = null;
  const request  = { params: { type }, headers: authHeader ? { authorization: authHeader } : {} };
  const response = { status: (c) => ({ json: (b) => { out = { code: c, body: b }; return out; } }) };
  directTypeGuard(request, response, () => { out = { code: 200, body: "NEXT (admitted)" }; });
  return out;
}

const BEARER = `Bearer ${SECRET}`;
const cases = [
  // [label, type, header, expect admitted?]
  ["CONTROL switch fetches a greeting with the secret", "greeting",        BEARER,                 true ],
  ["CONTROL prompt with the secret",                    "prompt",          BEARER,                 true ],
  ["CONTROL fax, no credential (public by design)",     "fax",             null,                   true ],
  ["CONTROL video_recording, no credential (public)",   "video_recording", null,                   true ],
  ["ATTACK  recording WITH a valid secret",             "recording",       BEARER,                 false],
  ["ATTACK  voicemail WITH a valid secret",             "voicemail",       BEARER,                 false],
  ["ATTACK  mms WITH a valid secret",                   "mms",             BEARER,                 false],
  ["ATTACK  profile WITH a valid secret",               "profile",         BEARER,                 false],
  ["ATTACK  recording, wrong secret",                   "recording",       "Bearer wrong",         false],
  ["ATTACK  recording, no header",                      "recording",       null,                   false],
  ["ATTACK  greeting, wrong secret",                    "greeting",        "Bearer wrong",         false],
  ["ATTACK  greeting, no header",                       "greeting",        null,                   false],
  ["ATTACK  case-trick RECORDING with the secret",      "RECORDING",       BEARER,                 false],
  ["CONTROL case-tolerant GREETING with the secret",    "GREETING",        BEARER,                 true ],
];

let pass = 0, fail = 0;
for (const [label, type, hdr, expectAdmitted] of cases) {
  const r = call(type, hdr);
  const admitted = r.code === 200;
  const ok = admitted === expectAdmitted;
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label.padEnd(50)} -> ${admitted ? "admitted" : r.code + " refused"}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
