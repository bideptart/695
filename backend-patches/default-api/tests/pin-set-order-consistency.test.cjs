/* Two packages that write the SAME live file must not pin each other as the
 * predecessor. This is the check that would have caught the Step 5b stop.
 *
 * WHAT WENT WRONG ON 22 SEPTEMBER 2026. `c7-delete-keeps-routing` accepted
 * only md5s that had `patch_c6b_user_controller.py` already applied;
 * `patch_c6b_user_controller.py` accepted only md5s that did not. Every test
 * either package had passed, because a package's tests only ever drive that
 * package. The contradiction lives BETWEEN a package's accepted set and the
 * deploy ORDER, so nothing below the ORDER can see it.
 *
 * HOW THIS CHECKS IT, derived rather than listed. Every md5 in an accepted set
 * stands for a POSITION, and a position is the set of packages already applied
 * to that file. `live-file-deploy-order.json` records that set per md5. The
 * rules:
 *
 *   1. Every accepted md5's predecessor set is a SUBSET of the packages the
 *      ORDER puts BEFORE this one on this file. C7 naming c6b/user as a
 *      predecessor breaks this, because the ORDER puts c6b/user after C7.
 *   2. Every package accepts its OWN position in the ORDER. c6b/user not
 *      naming 739699b9 breaks this.
 *   3. Each rung's produces_md5 is the next rung's position_md5, so the ladder
 *      is one chain and not three unrelated hops.
 *   4. The md5 set in the JSON is EXACTLY the set in the patcher's own source.
 *      A pin added to a patcher without a declared position fails here.
 *
 * THE CONTROL, and it is the point of the file. The same checker is run over
 * `_control`, the two pin sets as they stood at branch tip 287a34db, and it
 * MUST report the contradiction. A checker that passes everything proves
 * nothing.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const PKGS = path.join(__dirname, '..');
const ORDER = JSON.parse(fs.readFileSync(path.join(__dirname, 'live-file-deploy-order.json'), 'utf8'));

let passed = 0;
let failed = 0;
const ok = (name, condition, detail) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
};

/** Every 32-hex md5 that is a key of the first dict after `symbol` in `file`.
 *  Brace matched, so it works for a module-level dict and for one nested in a
 *  list entry (install_c12.py) alike. */
const pinsInSource = (file, symbol) => {
  const text = fs.readFileSync(file, 'utf8');
  const at = text.indexOf(symbol);
  if (at < 0) return null;
  const open = text.indexOf('{', at);
  if (open < 0) return null;
  let depth = 0;
  let close = -1;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) { close = i; break; }
    }
  }
  if (close < 0) return null;
  const body = text.slice(open, close);
  return new Set((body.match(/"[0-9a-f]{32}"/g) || []).map((s) => s.slice(1, -1)));
};

/**
 * The whole check, over one file's ORDER. Returns the list of complaints, so
 * the control below can assert there ARE some.
 */
const complaints = (file) => {
  const out = [];
  const rungs = file.order;
  const seen = [];
  for (const rung of rungs) {
    const before = new Set(seen);
    seen.push(rung.package);
    if (rung.pins_md5 === false) continue;

    /* 1. no accepted position may name a package the ORDER puts LATER. */
    for (const [hash, meta] of Object.entries(rung.accepts || {})) {
      for (const predecessor of meta.after) {
        if (!before.has(predecessor)) {
          out.push(
            `${rung.package} accepts ${hash.slice(0, 8)}, a position that has `
            + `${predecessor} already applied — but the ORDER puts ${predecessor} `
            + `${seen.includes(predecessor) ? 'AFTER' : 'nowhere on'} this file's `
            + `${rung.package}. No single ordering satisfies both.`);
        }
      }
    }

    /* 2. and it must accept the position the ORDER actually hands it. */
    if (rung.position_md5 && !(rung.position_md5 in (rung.accepts || {}))) {
      out.push(
        `${rung.package} does not accept ${rung.position_md5.slice(0, 8)}, which is `
        + `what the ORDER leaves on the file when its turn comes. It would refuse `
        + `at its own step.`);
    }
  }
  return out;
};

/* ---- the real ORDER ---------------------------------------------------- */

for (const file of ORDER.files) {
  const found = complaints(file);
  ok(`${file.path}: no two packages pin each other as predecessor`,
    found.length === 0, found.join('\n        '));

  /* 3. one chain, not three unrelated hops. */
  const pinning = file.order.filter((r) => r.pins_md5 !== false);
  for (let i = 1; i < pinning.length; i += 1) {
    ok(`${file.path}: ${pinning[i - 1].package} hands ${pinning[i].package} the bytes it expects`,
      pinning[i - 1].produces_md5 === pinning[i].position_md5,
      `${pinning[i - 1].produces_md5} vs ${pinning[i].position_md5}`);
  }

  /* 4. the JSON cannot drift from the patchers it describes. */
  for (const rung of pinning) {
    const source = path.join(PKGS, rung.patcher);
    ok(`${rung.package}: its patcher is where the ORDER says`, fs.existsSync(source));
    if (!fs.existsSync(source)) continue;
    const real = pinsInSource(source, rung.pin_symbol);
    ok(`${rung.package}: ${rung.pin_symbol} is in the source`, real !== null);
    if (!real) continue;
    const declared = new Set(Object.keys(rung.accepts));
    const missing = [...real].filter((h) => !declared.has(h));
    const extra = [...declared].filter((h) => !real.has(h));
    ok(`${rung.package}: every pin in the patcher has a declared position here`,
      missing.length === 0, missing.join(', '));
    ok(`${rung.package}: and this table names no pin the patcher does not carry`,
      extra.length === 0, extra.join(', '));
  }
}

/* ---- THE CONTROL: the pin sets that stopped the deploy ----------------- */

{
  const found = complaints(ORDER._control);
  ok('THE CONTROL: the 287a34db pin sets are reported as a contradiction',
    found.length > 0);
  ok('  and the report names c7-delete-keeps-routing',
    found.some((line) => line.startsWith('c7-delete-keeps-routing')));
  ok('  and it names c6b/user-controller as the predecessor c7 cannot have',
    found.some((line) => /c7-delete-keeps-routing accepts .*c6b\/user-controller/.test(line)));
  ok('  and it catches the other half too: c6b/user refusing its own position',
    found.some((line) => /^c6b\/user-controller does not accept 739699b9/.test(line)));
  if (found.length) console.log(`  the control's complaints:\n    ${found.join('\n    ')}`);
}

console.log(`pin-set order consistency: ${passed} passed, ${failed} failed`);
assert.strictEqual(failed, 0);
