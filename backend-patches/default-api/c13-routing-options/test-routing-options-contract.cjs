#!/usr/bin/env node
/* Runs the REAL policyRegistry.js, before and after the patch, so the contract
 * change is proved against the bytes the API loads rather than a description
 * of them.
 *
 *   node test-routing-options-contract.cjs <path to dist/services/policyRegistry.js>
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const PATCHER = path.join(__dirname, 'patch-dist-routing-options.cjs');
const source = process.argv[2];
if (!source || !fs.existsSync(source)) throw new Error('usage: test-routing-options-contract.cjs <policyRegistry.js>');

const results = [];
const check = (name, ok) => { results.push([name, !!ok]); console.log(`    ${ok ? 'PASS' : 'FAIL'}  ${name}`); };

const ROUTING = {
  open: { first_action: 'MENU', menu: { type: 'IVR', value: 'ivr-uuid', label: 'Daytime menu' }, fallback: null },
  closed: { first_action: 'RING_OPERATORS', operators: ['101', '102'], ring_strategy: 'round_robin',
            fallback: { type: 'VOICEMAIL', value: '900', label: 'Night mailbox' } },
  holidays_follow: 'closed',
};
const HOURS = { type: 'weekly', value: { monday: { open: true, start: '09:00', end: '17:00' } }, apply: true };

const load = (file) => {
  delete require.cache[require.resolve(file)];
  /* companyRuleFlags sits beside it in the dist and is required at load time. */
  return require(file);
};

const run = (file, label, patched) => {
  console.log(`\n  [${label}]`);
  const registry = load(file);
  const errors = registry.validateOfficePolicySettings('operational_hours',
    Object.assign({}, HOURS, { routing_options: ROUTING }));
  if (patched) {
    check('an office may save an open and a closed configuration', errors.length === 0);
  } else {
    check('BEFORE: the office contract refuses routing_options outright',
      errors.length === 1 && errors[0].indexOf('routing_options') > -1);
  }
  check('CONTROL the schedule alone is still accepted',
    registry.validateOfficePolicySettings('operational_hours', HOURS).length === 0);
  check('CONTROL regional is still refused, so the location keeps the clock',
    registry.validateOfficePolicySettings('operational_hours',
      Object.assign({}, HOURS, { regional: { timezone: { value: 'UTC' } } }))
      .some((e) => e.indexOf('regional') > -1));
  check('CONTROL a private voicemail secret is still refused at office level',
    registry.validateOfficePolicySettings('voicemail_pin', { value: '1234' })
      .some((e) => e.indexOf('value') > -1));
  check('CONTROL a prototype key inside routing_options is still refused',
    registry.validateOfficePolicySettings('operational_hours',
      Object.assign({}, HOURS, { routing_options: JSON.parse('{"__proto__": {"a": 1}}') }))
      .some((e) => e.indexOf('__proto__') > -1));
  check('CONTROL an invented root key is still refused',
    registry.validateOfficePolicySettings('operational_hours',
      Object.assign({}, HOURS, { zzinventedkey: true }))
      .some((e) => e.indexOf('zzinventedkey') > -1));

  /* The capability the three editors read. It is DERIVED from
     allowed_root_keys, so it cannot report a field the validator would refuse,
     and an unpatched server reports nothing at all - which every reader takes
     as false. This is what keeps the working closed-hours control on screen
     until the switch really does read routing_options. */
  const catalog = registry.officePolicySectionCatalog();
  const hours = catalog.find((section) => section.section === 'operational_hours');
  const others = catalog.filter((section) => section.section !== 'operational_hours');
  if (patched) {
    check('the catalogue reports capabilities.routing_options = true',
      !!hours.capabilities && hours.capabilities.routing_options === true);
    check('CONTROL no OTHER section reports the capability',
      others.length > 0 && others.every((s) => s.capabilities.routing_options === false));
    check('CONTROL the flag agrees with the list the validator refuses against',
      hours.capabilities.routing_options === (hours.allowed_root_keys.indexOf('routing_options') > -1));
  } else {
    check('BEFORE: the catalogue reports no capability at all, which reads as false',
      !hours.capabilities || hours.capabilities.routing_options !== true);
    check('BEFORE: routing_options is not on the list the validator accepts',
      hours.allowed_root_keys.indexOf('routing_options') === -1);
    check('CONTROL the catalogue is readable at all (closed_hour_action is on it)',
      hours.allowed_root_keys.indexOf('closed_hour_action') > -1);
  }
};

/* The registry requires ../helpers/companyRuleFlags at load time, so the copy
   keeps the dist layout: services/ beside helpers/. */
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'c13-contract-'));
fs.mkdirSync(path.join(folder, 'services'), { recursive: true });
fs.mkdirSync(path.join(folder, 'helpers'), { recursive: true });
const registryFile = path.join(folder, 'services/policyRegistry.js');
fs.copyFileSync(source, registryFile);
const realHelpers = path.join(path.dirname(path.dirname(path.resolve(source))), 'helpers/companyRuleFlags.js');
if (!fs.existsSync(realHelpers)) throw new Error(`ABORT: companyRuleFlags.js not found beside the registry (${realHelpers})`);
fs.copyFileSync(realHelpers, path.join(folder, 'helpers/companyRuleFlags.js'));

const before = fs.readFileSync(registryFile, 'utf8');
run(registryFile, 'BEFORE the patch', before.includes('"routing_options"'));
if (!before.includes('"routing_options"')) {
  execFileSync(process.execPath, [PATCHER, registryFile, '--apply'], { stdio: 'ignore' });
  run(registryFile, 'AFTER the patch', true);
}

const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n  ${results.length - failed} passed, ${failed} failed`);
fs.rmSync(folder, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
