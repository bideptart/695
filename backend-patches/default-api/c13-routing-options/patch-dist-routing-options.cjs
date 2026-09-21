#!/usr/bin/env node
/* C13: let an office policy carry `routing_options` beside its schedule.
 *
 * Target: <default-api>/dist/services/policyRegistry.js on 181.
 * `OFFICE_POLICY_CONTRACTS.operational_hours` lists the complete set of root
 * keys the office API will accept. `routing_options` is not on it, so an open
 * and a closed configuration cannot be saved against an office at all - the
 * save is refused 400 before the transaction opens.
 *
 * This adds exactly one string to exactly one array. It widens nothing else:
 * `regional` stays refused, the voicemail secrets stay refused, and the generic
 * JSON shape guard (depth, size, prototype keys) still runs over the new key.
 * The reader on both sides is deliberately tolerant - a malformed
 * routing_options resolves to "no configuration", which is today's behaviour -
 * so a strict server-side schema here would refuse saves without making any
 * call safer.
 *
 *   node patch-dist-routing-options.cjs <file>              # --check, writes nothing
 *   node patch-dist-routing-options.cjs <file> --apply
 *   node patch-dist-routing-options.cjs <file> --rollback
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TAG = 'bak-c13routing';
const OLD = `operational_hours: contract("operational_hours", ["business_hours"], ["type", "value", "holidays", "closed_hour_action"]),`;
const NEW = `operational_hours: contract("operational_hours", ["business_hours"], ["type", "value", "holidays", "closed_hour_action", "routing_options"]),`;
const MARKER = '"routing_options"';

/* Edit 2: say so out loud. The screens must not guess whether this field is
   read; they ask. `capabilities` is DERIVED from allowed_root_keys, so it
   cannot drift from what the validator actually accepts - an unpatched server
   reports false, and there is no way to report true without the key. */
const CATALOG_OLD = `const officePolicySectionCatalog = () => exports.OFFICE_POLICY_SECTIONS.map((section) => (Object.assign(Object.assign({}, exports.OFFICE_POLICY_CONTRACTS[section]), { policy_keys: [...exports.OFFICE_POLICY_CONTRACTS[section].policy_keys], allowed_root_keys: [...exports.OFFICE_POLICY_CONTRACTS[section].allowed_root_keys], default_behavior: Object.assign({}, exports.OFFICE_POLICY_CONTRACTS[section].default_behavior) })));`;
const CATALOG_NEW = `const officePolicySectionCatalog = () => exports.OFFICE_POLICY_SECTIONS.map((section) => (Object.assign(Object.assign({}, exports.OFFICE_POLICY_CONTRACTS[section]), { policy_keys: [...exports.OFFICE_POLICY_CONTRACTS[section].policy_keys], allowed_root_keys: [...exports.OFFICE_POLICY_CONTRACTS[section].allowed_root_keys], capabilities: { routing_options: exports.OFFICE_POLICY_CONTRACTS[section].allowed_root_keys.indexOf("routing_options") >= 0 }, default_behavior: Object.assign({}, exports.OFFICE_POLICY_CONTRACTS[section].default_behavior) })));`;
const CAPABILITY_MARKER = 'capabilities: { routing_options:';

/* D10. The exact bytes this patch was written for: the live policyRegistry.js
   on 181, md5 from the rescue manifest (read 18 Sep 13:55:17, re-verified
   21 Sep). Anything else has drifted and is refused with exit 3 rather than
   edited unread. */
const EXPECTED_MD5S = ['58ffc7c95e8f3e2951043565ec2ac7a5'];
const EXIT_WRONG_TARGET = 3;

const md5 = (file) => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');

const acceptedMd5s = (argv) => {
  const extra = [];
  argv.forEach((arg, index) => {
    if (arg === '--accept-md5' && argv[index + 1]) extra.push(argv[index + 1].trim().toLowerCase());
    else if (arg.startsWith('--accept-md5=')) extra.push(arg.split('=')[1].trim().toLowerCase());
  });
  return EXPECTED_MD5S.concat(extra);
};

const refuseUnknown = (label, file, allowed) => {
  const actual = md5(file);
  if (allowed.includes(actual)) return actual;
  process.stderr.write(
    `ABORT: ${label} is not the file this patch was written for.\n` +
      `  ${file}\n  its md5   ${actual}\n  expected  ${allowed.join(', ')}\n` +
      `  Read the file, then re-run with --accept-md5 ${actual} if the difference\n` +
      `  is understood and harmless.\n`,
  );
  process.exit(EXIT_WRONG_TARGET);
  return actual;
};

const newestBackup = (target) => {
  const dir = path.dirname(path.resolve(target));
  const base = `${path.basename(target)}.${TAG}-`;
  const names = fs.readdirSync(dir).filter((n) => n.startsWith(base)).sort();
  return names.length ? path.join(dir, names[names.length - 1]) : null;
};

const main = () => {
  const argv = process.argv.slice(2);
  const target = argv.find((a) => !a.startsWith('--'));
  if (!target) throw new Error('usage: patch-dist-routing-options.cjs <policyRegistry.js> [--apply|--rollback]');
  if (!fs.existsSync(target)) throw new Error(`ABORT: not found: ${target}`);

  const allowed = acceptedMd5s(argv);

  if (argv.includes('--rollback')) {
    const backup = newestBackup(target);
    if (!backup) throw new Error(`ABORT: no backup written by this patcher beside ${target}`);
    /* D12. Check the BACKUP before trusting it. The old code proved only
       "restored == newest backup", which holds even when the backup is itself
       a wrong or already-patched file, and the README claimed more than that. */
    const backupMd5 = refuseUnknown('the backup', backup, allowed);
    const before = md5(target);
    fs.copyFileSync(backup, target);
    const after = md5(target);
    if (after !== backupMd5) throw new Error('ABORT: the restored file does not match the backup');
    if (!allowed.includes(after)) throw new Error(`ABORT: the restored file md5 ${after} is not a known-good one`);
    if (fs.readFileSync(target, 'utf8').includes(MARKER)) throw new Error('ABORT: the restored file still carries the marker');
    require('child_process').execFileSync(process.execPath, ['--check', target]);
    console.log(`rolled back from ${backup}`);
    console.log(`  md5 before ${before} -> after ${after}`);
    console.log(`  the backup's own md5 ${backupMd5} is a known-good one`);
    console.log('  marker absent, node --check ok');
    console.log('restart default-api so the running process picks it up.');
    return;
  }

  const src = fs.readFileSync(target, 'utf8');
  if (!src.includes('OFFICE_POLICY_CONTRACTS') || !src.includes('validateOfficePolicySettings')) {
    throw new Error(`ABORT: ${target} is not the policy registry this patch was written for`);
  }
  if (src.includes(MARKER)) {
    console.log(`ALREADY APPLIED, no-op. md5 ${md5(target)}`);
    return;
  }
  refuseUnknown('the target', target, allowed);
  const hits = src.split(OLD).length - 1;
  if (hits !== 1) throw new Error(`ABORT: expected exactly one operational_hours contract anchor, found ${hits}`);
  const catalogHits = src.split(CATALOG_OLD).length - 1;
  if (catalogHits !== 1) throw new Error(`ABORT: expected exactly one office catalogue anchor, found ${catalogHits}`);

  const out = src.replace(OLD, NEW).replace(CATALOG_OLD, CATALOG_NEW);
  if (!out.includes(CAPABILITY_MARKER)) throw new Error('ABORT: the result does not report the capability');
  /* node --check refuses an unknown extension, so the candidate keeps a .cjs one. */
  const candidate = `${target}.candidate-c13.cjs`;
  fs.writeFileSync(candidate, out);
  try {
    require('child_process').execFileSync(process.execPath, ['--check', candidate]);
  } finally {
    fs.unlinkSync(candidate);
  }

  if (!argv.includes('--apply')) {
    console.log('CHECK OK (nothing written). Both anchors matched, the result parses.');
    console.log(`  target md5 ${md5(target)} (a known-good one)`);
    console.log('  the catalogue will report capabilities.routing_options = true');
    console.log('  run again with --apply to write it.');
    console.log('  ORDER: the two switch patches go on FIRST. This flag tells every');
    console.log('  screen the field is read, so setting it before the switch reads it');
    console.log('  would turn three honest previews into three inert controls.');
    return;
  }

  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
  const backup = `${target}.${TAG}-${stamp}`;
  fs.copyFileSync(target, backup);
  fs.writeFileSync(target, out);
  try {
    require('child_process').execFileSync(process.execPath, ['--check', target]);
  } catch (e) {
    fs.copyFileSync(backup, target);
    throw new Error(`ABORT: node --check failed, restored backup\n${e.message}`);
  }
  console.log(`APPLIED. backup: ${backup} (md5 ${md5(backup)})`);
  console.log(`  new md5 ${md5(target)}`);
  console.log('restart default-api, then save an office routing configuration.');
};

try { main(); } catch (e) { console.error(e.message); process.exit(1); }
