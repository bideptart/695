/* An add-on's grants: a field for each figure the platform reads, "not set" as
 * a choice of its own, and raw JSON that says what is wrong with it.
 *
 * Before: one line of raw JSON; when it did not parse, Save did nothing and
 * said nothing. The fax add-on's two figures could be reached no other way.
 */
const G = require('./build/addon-grants.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('  --- the fax add-on\'s two figures have a field each ---');
{
  const fields = G.fieldsFor('fax', null).map((f) => f.key);
  t('pages included per line per month, and the most pages in one fax', same(fields, ['fax_included_pages', 'fax_max_pages_per_fax']));
  t('they are named in words', G.fieldsFor('fax', null)[0].label === 'Pages included per line, per month' && G.fieldsFor('fax', null)[1].label === 'Most pages in one fax');
  t('each says what "not set" means', G.fieldsFor('fax', null).every((f) => f.whenNotSet.length > 20));
  t('another add-on is not offered the fax fields', G.fieldsFor('international', null).length === 0);
  t('a figure this file knows is given its field wherever it is carried', same(G.fieldsFor('international', { intl_pool_minutes: 2000 }).map((f) => f.key), ['intl_pool_minutes']));
  t('the key is matched whatever its case', G.fieldsFor(' FAX ', null).length === 2);
  t('a figure with no field of its own is left to the raw JSON', same(G.otherKeys('fax', { fax_included_pages: 50, something_else: 3 }), ['something_else']));
}

console.log('  --- "not set" is a real choice, and it is not 0 ---');
{
  const none = null;
  t('a figure that is not there reads as not set', G.isSet(none, 'fax_included_pages') === false && G.fieldValue(none, 'fax_included_pages') === '');
  const set = G.setGrant(none, 'fax_included_pages', 50);
  t('setting it writes the key', same(set, { fax_included_pages: 50 }) && G.fieldValue(set, 'fax_included_pages') === '50');
  const unset = G.setGrant({ fax_included_pages: 50, fax_max_pages_per_fax: 30 }, 'fax_included_pages', null);
  t('choosing Not set takes the key out - it is not written as 0 or null', same(unset, { fax_max_pages_per_fax: 30 }) && !('fax_included_pages' in unset));
  t('the last key out leaves no grants at all', G.setGrant({ fax_included_pages: 50 }, 'fax_included_pages', null) === null);
  const before = { a: 1 };
  G.setGrant(before, 'b', 2);
  t('the object handed in is not changed', same(before, { a: 1 }));
  t('the other keys keep their place', same(Object.keys(G.setGrant({ a: 1, b: 2, c: 3 }, 'b', 9)), ['a', 'b', 'c']));
}

console.log('  --- what may be typed into a named field ---');
{
  const [included, most] = G.fieldsFor('fax', null);
  t('a whole number passes', G.fieldProblem(included, '50') === null);
  t('empty is refused, and points at Not set', /choose Not set/.test(G.fieldProblem(included, '')));
  t('a decimal is refused', /whole number/.test(G.fieldProblem(included, '2.5')));
  t('a negative is refused', /whole number/.test(G.fieldProblem(included, '-1')));
  t('letters are refused', /whole number/.test(G.fieldProblem(included, 'fifty')));
  t('0 pages included is allowed, and is said to mean none', G.fieldProblem(included, '0') === null && /same as not set/.test(included.noteFor(0)));
  t('a real figure carries no such note', included.noteFor(50) === null);
  t('the most pages in one fax must be at least 1 when set', /at least 1/.test(G.fieldProblem(most, '0')) && G.fieldProblem(most, '1') === null);
}

console.log('  --- the raw JSON says what is wrong ---');
{
  const bad = (text) => { const r = G.parseGrantsText(text); return r.ok ? null : r.error; };
  t('empty text is no grants, which is allowed', same(G.parseGrantsText(''), { ok: true, grants: null }) && same(G.parseGrantsText('   '), { ok: true, grants: null }));
  t('a good object passes', same(G.parseGrantsText('{"fax_included_pages": 50, "fax_max_pages_per_fax": 30}'), { ok: true, grants: { fax_included_pages: 50, fax_max_pages_per_fax: 30 } }));
  t('JSON that does not parse is refused, and says it is not valid JSON', /not valid JSON/.test(bad('{fax_included_pages: 50}')) && /cannot be saved/.test(bad('{"a": 1')));
  t('with the parser\'s own reason', bad('{"a": 1').length > 'This is not valid JSON, so it cannot be saved: . It should look like {"fax_included_pages": 50}.'.length);
  t('a list is refused, in words', /must be an object of names and numbers/.test(bad('[1,2]')) && /a list/.test(bad('[1,2]')));
  t('a bare number is refused', /must be an object/.test(bad('50')));
  t('a value that is text is refused, naming the key', /"fax_included_pages" must be a number/.test(bad('{"fax_included_pages": "50"}')));
  t('null for a value is refused, and says how to leave it not set', /remove the line/.test(bad('{"fax_included_pages": null}')));
  t('true is refused', /must be a number/.test(bad('{"a": true}')));
  t('a nested object is refused', /must be a number/.test(bad('{"a": {"b": 1}}')));
  t('an empty name is refused', /empty name/.test(bad('{"": 1}')));
  t('every refusal is a sentence somebody can act on', [bad('{'), bad('[]'), bad('{"a":"b"}')].every((m) => typeof m === 'string' && m.length > 30));
}

console.log('  --- what was stored is read as it came ---');
{
  t('an object', same(G.readGrants({ fax_included_pages: 50 }), { ok: true, grants: { fax_included_pages: 50 } }));
  t('the same as text', same(G.readGrants('{"fax_included_pages": 50}'), { ok: true, grants: { fax_included_pages: 50 } }));
  t('null', same(G.readGrants(null), { ok: true, grants: null }));
  t('stored grants that are not an object of numbers are reported, not silently dropped', G.readGrants({ a: 'b' }).ok === false && G.readGrants('[1]').ok === false);
  t('the text of no grants is empty', G.grantsText(null) === '' && G.grantsText({}) === '');
  t('the text of an object reads back as that object', same(G.parseGrantsText(G.grantsText({ a: 1, b: 2 })).grants, { a: 1, b: 2 }));
}

console.log('  --- what is sent ---');
{
  t('figures', same(G.grantsForPayload({ fax_included_pages: 50 }, null), { fax_included_pages: 50 }));
  t('nothing is null', G.grantsForPayload(null, null) === null && G.grantsForPayload({}, null) === null);
  t('grants that were loaded as an empty object and are still empty go back as that', same(G.grantsForPayload(null, {}), {}));
  t('grants emptied by hand are null', G.grantsForPayload(null, { a: 1 }) === null);
}

console.log('  --- no figure is decided in this file ---');
{
  const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'lib', 'addonGrants.ts'), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  t('no allowance and no ceiling is typed into it', !/1,?000|\b(50|100|500|2000)\b/.test(code.replace(/\{"fax_included_pages": 50\}/g, '')));
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
