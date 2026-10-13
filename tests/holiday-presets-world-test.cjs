/* Company Rules › Holidays: the five countries added from the owner's
 * prototype (src/lib/holiday-presets-world.ts). Expected dates are the
 * published 2026/2027 calendars: Australia's national list, the German and
 * French public holidays, Singapore's MOM gazette and the UAE cabinet list.
 * Where a holiday moved off a weekend, the observed date is the one checked,
 * because that is the day the office is shut.
 */
const assert = require('node:assert/strict');
const { publicHolidays, HOLIDAY_COUNTRIES, buildWorldPreset, WORLD_PRESETS } = require('./holiday-presets-world.build.cjs');

const byName = (code, year) => Object.fromEntries((publicHolidays(code, year) || []).map((h) => [h.title, h]));
let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
  console.log(`  ok ${name}`);
};

check('every country is offered once, the old four included', () => {
  const codes = HOLIDAY_COUNTRIES.map((c) => c.code);
  for (const code of ['US', 'GB', 'IN', 'CA', 'AU', 'DE', 'FR', 'SG', 'AE']) assert.ok(codes.includes(code), code);
  assert.equal(new Set(codes).size, codes.length);
  assert.equal(publicHolidays('ZZ', 2026), null);
});

check('the old four still come from holiday-presets.ts', () => {
  assert.equal(byName('US', 2026)['Independence Day'].iso, '2026-07-03');
  assert.equal(byName('US', 2027)['Thanksgiving Day'].iso, '2027-11-25');
});

check('Australia 2026: Boxing Day on a Saturday is Monday 28th; Anzac Day stays put', () => {
  const au = byName('AU', 2026);
  assert.equal(au['Australia Day'].iso, '2026-01-26');
  assert.equal(au['Good Friday'].iso, '2026-04-03');
  assert.equal(au['Easter Monday'].iso, '2026-04-06');
  assert.equal(au['Anzac Day'].iso, '2026-04-25');
  assert.equal(au['Anzac Day'].repeats_yearly, true);
  assert.equal(au['Christmas Day'].iso, '2026-12-25');
  assert.equal(au['Boxing Day'].iso, '2026-12-28');
  assert.match(au['Boxing Day'].note, /26 Dec 2026/);
  assert.equal(au['Christmas Day'].repeats_yearly, false);
});

check('Australia 2027: Christmas Saturday -> 27th, Boxing Day Sunday -> 28th', () => {
  const au = byName('AU', 2027);
  assert.equal(au['Christmas Day'].iso, '2027-12-27');
  assert.equal(au['Boxing Day'].iso, '2027-12-28');
});

check('Germany 2026: Ascension and Whit Monday from Easter, nothing moves', () => {
  const de = byName('DE', 2026);
  assert.equal(Object.keys(de).length, 9);
  assert.equal(de['Ascension Day (Christi Himmelfahrt)'].iso, '2026-05-14');
  assert.equal(de['Whit Monday (Pfingstmontag)'].iso, '2026-05-25');
  assert.equal(de['German Unity Day (Tag der Deutschen Einheit)'].iso, '2026-10-03');
  assert.equal(de['German Unity Day (Tag der Deutschen Einheit)'].repeats_yearly, true);
  assert.equal(de['Good Friday (Karfreitag)'].repeats_yearly, false);
});

check('France 2027: eleven days, Ascension 6 May', () => {
  const fr = byName('FR', 2027);
  assert.equal(Object.keys(fr).length, 11);
  assert.equal(fr['Ascension Day (Ascension)'].iso, '2027-05-06');
  assert.equal(fr['Easter Monday (Lundi de Pâques)'].iso, '2027-03-29');
  assert.equal(fr['Bastille Day (Fête nationale)'].iso, '2027-07-14');
});

check('Singapore 2026: National Day on a Sunday is Monday 10 August', () => {
  const sg = byName('SG', 2026);
  assert.equal(sg['National Day'].iso, '2026-08-10');
  assert.equal(sg['Good Friday'].iso, '2026-04-03');
  /* A Saturday holiday is not moved. */
  const sg2027 = byName('SG', 2027);
  assert.equal(sg2027['Christmas Day'].iso, '2027-12-25');
});

check('UAE: the fixed days repeat every year', () => {
  const ae = byName('AE', 2026);
  assert.equal(ae['National Day'].iso, '2026-12-02');
  assert.ok(Object.values(ae).every((h) => h.repeats_yearly));
});

check('two holidays never land on the same observed day', () => {
  for (const preset of WORLD_PRESETS) {
    for (const year of [2025, 2026, 2027, 2028, 2029, 2030]) {
      const days = buildWorldPreset(preset, year).map((h) => h.iso);
      assert.equal(new Set(days).size, days.length, `${preset.code} ${year}`);
    }
  }
});

console.log(`holiday-presets-world: ${passed} checks passed`);
