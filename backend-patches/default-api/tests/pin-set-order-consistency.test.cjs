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
 *   5. Added 22 September 2026, for the SECOND species of bad pin, found when
 *      Step 8's c10-voicemail-access refused. A position must be one the ORDER
 *      can actually leave the file in: a PREFIX of the rung list, with any
 *      `skipped` rung optionally absent. `after: [listen-grant]` on a file
 *      whose first rung is c2-recordings-scope is a photograph of a tree
 *      somebody built by hand. Rule 1 cannot see it - listen-grant IS earlier -
 *      so it needs its own rule. A pin knowingly kept carries
 *      `order_reachable: false` and a `why`; an undeclared one fails.
 *   6. A `skipped` rung must stay RE-INSERTABLE: it still takes its
 *      predecessor's output, and its own output is still in its successor's
 *      accepted set. Skipping a step must not need a re-cut to undo.
 *   7. Added 22 September 2026, after the outage. A rung that says what bytes
 *      it PRODUCES must have that pair published in
 *      docs/DEPLOY-CHAINS-RC2-2026-09-21.md, which is the document a developer
 *      opens on deploy day. `routers/campaignRoute.js` had no row there and no
 *      produced md5 anywhere, because it was `also_written` by a package whose
 *      ladder row is on a different file — so the bytes the patcher made for
 *      it were never measured by anybody, and the ones it did make crash-looped
 *      default-api. Rules 1-6 are all about files two packages share; this one
 *      is about a file only ONE package writes, which is the gap that bit.
 *
 * THE CONTROLS, and they are the point of the file. The same checker is run
 * over `_control` - the two pin sets as they stood at branch tip 287a34db -
 * and over `_control_c10_voicemail_access` - c10-voicemail-access's sets as it
 * carried them at 793261c7. It MUST report both. A checker that passes
 * everything proves nothing, and the two controls are different species, so
 * one of them passing is not evidence for the other.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const PKGS = path.join(__dirname, '..');
const REPO = path.resolve(PKGS, '..', '..');
const ORDER = JSON.parse(fs.readFileSync(path.join(__dirname, 'live-file-deploy-order.json'), 'utf8'));
const CHAINS_PATH = path.join(REPO, 'docs', 'DEPLOY-CHAINS-RC2-2026-09-21.md');
const CHAINS = fs.existsSync(CHAINS_PATH) ? fs.readFileSync(CHAINS_PATH, 'utf8').split('\n') : null;

/** A before -> after pair is PUBLISHED if one line of the ladder document
 *  carries both, which is what a table row is. */
const publishedPair = (from, to) =>
  CHAINS !== null && CHAINS.some((line) => line.includes(from.slice(0, 8)) && line.includes(to.slice(0, 8)));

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
/** Every package-set the ORDER can leave this file in, as a list of Sets: the
 *  prefixes of the rung list, and the same prefixes with any `skipped` rung
 *  left out. `[]` (nothing applied) is the first of them. */
const reachablePositions = (rungs) => {
  let sets = [new Set()];
  const all = [new Set()];
  for (const rung of rungs) {
    const next = [];
    for (const set of sets) {
      const withIt = new Set(set);
      withIt.add(rung.package);
      next.push(withIt);
      /* a skipped rung may also simply not be there */
      if (rung.skipped) next.push(new Set(set));
    }
    sets = next;
    for (const set of sets) all.push(set);
  }
  return all;
};

const sameSet = (a, b) => a.size === b.size && [...a].every((v) => b.has(v));

const complaints = (file) => {
  const out = [];
  const rungs = file.order;
  const reachable = reachablePositions(rungs);
  const seen = [];
  for (const rung of rungs) {
    const before = new Set(seen);
    seen.push(rung.package);
    if (rung.pins_md5 === false) continue;

    for (const [hash, meta] of Object.entries(rung.accepts || {})) {
      /* 1. no accepted position may name a package the ORDER puts LATER. */
      for (const predecessor of meta.after) {
        if (!before.has(predecessor)) {
          out.push(
            `${rung.package} accepts ${hash.slice(0, 8)}, a position that has `
            + `${predecessor} already applied — but the ORDER puts ${predecessor} `
            + `${seen.includes(predecessor) ? 'AFTER' : 'nowhere on'} this file's `
            + `${rung.package}. No single ordering satisfies both.`);
          continue;
        }
      }

      /* 5. and it must be a position the ORDER can LEAVE THE FILE IN. */
      const named = new Set(meta.after);
      if (meta.order_reachable === false) {
        if (!String(meta.why || '').trim()) {
          out.push(
            `${rung.package} declares ${hash.slice(0, 8)} order_reachable:false `
            + `with no \`why\`. An unreachable pin that is kept has to say why in writing.`);
        }
      } else if (!reachable.some((set) => sameSet(set, named))) {
        out.push(
          `${rung.package} accepts ${hash.slice(0, 8)} as a position with `
          + `[${[...named].join(', ') || 'nothing'}] applied, which is not a position `
          + `this file's ORDER can be left in — the order is `
          + `[${rungs.map((r) => r.package + (r.skipped ? ' (skipped)' : '')).join(' -> ')}]. `
          + `It names a later package while omitting an earlier one, so it is a `
          + `photograph of a tree built by hand, not a position. Prune it, or declare `
          + `order_reachable:false with a \`why\`.`);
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

  /* 3. one chain, not unrelated hops. A rung that only records its position -
   *    a shell script with no readable md5 dict - still sits in the ladder, so
   *    the walk is over EVERY rung, comparing whichever ends are recorded. A
   *    SKIPPED rung is stepped over: its predecessor hands its successor. */
  const live = file.order.filter((r) => !r.skipped);
  for (let i = 1; i < live.length; i += 1) {
    const prev = live[i - 1];
    const next = live[i];
    if (!prev.produces_md5 || !next.position_md5) continue;
    ok(`${file.path}: ${prev.package} hands ${next.package} the bytes it expects`,
      prev.produces_md5 === next.position_md5,
      `${prev.produces_md5} vs ${next.position_md5}`);
  }

  /* 6. a skipped rung must stay re-insertable. */
  for (let i = 0; i < file.order.length; i += 1) {
    const rung = file.order[i];
    if (!rung.skipped) continue;
    ok(`${file.path}: ${rung.package} is skipped, and says why in the table`,
      String(rung.skipped).trim().length > 40, 'a skip needs its reason written down');
    const prev = file.order[i - 1];
    const next = file.order[i + 1];
    if (prev && prev.produces_md5 && rung.position_md5) {
      ok(`${file.path}: skipped ${rung.package} still takes ${prev.package}'s output`,
        prev.produces_md5 === rung.position_md5,
        `${prev.produces_md5} vs ${rung.position_md5}`);
    }
    if (next && rung.produces_md5) {
      ok(`${file.path}: skipped ${rung.package} can be put back without a re-cut — `
        + `${next.package} still accepts ${rung.produces_md5.slice(0, 8)}`,
        rung.produces_md5 in (next.accepts || {}));
    }
  }

  /* The off-order bytes a live host is sitting on are recorded here so that no
   * package can quietly grow a pin for them. Getting back on the order is the
   * fix; blessing the position is not. */
  if (file.live_today_off_order) {
    for (const rung of file.order) {
      ok(`${file.path}: ${rung.package} does not accept the off-order `
        + `${String(file.live_md5_today).slice(0, 8)} the host is on`,
        !(file.live_md5_today in (rung.accepts || {})),
        file.live_today_note);
    }
  }

  /* 4. the JSON cannot drift from the patchers it describes. */
  for (const rung of file.order.filter((r) => r.patcher)) {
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

/* ---- 7. the bytes a rung produces have to be PUBLISHED ------------------ */

ok('docs/DEPLOY-CHAINS-RC2-2026-09-21.md is readable', CHAINS !== null,
  `${CHAINS_PATH} is not on this disk, so this rule's zero would mean nothing`);

if (CHAINS !== null) {
  for (const file of ORDER.files) {
    for (const rung of file.order) {
      if (!rung.position_md5 || !rung.produces_md5) continue;
      ok(`${file.path}: ${rung.package}'s ${rung.position_md5.slice(0, 8)} -> `
        + `${rung.produces_md5.slice(0, 8)} has a row in DEPLOY-CHAINS`,
        publishedPair(rung.position_md5, rung.produces_md5),
        'the deploy-day document does not carry this hop, so nobody re-running it '
        + 'would know what bytes to expect');
      ok(`${file.path}: ${rung.package} does not claim to produce what it consumes`,
        rung.position_md5 !== rung.produces_md5);
    }
  }
  /* THE CONTROL. A pair nobody published must be reported as unpublished, or a
     green from the rule above would only mean "the search matches anything". */
  ok('CONTROL: a pair that is in no row reads as unpublished',
    !publishedPair('ffffffffffffffffffffffffffffffff', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'));
  /* And the same search FINDS one that is there - row 12a, the row this rule
     was written for. */
  ok('CONTROL: the same search finds row 12a, which is there',
    publishedPair('f3cf7e797ca65c9f4fb43af2f0edc07a', '2fb8b49946063191fd0cc822945631ad'));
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

/* ---- THE SECOND CONTROL: the pin set that stopped Step 8 --------------- */

{
  const control = ORDER._control_c10_voicemail_access;
  const found = complaints(control);
  ok('THE SECOND CONTROL: the 793261c7 c10-voicemail-access sets are reported',
    found.length > 0);
  ok('  and the report names c10-voicemail-access',
    found.some((line) => line.startsWith('c10-voicemail-access')));
  ok('  and it names 85e0829f, the position the order cannot leave the file in',
    found.some((line) => line.includes('85e0829f')));
  ok('  and it says what is wrong with it, not just that something is',
    found.some((line) => /85e0829f.*photograph of a tree built by hand/s.test(line)));
  /* The other three pins in the same control are reachable, so a checker that
     simply rejected everything would be caught here. */
  ok('  and it does NOT report the three positions the order does produce',
    !found.some((line) => /(460c4100|b00e2893|c6c9abae)/.test(line)),
    found.join('\n        '));
  if (found.length) console.log(`  the second control's complaints:\n    ${found.join('\n    ')}`);
}

/* ---- THE THIRD CONTROL: the pin set that stopped the reorder gate ------ */

{
  const control = ORDER._control_d6;
  const found = complaints(control);
  ok('THE THIRD CONTROL: d6 accepting only the pristine bytes is reported',
    found.length > 0);
  ok('  and the report names d6-menu-delete-keeps-routing',
    found.some((line) => line.startsWith('d6-menu-delete-keeps-routing')));
  ok('  and it names 94401c96, the position the ORDER hands d6',
    found.some((line) => line.includes('94401c96')));
  ok('  and it says d6 would refuse at its own step, which is what happened',
    found.some((line) => /94401c96.*refuse at its own step/s.test(line)));
  /* The pristine hash IS reachable as a position - it is just not d6's. A
     checker that rejected it for the wrong reason would be caught here. */
  ok('  and it does NOT complain that 11feac22 is an unreachable position',
    !found.some((line) => /11feac22.*photograph of a tree/s.test(line)),
    found.join('\n        '));
  if (found.length) console.log(`  the third control's complaints:\n    ${found.join('\n    ')}`);
}

console.log(`pin-set order consistency: ${passed} passed, ${failed} failed`);
assert.strictEqual(failed, 0);
