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

const md5 = (file) => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');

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

  if (argv.includes('--rollback')) {
    const backup = newestBackup(target);
    if (!backup) throw new Error(`ABORT: no backup written by this patcher beside ${target}`);
    const before = md5(target);
    fs.copyFileSync(backup, target);
    const after = md5(target);
    if (after !== md5(backup)) throw new Error('ABORT: the restored file does not match the backup');
    if (fs.readFileSync(target, 'utf8').includes(MARKER)) throw new Error('ABORT: the restored file still carries the marker');
    require('child_process').execFileSync(process.execPath, ['--check', target]);
    console.log(`rolled back from ${backup}`);
    console.log(`  md5 before ${before} -> after ${after}`);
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
  const hits = src.split(OLD).length - 1;
  if (hits !== 1) throw new Error(`ABORT: expected exactly one operational_hours contract anchor, found ${hits}`);

  const out = src.replace(OLD, NEW);
  /* node --check refuses an unknown extension, so the candidate keeps a .cjs one. */
  const candidate = `${target}.candidate-c13.cjs`;
  fs.writeFileSync(candidate, out);
  try {
    require('child_process').execFileSync(process.execPath, ['--check', candidate]);
  } finally {
    fs.unlinkSync(candidate);
  }

  if (!argv.includes('--apply')) {
    console.log('CHECK OK (nothing written). One anchor matched, the result parses.');
    console.log(`  target md5 ${md5(target)}`);
    console.log('  run again with --apply to write it.');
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
